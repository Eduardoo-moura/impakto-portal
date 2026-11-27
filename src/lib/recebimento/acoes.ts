"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { supabaseAdmin, supabaseServidor } from "@/lib/supabase/server";
import { exigirSessao } from "@/lib/auth/sessao";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import {
  formatarCelular,
  normalizarTexto,
  placaCompleta,
  placaParaGravar,
  somenteDigitos,
} from "@/lib/portaria/mascaras";
import type {
  Json,
  RecebimentoAgendamentoRow,
  RecebimentoFornecedorRow,
  SlotRecebimentoDb,
} from "@/lib/tipos/database";
import {
  ALFABETO_SENHA,
  TAMANHO_SENHA_FORNECEDOR,
  emailDoFornecedor,
} from "./constantes";
import { cnpjValido, documentoFornecedorValido, formatarCnpj } from "./documento";
import { capacidadesDaSessao, obterQuadro } from "./dados";
import { sincronizarEmailDeLogin } from "./contaFornecedor";
import type { StatusAtivo } from "./regras";

export interface Resultado<T = undefined> {
  ok: boolean;
  erro?: string;
  dados?: T;
}

/** A mensagem do RAISE ja vem pronta para a tela. */
function mensagem(erro: unknown, padrao: string): string {
  const e = erro as { message?: string } | null;
  return e?.message?.trim() || padrao;
}

function revalidar() {
  revalidatePath("/recebimento");
  revalidatePath("/agendamento");
  revalidatePath("/fornecedor");
  revalidatePath("/fornecedor/agendamentos");
}

/** A mesma lista vive no Recebimento e na Administracao. */
function revalidarFornecedores() {
  revalidatePath("/recebimento/fornecedores");
  revalidatePath("/agendamento/fornecedores");
  revalidatePath("/admin/fornecedores");
}

/** Usuario interno com algum papel no quadro: recebimento ou portaria. */
async function exigirOperacao() {
  const sessao = await exigirSessao();
  const cap = capacidadesDaSessao(sessao);
  return { sessao, cap, permitido: cap.recebimento || cap.portaria };
}

/** Nivel 1 do Recebimento ou do Agendamento (ou administrador da plataforma). */
async function exigirAdminRecebimento() {
  const sessao = await exigirSessao();
  return { sessao, permitido: capacidadesDaSessao(sessao).admin };
}

const SEM_PERMISSAO = "Sem permissão para esta operação.";

// ---------------------------------------------------------------------------
// Quadro
// ---------------------------------------------------------------------------

/** Releitura do Kanban pelo Realtime e pela rede de seguranca. */
export async function lerQuadro(): Promise<Resultado<RecebimentoAgendamentoRow[]>> {
  const { permitido } = await exigirOperacao();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };
  return { ok: true, dados: await obterQuadro() };
}

/**
 * Grade de horarios de um dia. Serve ao portal (com antecedencia) e ao manual
 * (so recusa o passado) - quem decide qual regra vale e o banco, pela sessao.
 */
export async function consultarHorarios(
  data: string,
  tipoVeiculoId: number,
  portal: boolean,
): Promise<Resultado<SlotRecebimentoDb[]>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !tipoVeiculoId) {
    return { ok: false, erro: "Selecione o tipo de veículo e a data." };
  }
  const supabase = await supabaseServidor();
  const { data: slots, error } = await supabase.rpc("recebimento_slots", {
    p_data: data,
    p_tipo_veiculo_id: tipoVeiculoId,
    p_portal: portal,
    p_fuso: FUSO_PORTARIA,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível consultar a doca.") };
  return { ok: true, dados: (slots ?? []) as SlotRecebimentoDb[] };
}

/**
 * Quantos agendamentos do veiculo ainda cabem no dia pelo portal, somando
 * todos os fornecedores (0031). `null` = veiculo sem limite diario.
 */
export async function consultarRestantesPortal(
  data: string,
  tipoVeiculoId: number,
): Promise<Resultado<number | null>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !tipoVeiculoId) {
    return { ok: false, erro: "Selecione o tipo de veículo e a data." };
  }
  const supabase = await supabaseServidor();
  const { data: restantes, error } = await supabase.rpc("recebimento_restantes_portal", {
    p_data: data,
    p_tipo_veiculo_id: tipoVeiculoId,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível consultar o limite do dia.") };
  return { ok: true, dados: restantes ?? null };
}

export interface DadosRecebimento {
  /** So no manual: fornecedor achado pelo CNPJ no cadastro do ERP. */
  fornecedorId?: number | null;
  fornecedorNome?: string;
  fornecedorCnpj?: string;
  carroProprio: boolean;
  transportadoraNome?: string;
  transportadoraCnpj?: string;
  motoristaNome?: string;
  motoristaTelefone?: string;
  placa?: string;
  tipoVeiculoId: number;
  volumes: number;
  data?: string;
  hora?: string;
  numeroPedido?: string;
  notaFiscal?: string;
  /** Manual: o caminhao ja esta no portao - entra direto no patio (D-04). */
  jaChegou?: boolean;
  /** Portal: aceite de EPI e pontualidade. */
  aceite?: boolean;
}

export interface RecebimentoCriado {
  id: number;
  protocolo: string;
  data: string;
  hora: string;
  ajudantes: number;
  status: string;
}

/**
 * Cria pelo portal (fornecedor logado) ou manual (recebimento/portaria). A
 * origem nao vem do cliente: o banco decide pela sessao.
 */
export async function criarRecebimento(
  dados: DadosRecebimento,
): Promise<Resultado<RecebimentoCriado>> {
  const supabase = await supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, erro: "Sessão encerrada. Entre de novo." };

  const transpCnpj = somenteDigitos(dados.transportadoraCnpj);
  if (!dados.carroProprio && transpCnpj && !cnpjValido(transpCnpj)) {
    return { ok: false, erro: "CNPJ da transportadora inválido. Confira os números." };
  }
  const fornCnpj = somenteDigitos(dados.fornecedorCnpj);
  if (fornCnpj && !documentoFornecedorValido(fornCnpj)) {
    return { ok: false, erro: "CNPJ da empresa inválido. Confira os números." };
  }
  const placa = placaParaGravar(dados.placa);
  if (placa && !placaCompleta(placa)) {
    return { ok: false, erro: "Placa incompleta. Use o formato ABC1234 ou ABC1D23." };
  }
  const telefone = somenteDigitos(dados.motoristaTelefone);
  if (telefone && telefone.length < 10) {
    return { ok: false, erro: "Telefone incompleto. Informe o DDD e o número." };
  }
  if (!Number.isInteger(dados.volumes) || dados.volumes < 1) {
    return { ok: false, erro: "Informe a quantidade de volumes." };
  }

  const payload = {
    fornecedor_id: dados.fornecedorId ?? null,
    fornecedor_nome: normalizarTexto(dados.fornecedorNome),
    fornecedor_cnpj: fornCnpj || null,
    carro_proprio: dados.carroProprio,
    transportadora_nome: dados.carroProprio ? null : normalizarTexto(dados.transportadoraNome),
    transportadora_cnpj: dados.carroProprio ? null : transpCnpj || null,
    motorista_nome: normalizarTexto(dados.motoristaNome),
    motorista_telefone: telefone ? formatarCelular(telefone) : null,
    placa: placa || null,
    tipo_veiculo_id: dados.tipoVeiculoId,
    volumes: dados.volumes,
    data: dados.data ?? null,
    hora: dados.hora ?? null,
    numero_pedido: normalizarTexto(dados.numeroPedido),
    nota_fiscal: normalizarTexto(dados.notaFiscal),
    ja_chegou: !!dados.jaChegou,
    aceite: !!dados.aceite,
  };

  const { data, error } = await supabase.rpc("recebimento_criar", {
    p_dados: payload as unknown as Json,
    p_fuso: FUSO_PORTARIA,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível agendar.") };

  revalidar();
  return { ok: true, dados: data as unknown as RecebimentoCriado };
}

export async function moverRecebimento(id: number, para: StatusAtivo): Promise<Resultado> {
  const { permitido } = await exigirOperacao();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("recebimento_mover", { p_id: id, p_para: para });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível mover o cartão.") };

  revalidar();
  return { ok: true };
}

/** Fornecedor (o proprio, ainda agendado) ou nivel 1 - o banco confere qual. */
export async function cancelarRecebimento(id: number, motivo?: string): Promise<Resultado> {
  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("recebimento_cancelar", {
    p_id: id,
    p_motivo: normalizarTexto(motivo) || null,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível cancelar.") };

  revalidar();
  return { ok: true };
}

export type FornecedorEscolhido = Pick<
  RecebimentoFornecedorRow,
  "id" | "codigo_erp" | "razao_social" | "cnpj" | "cidade" | "uf" | "ramo"
>;

/**
 * Seletor de fornecedor do "Agendar entrega" interno: nome, codigo ou CNPJ.
 * Mesma busca da tela de fornecedores, limitada a poucas linhas.
 */
export async function buscarFornecedores(termo: string): Promise<Resultado<FornecedorEscolhido[]>> {
  const sessao = await exigirSessao();
  const cap = capacidadesDaSessao(sessao);
  if (!cap.recebimento && !cap.portaria && !cap.agendamento) return { ok: false, erro: SEM_PERMISSAO };

  const t = (termo ?? "").trim();
  if (t.length < 2) return { ok: true, dados: [] };

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("recebimento_fornecedores", {
    p_busca: t,
    p_filtro: "TODOS",
    p_limite: 10,
    p_offset: 0,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível buscar.") };
  return {
    ok: true,
    dados: (data ?? []).map((f) => ({
      id: f.id,
      codigo_erp: f.codigo_erp,
      razao_social: f.razao_social,
      cnpj: f.cnpj,
      cidade: f.cidade,
      uf: f.uf,
      ramo: f.ramo,
    })),
  };
}

/** Busca do modal manual: o CNPJ digitado contra a base do ERP. */
export async function buscarFornecedorPorCnpj(
  cnpj: string,
): Promise<Resultado<Pick<RecebimentoFornecedorRow, "id" | "codigo_erp" | "razao_social" | "cidade" | "uf"> | null>> {
  const { permitido } = await exigirOperacao();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const digitos = somenteDigitos(cnpj);
  if (digitos.length < 11) return { ok: true, dados: null };

  const supabase = await supabaseServidor();
  const { data } = await supabase
    .from("recebimento_fornecedor")
    .select("id, codigo_erp, razao_social, cidade, uf")
    .eq("cnpj", digitos)
    .order("situacao_erp", { ascending: true })
    .limit(1)
    .maybeSingle();
  return { ok: true, dados: data ?? null };
}

// ---------------------------------------------------------------------------
// Acompanhamento publico
// ---------------------------------------------------------------------------

export interface Acompanhamento {
  protocolo: string;
  fornecedor: string;
  veiculo: string;
  volumes: number;
  ajudantes: number;
  data: string;
  hora: string;
  status: RecebimentoAgendamentoRow["status"];
  motivo_cancelamento: string | null;
  chegada_em: string | null;
  inicio_descarga_em: string | null;
  concluido_em: string | null;
  cancelado_em: string | null;
}

/** Sem login (ACO-01). A funcao do banco expoe so os campos da tela. */
export async function acompanharProtocolo(protocolo: string): Promise<Resultado<Acompanhamento | null>> {
  const p = (protocolo ?? "").trim().toUpperCase();
  if (!/^IMK-\d{8}-\d{4}$/.test(p)) {
    return { ok: false, erro: "Protocolo no formato IMK-AAAAMMDD-NNNN." };
  }
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("recebimento_acompanhar", {
    p_protocolo: p,
    p_fuso: FUSO_PORTARIA,
  });
  if (error) return { ok: false, erro: "Não foi possível consultar agora. Tente de novo." };
  return { ok: true, dados: (data as unknown as Acompanhamento | null) ?? null };
}

// ---------------------------------------------------------------------------
// Configuracoes (nivel 1)
// ---------------------------------------------------------------------------

export interface DadosConfiguracao {
  horarioAbertura: string;
  horarioFechamento: string;
  diasUteis: number[];
  pausaInicio: string | null;
  pausaFim: string | null;
  vagasDoca: number;
  antecedenciaHoras: number;
  toleranciaAtrasoMin: number;
  limiteVolumesReforco: number;
  ajudantesReforco: number;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function salvarConfiguracao(d: DadosConfiguracao): Promise<Resultado> {
  const { sessao, permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  if (!HORA.test(d.horarioAbertura) || !HORA.test(d.horarioFechamento)) {
    return { ok: false, erro: "Informe abertura e fechamento no formato HH:MM." };
  }
  if (d.horarioAbertura >= d.horarioFechamento) {
    return {
      ok: false,
      erro: "O horário de abertura precisa ser antes do horário de fechamento.",
    };
  }
  const pausa = d.pausaInicio && d.pausaFim;
  if (pausa && (!HORA.test(d.pausaInicio!) || !HORA.test(d.pausaFim!) || d.pausaInicio! >= d.pausaFim!)) {
    return { ok: false, erro: "A pausa precisa começar antes de terminar." };
  }
  const dias = [...new Set(d.diasUteis)].filter((x) => x >= 1 && x <= 7).sort();
  if (dias.length === 0) return { ok: false, erro: "Escolha pelo menos um dia de funcionamento." };

  const inteiros = [
    d.vagasDoca,
    d.antecedenciaHoras,
    d.toleranciaAtrasoMin,
    d.limiteVolumesReforco,
    d.ajudantesReforco,
  ];
  if (inteiros.some((n) => !Number.isInteger(n) || n < 0) || d.vagasDoca < 1 || d.limiteVolumesReforco < 1) {
    return { ok: false, erro: "Preencha os números com valores inteiros maiores que zero." };
  }

  const supabase = await supabaseServidor();
  const { error } = await supabase
    .from("recebimento_config")
    .update({
      horario_abertura: d.horarioAbertura,
      horario_fechamento: d.horarioFechamento,
      dias_uteis: dias,
      pausa_inicio: pausa ? d.pausaInicio : null,
      pausa_fim: pausa ? d.pausaFim : null,
      vagas_doca: d.vagasDoca,
      antecedencia_horas: d.antecedenciaHoras,
      tolerancia_atraso_min: d.toleranciaAtrasoMin,
      limite_volumes_reforco: d.limiteVolumesReforco,
      ajudantes_reforco: d.ajudantesReforco,
      atualizado_por_login: sessao.perfil?.login ?? null,
    })
    .eq("id", 1);
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível salvar.") };

  revalidatePath("/recebimento/configuracoes");
  revalidatePath("/agendamento/configuracoes");
  revalidar();
  return { ok: true };
}

export interface DadosTipoVeiculo {
  id?: number;
  nome: string;
  duracaoMin: number;
  ajudantes: number;
  ativo: boolean;
  ordem: number;
  /** Nulo = sem limite diario no portal. */
  limiteDiarioPortal: number | null;
  /** "HH:MM" cheio; nulo = toda a grade no portal. */
  horaPortal: string | null;
}

export async function salvarTipoVeiculo(t: DadosTipoVeiculo): Promise<Resultado> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const nome = normalizarTexto(t.nome);
  if (!nome) return { ok: false, erro: "Informe o nome do veículo." };
  if (!Number.isInteger(t.duracaoMin) || t.duracaoMin < 30) {
    return { ok: false, erro: "O tempo de descarga precisa ser de pelo menos 30 minutos." };
  }
  if (!Number.isInteger(t.ajudantes) || t.ajudantes < 0) {
    return { ok: false, erro: "Informe a quantidade de ajudantes." };
  }
  if (t.limiteDiarioPortal !== null && (!Number.isInteger(t.limiteDiarioPortal) || t.limiteDiarioPortal < 1)) {
    return { ok: false, erro: "O limite por dia no portal precisa ser 1 ou mais (em branco = sem limite)." };
  }
  // a grade e de hora em hora: horario quebrado nunca seria oferecido
  if (t.horaPortal !== null && !/^([01]\d|2[0-3]):00$/.test(t.horaPortal)) {
    return { ok: false, erro: "O horário fixo no portal precisa ser uma hora cheia (ex.: 09:00)." };
  }

  const supabase = await supabaseServidor();
  const linha = {
    nome,
    duracao_min: t.duracaoMin,
    ajudantes: t.ajudantes,
    ativo: t.ativo,
    ordem: t.ordem,
    limite_diario_portal: t.limiteDiarioPortal,
    hora_portal: t.horaPortal,
  };
  const { error } = t.id
    ? await supabase.from("recebimento_tipo_veiculo").update(linha).eq("id", t.id)
    : await supabase.from("recebimento_tipo_veiculo").insert(linha);
  if (error) {
    return {
      ok: false,
      erro: error.code === "23505" ? `Já existe o veículo ${nome}.` : mensagem(error, "Não foi possível salvar."),
    };
  }

  revalidatePath("/recebimento/configuracoes");
  revalidatePath("/agendamento/configuracoes");
  return { ok: true };
}

export async function adicionarBloqueio(data: string, motivo: string): Promise<Resultado> {
  const { sessao, permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { ok: false, erro: "Informe a data." };
  const m = normalizarTexto(motivo);
  if (!m) return { ok: false, erro: "Informe o motivo (feriado, inventário...)." };

  const supabase = await supabaseServidor();
  const { error } = await supabase
    .from("recebimento_bloqueio")
    .insert({ data, motivo: m, criado_por_login: sessao.perfil?.login ?? null });
  if (error) {
    return {
      ok: false,
      erro: error.code === "23505" ? "Essa data já está bloqueada." : mensagem(error, "Não foi possível bloquear."),
    };
  }
  revalidatePath("/recebimento/configuracoes");
  revalidatePath("/agendamento/configuracoes");
  return { ok: true };
}

/**
 * Exclui o tipo de veiculo (0032). O banco recusa se ha entrega em andamento;
 * os agendamentos antigos ficam com o nome congelado em `veiculo`.
 */
export async function excluirTipoVeiculo(id: number): Promise<Resultado<{ nome: string; historico: number }>> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };
  if (!Number.isInteger(id) || id < 1) return { ok: false, erro: "Veículo inválido." };

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("recebimento_excluir_tipo_veiculo", { p_id: id });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível excluir o veículo.") };

  revalidatePath("/recebimento/configuracoes");
  revalidatePath("/agendamento/configuracoes");
  return { ok: true, dados: data as { nome: string; historico: number } };
}

export async function removerBloqueio(data: string): Promise<Resultado> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const supabase = await supabaseServidor();
  const { error } = await supabase.from("recebimento_bloqueio").delete().eq("data", data);
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível remover.") };
  revalidatePath("/recebimento/configuracoes");
  revalidatePath("/agendamento/configuracoes");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Fornecedores (nivel 1)
// ---------------------------------------------------------------------------

export interface LinhaImportacao {
  codigo_erp: string;
  razao_social: string;
  nome_fantasia?: string;
  cnpj?: string;
  ie?: string;
  cidade?: string;
  uf?: string;
  ramo?: string;
  situacao_erp?: string;
}

/** O CSV e lido no navegador; aqui chegam lotes ja em colunas. */
export async function importarFornecedores(
  linhas: LinhaImportacao[],
): Promise<Resultado<{ novos: number; atualizados: number }>> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };
  if (!Array.isArray(linhas) || linhas.length === 0) return { ok: false, erro: "Arquivo vazio." };
  if (linhas.length > 2000) return { ok: false, erro: "Envie no máximo 2.000 linhas por lote." };

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("recebimento_importar_fornecedores", {
    p_linhas: linhas as unknown as Json,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível importar.") };

  revalidarFornecedores();
  return { ok: true, dados: data as unknown as { novos: number; atualizados: number } };
}

export interface DadosNovoFornecedor {
  razaoSocial: string;
  cnpj: string;
  nomeFantasia?: string;
  /** Vazio = fornecedor ainda fora do ERP: o codigo vira "M" + CNPJ. */
  codigoErp?: string;
  ie?: string;
  cidade?: string;
  uf?: string;
  ramo?: string;
  emailContato?: string;
  gerarAcesso: boolean;
}

/**
 * Cadastro manual, para o fornecedor que ainda nao veio na base do ERP. Mesmo
 * caminho de gravacao da importacao (`recebimento_importar_fornecedores`), mas
 * aqui nunca sobrescreve: CNPJ ou codigo repetido e recusado.
 */
export async function cadastrarFornecedor(
  d: DadosNovoFornecedor,
): Promise<Resultado<{ fornecedorId: number; credencial: CredencialGerada | null; aviso?: string }>> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const razao = normalizarTexto(d.razaoSocial);
  const cnpj = somenteDigitos(d.cnpj);
  if (!razao) return { ok: false, erro: "Informe a razão social." };
  if (!documentoFornecedorValido(cnpj)) return { ok: false, erro: "CNPJ inválido. Confira os números." };
  const uf = normalizarTexto(d.uf);
  if (uf && !/^[A-Z]{2}$/.test(uf)) return { ok: false, erro: "UF com duas letras (ex.: SP)." };
  const codigo = normalizarTexto(d.codigoErp) || `M${cnpj}`;
  // o codigo entra no filtro `.or()` abaixo: virgula ou parentese quebrariam a consulta
  if (!/^[A-Z0-9._/-]{1,30}$/.test(codigo)) {
    return { ok: false, erro: "Código do ERP só com letras, números, ponto, barra ou hífen." };
  }

  const supabase = await supabaseServidor();
  const { data: existente } = await supabase
    .from("recebimento_fornecedor")
    .select("codigo_erp, razao_social, cnpj")
    .or(`cnpj.eq.${cnpj},codigo_erp.eq.${codigo}`)
    .limit(1)
    .maybeSingle();
  if (existente) {
    return {
      ok: false,
      erro:
        existente.cnpj === cnpj
          ? `Já existe fornecedor com este CNPJ: ${existente.razao_social} (código ${existente.codigo_erp}).`
          : `O código ${codigo} já é de ${existente.razao_social}.`,
    };
  }

  const { error } = await supabase.rpc("recebimento_importar_fornecedores", {
    p_linhas: [
      {
        codigo_erp: codigo,
        razao_social: razao,
        nome_fantasia: normalizarTexto(d.nomeFantasia),
        cnpj,
        ie: normalizarTexto(d.ie),
        cidade: normalizarTexto(d.cidade),
        uf,
        ramo: normalizarTexto(d.ramo),
        situacao_erp: "ATIVO",
      },
    ] as unknown as Json,
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível cadastrar.") };

  const { data: criado } = await supabase
    .from("recebimento_fornecedor")
    .select("id")
    .eq("codigo_erp", codigo)
    .single();
  if (!criado) return { ok: false, erro: "Cadastro gravado, mas não foi possível relê-lo." };

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: "FORNECEDOR CADASTRADO",
    registro: codigo,
    detalhe: `${razao} | CNPJ ${formatarCnpj(cnpj)}`,
  });

  revalidarFornecedores();

  if (!d.gerarAcesso) return { ok: true, dados: { fornecedorId: criado.id, credencial: null } };

  // o cadastro fica mesmo se o acesso falhar: da para gerar de novo na lista
  const acesso = await gerarAcessoFornecedor(criado.id, d.emailContato ?? "");
  return {
    ok: true,
    dados: {
      fornecedorId: criado.id,
      credencial: acesso.ok ? (acesso.dados ?? null) : null,
      aviso: acesso.ok ? undefined : `Fornecedor cadastrado, mas o acesso não foi gerado: ${acesso.erro}`,
    },
  };
}

function gerarSenha(): string {
  let s = "";
  for (let i = 0; i < TAMANHO_SENHA_FORNECEDOR; i++) {
    s += ALFABETO_SENHA[randomInt(ALFABETO_SENHA.length)];
  }
  return s;
}

export interface CredencialGerada {
  razaoSocial: string;
  cnpj: string;
  senha: string;
  /** E-mail para onde vai o "esqueci minha senha"; null = so o Recebimento redefine. */
  emailRecuperacao: string | null;
  aviso?: string;
}

const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Gera (ou regera) o acesso do fornecedor. A senha aparece UMA vez, no modal
 * de quem gerou; o banco guarda so o hash do Auth (D-23). Cada geracao
 * invalida a anterior e obriga a troca no primeiro acesso.
 */
export async function gerarAcessoFornecedor(
  fornecedorId: number,
  emailContato: string,
): Promise<Resultado<CredencialGerada>> {
  const { sessao, permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const email = (emailContato ?? "").trim().toLowerCase();
  if (email && !EMAIL_VALIDO.test(email)) {
    return { ok: false, erro: "E-mail de contato inválido." };
  }

  const admin = supabaseAdmin();
  let aviso: string | undefined;
  let emailFinal: string | null = email || null;
  const { data: f } = await admin
    .from("recebimento_fornecedor")
    .select("*")
    .eq("id", fornecedorId)
    .maybeSingle();
  if (!f) return { ok: false, erro: "Fornecedor não encontrado." };

  const cnpj = somenteDigitos(f.cnpj);
  if (!documentoFornecedorValido(cnpj)) {
    return {
      ok: false,
      erro: "O cadastro do ERP não tem CNPJ válido para este fornecedor — corrija no ERP e importe de novo.",
    };
  }

  const [{ data: atual }, { data: mesmoCnpj }] = await Promise.all([
    admin.from("recebimento_fornecedor_acesso").select("*").eq("fornecedor_id", fornecedorId).maybeSingle(),
    admin.from("recebimento_fornecedor_acesso").select("fornecedor_id").eq("cnpj", cnpj).maybeSingle(),
  ]);
  if (mesmoCnpj && mesmoCnpj.fornecedor_id !== fornecedorId) {
    return {
      ok: false,
      erro: "Outro código do ERP com o mesmo CNPJ já tem acesso. O login é por CNPJ: só um deles pode entrar.",
    };
  }

  const senha = gerarSenha();
  const quem = sessao.perfil?.login ?? null;
  const agora = new Date().toISOString();

  if (atual) {
    const { error } = await admin.auth.admin.updateUserById(atual.user_id, {
      password: senha,
      ban_duration: "none",
    });
    if (error) return { ok: false, erro: mensagem(error, "Não foi possível gerar a senha.") };

    emailFinal = email || atual.email_contato;
    aviso = await sincronizarEmailDeLogin(atual.user_id, cnpj, emailFinal);

    await admin
      .from("recebimento_fornecedor_acesso")
      .update({
        ativo: true,
        trocar_senha: true,
        email_contato: emailFinal,
        enviado_em: agora,
        enviado_por_login: quem,
      })
      .eq("user_id", atual.user_id);
  } else {
    // Com e-mail de contato, ele e o login do Auth: e por ele que o
    // "esqueci minha senha" chega. O fornecedor continua digitando o CNPJ.
    const criarCom = (emailLogin: string) =>
      admin.auth.admin.createUser({
        email: emailLogin,
        password: senha,
        email_confirm: true,
        // `tipo` faz o gatilho de perfil ignorar este usuario (0021)
        user_metadata: { tipo: "fornecedor", full_name: f.razao_social },
      });
    let { data: criado, error } = await criarCom(email || emailDoFornecedor(cnpj));
    if (error && email) {
      // e-mail ja e de outra conta do portal: cria com o sintetico
      ({ data: criado, error } = await criarCom(emailDoFornecedor(cnpj)));
      if (!error) {
        aviso = `O e-mail ${email} já é usado por outra conta do portal. O fornecedor entra normalmente pelo CNPJ, mas não vai conseguir recuperar a senha sozinho.`;
      }
    }
    if (error || !criado.user) {
      return { ok: false, erro: mensagem(error, "Não foi possível criar o acesso.") };
    }

    const { error: erroAcesso } = await admin.from("recebimento_fornecedor_acesso").insert({
      user_id: criado.user.id,
      fornecedor_id: fornecedorId,
      cnpj,
      email_contato: email || null,
      enviado_em: agora,
      enviado_por_login: quem,
    });
    if (erroAcesso) {
      // sem o vinculo o usuario do Auth seria um orfao que entra e nao ve nada
      await admin.auth.admin.deleteUser(criado.user.id);
      return { ok: false, erro: mensagem(erroAcesso, "Não foi possível criar o acesso.") };
    }
  }

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: atual ? "ACESSO FORNECEDOR REENVIADO" : "ACESSO FORNECEDOR GERADO",
    registro: f.codigo_erp,
    detalhe: `${f.razao_social} | CNPJ ${formatarCnpj(cnpj)}`,
  });

  revalidarFornecedores();
  return {
    ok: true,
    dados: {
      razaoSocial: f.razao_social,
      cnpj: formatarCnpj(cnpj),
      senha,
      emailRecuperacao: aviso ? null : emailFinal,
      aviso,
    },
  };
}

/**
 * Troca so o e-mail de contato (sem gerar senha nova). Ele e tambem o destino
 * do "esqueci minha senha" do fornecedor.
 */
export async function alterarEmailFornecedor(
  fornecedorId: number,
  emailContato: string,
): Promise<Resultado<{ aviso?: string }>> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const email = (emailContato ?? "").trim().toLowerCase();
  if (email && !EMAIL_VALIDO.test(email)) return { ok: false, erro: "E-mail de contato inválido." };

  const admin = supabaseAdmin();
  const { data: acesso } = await admin
    .from("recebimento_fornecedor_acesso")
    .select("user_id, cnpj")
    .eq("fornecedor_id", fornecedorId)
    .maybeSingle();
  if (!acesso) return { ok: false, erro: "Gere o acesso primeiro; o e-mail vai junto." };

  const aviso = await sincronizarEmailDeLogin(acesso.user_id, acesso.cnpj, email || null);
  await admin
    .from("recebimento_fornecedor_acesso")
    .update({ email_contato: email || null })
    .eq("user_id", acesso.user_id);

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: "E-MAIL FORNECEDOR ALTERADO",
    registro: acesso.cnpj,
    detalhe: email || "(sem e-mail)",
  });

  revalidarFornecedores();
  return { ok: true, dados: { aviso } };
}

/** Desativa sem apagar: os agendamentos continuam ligados ao fornecedor. */
export async function definirAcessoAtivo(fornecedorId: number, ativo: boolean): Promise<Resultado> {
  const { permitido } = await exigirAdminRecebimento();
  if (!permitido) return { ok: false, erro: SEM_PERMISSAO };

  const admin = supabaseAdmin();
  const { data: acesso } = await admin
    .from("recebimento_fornecedor_acesso")
    .select("user_id, cnpj")
    .eq("fornecedor_id", fornecedorId)
    .maybeSingle();
  if (!acesso) return { ok: false, erro: "Este fornecedor ainda não tem acesso." };

  // o banimento derruba o login no Auth; o `ativo` derruba o RLS
  const { error } = await admin.auth.admin.updateUserById(acesso.user_id, {
    ban_duration: ativo ? "none" : "876000h",
  });
  if (error) return { ok: false, erro: mensagem(error, "Não foi possível alterar o acesso.") };

  await admin.from("recebimento_fornecedor_acesso").update({ ativo }).eq("user_id", acesso.user_id);

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: ativo ? "ACESSO FORNECEDOR REATIVADO" : "ACESSO FORNECEDOR DESATIVADO",
    registro: acesso.cnpj,
  });

  revalidarFornecedores();
  return { ok: true };
}
