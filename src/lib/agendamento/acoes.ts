"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { exigirDepartamento, exigirSessao } from "@/lib/auth/sessao";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import {
  cpfValido,
  normalizarDocumento,
  normalizarTexto,
  placaParaGravar,
  somenteDigitos,
} from "@/lib/portaria/mascaras";
import { formatarDataHora } from "@/lib/portaria/datas";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";

export interface DadosAgendamento {
  visitanteNome: string;
  visitanteDocumento?: string;
  visitanteTelefone?: string;
  empresa?: string;
  /** ISO com fuso, vindo do <input type="datetime-local"> ja convertido. */
  previstoEm: string;
  previstoAte?: string;
  motivo?: string;
  observacao?: string;
}

export interface ResultadoAgendamento {
  ok: boolean;
  erro?: string;
  /** Chegada de visita ja registrada antes. */
  jaRegistrado?: boolean;
  /** A visita nao tem documento: so pelo formulario completo. */
  semDocumento?: boolean;
  dados?: { id: number };
}

/** Telas que mostram visitas: o painel do Agendamento e a agenda da portaria. */
function revalidarVisitas() {
  revalidatePath("/agendamento/visitantes");
  revalidatePath("/agendamento/portaria");
}

/** Dia da semana (0 = domingo) do instante, no fuso da portaria. */
function diaDaSemanaNoFuso(instante: Date): number {
  const nome = new Intl.DateTimeFormat("en-US", { timeZone: FUSO_PORTARIA, weekday: "short" }).format(
    instante,
  );
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(nome);
}

/**
 * Regras da reuniao do prototipo (6.11): nao ha visita em fim de semana e um
 * horario so tem uma visita na empresa inteira. O conflito e conferido por
 * funcao do banco: quem so enxerga as proprias visitas tambem precisa saber
 * se o horario e de outra pessoa.
 */
async function conferirHorarioDaVisita(
  previstoEm: Date,
  ignorarId: number | null,
): Promise<string | null> {
  const dia = diaDaSemanaNoFuso(previstoEm);
  if (dia === 0 || dia === 6) {
    return "Não há recebimento aos sábados e domingos — escolha um dia útil.";
  }
  const supabase = await supabaseServidor();
  const { data: ocupado } = await supabase.rpc("agendamento_horario_ocupado", {
    p_inicio: previstoEm.toISOString(),
    p_ignorar: ignorarId,
  });
  if (ocupado) {
    return "Já existe uma reunião marcada para este dia e horário. Escolha outro horário.";
  }
  return null;
}

function mensagem(erro: unknown, padrao: string): string {
  const e = erro as { message?: string } | null;
  return (e?.message || padrao).replace(/^.*?:\s*/, "").trim() || padrao;
}

/**
 * Agendar e ato de quem espera a visita, seja de qual setor for - por isso a
 * acao nao exige um departamento especifico, so sessao ativa. Quem le tudo e a
 * portaria; os demais enxergam apenas o que agendaram (RLS).
 */
export async function criarAgendamento(
  dados: DadosAgendamento,
): Promise<ResultadoAgendamento> {
  const sessao = await exigirSessao();

  const nome = normalizarTexto(dados.visitanteNome);
  if (!nome) return { ok: false, erro: "Informe o nome de quem vai visitar." };
  if (!dados.previstoEm) return { ok: false, erro: "Informe a data e a hora previstas." };

  const previstoEm = new Date(dados.previstoEm);
  if (Number.isNaN(previstoEm.getTime())) {
    return { ok: false, erro: "Data prevista invalida." };
  }

  const previstoAte = dados.previstoAte ? new Date(dados.previstoAte) : null;
  if (previstoAte && previstoAte < previstoEm) {
    return { ok: false, erro: "O fim da janela nao pode ser antes do inicio." };
  }

  const conflito = await conferirHorarioDaVisita(previstoEm, null);
  if (conflito) return { ok: false, erro: conflito };

  // o setor de quem agenda vira a etiqueta que a portaria le na tela
  const setor = sessao.departamentos[0]?.id ?? null;

  const supabase = await supabaseServidor();
  const { data, error } = await supabase
    .from("agendamento")
    .insert({
      visitante_nome: nome,
      visitante_documento: (dados.visitanteDocumento ?? "").trim().toUpperCase() || null,
      visitante_telefone: (dados.visitanteTelefone ?? "").trim() || null,
      empresa: normalizarTexto(dados.empresa) || null,
      previsto_em: previstoEm.toISOString(),
      previsto_ate: previstoAte ? previstoAte.toISOString() : null,
      anfitriao_id: sessao.userId,
      anfitriao_login: sessao.perfil?.login ?? null,
      anfitriao_nome: sessao.perfil?.full_name ?? sessao.perfil?.login ?? null,
      department_id: setor,
      motivo: normalizarTexto(dados.motivo) || null,
      observacao: (dados.observacao ?? "").trim() || null,
      criado_por: sessao.userId,
      criado_por_login: sessao.perfil?.login ?? null,
    })
    .select("id")
    .single();

  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel agendar.") };

  await registrarAuditoria({
    tipo: "ACESSO",
    acao: "VISITA AGENDADA",
    registro: nome,
    detalhe: `${formatarDataHora(previstoEm.toISOString())}${
      dados.empresa ? ` | ${normalizarTexto(dados.empresa)}` : ""
    }`,
  });

  revalidarVisitas();
  revalidatePath("/portaria/agendamento");
  return { ok: true, dados: { id: Number(data.id) } };
}

export async function cancelarAgendamento(
  id: number,
  motivo?: string,
): Promise<ResultadoAgendamento> {
  await exigirSessao();

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("agendamento_cancelar", {
    p_id: id,
    p_motivo: motivo ?? null,
  });

  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel cancelar.") };

  await registrarAuditoria({
    tipo: "ACESSO",
    acao: "VISITA CANCELADA",
    registro: String(id),
    detalhe: motivo ?? null,
  });

  revalidarVisitas();
  revalidatePath("/portaria/agendamento");
  return { ok: true };
}

/**
 * Entrada direta: cria o acesso com os dados combinados pelo setor e da baixa
 * na agenda, numa transacao so. E o caminho normal da chegada - o formulario
 * completo fica para quem precisa de ajudantes, prestador ou outros campos.
 *
 * O payload do acesso e montado NO BANCO, a partir do agendamento. O cliente
 * so diz qual visita e, opcionalmente, a placa que ele esta vendo no patio -
 * nome e documento nao passam pela rede, entao nao ha o que forjar.
 */
export async function registrarEntradaDaAgenda(
  id: number,
  extras: { placa?: string; tipoVeiculo?: string; documento?: string } = {},
): Promise<ResultadoAgendamento> {
  await exigirDepartamento("portaria");

  // Visita agendada sem CPF: o porteiro informa na hora (0024). Mesma regra da
  // entrada do motorista - CPF valido, gravado so com digitos.
  const documento = somenteDigitos(extras.documento);
  if (extras.documento !== undefined && extras.documento.trim() && !cpfValido(documento)) {
    return { ok: false, erro: "CPF invalido. Confira os numeros." };
  }

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("agendamento_registrar_entrada", {
    p_id: id,
    p_placa: placaParaGravar(extras.placa) || null,
    p_tipo_veiculo: normalizarTexto(extras.tipoVeiculo) || null,
    p_documento: documento || null,
  });

  if (error) {
    return { ok: false, erro: mensagem(error, "Nao foi possivel registrar a entrada.") };
  }

  const r = (data ?? {}) as { ok?: boolean; motivo?: string; acesso_id?: number };

  if (!r.ok && r.motivo === "ja_registrado") {
    return { ok: false, jaRegistrado: true, erro: "Esta visita ja teve a chegada registrada." };
  }
  if (!r.ok && r.motivo === "sem_documento") {
    return {
      ok: false,
      semDocumento: true,
      erro: "Esta visita foi agendada sem CPF. Use o formulario completo para informar.",
    };
  }

  revalidatePath("/portaria");
  revalidatePath("/portaria/agendamento");
  revalidarVisitas();
  return { ok: true, dados: { id: Number(r.acesso_id) } };
}

/**
 * Chegada sem acesso. Para quem foi atendido na recepcao e nao entrou na
 * planta - da baixa na agenda sem gerar registro de movimento.
 */
export async function marcarChegada(
  id: number,
  acessoId?: number,
): Promise<ResultadoAgendamento> {
  await exigirDepartamento("portaria");

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("agendamento_marcar_chegada", {
    p_id: id,
    p_acesso_id: acessoId ?? null,
  });

  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel registrar a chegada.") };

  const r = (data ?? {}) as { ok?: boolean; motivo?: string };
  if (!r.ok && r.motivo === "ja_registrado") {
    return { ok: false, jaRegistrado: true, erro: "Esta chegada ja havia sido registrada." };
  }

  revalidatePath("/portaria");
  revalidatePath("/portaria/agendamento");
  revalidarVisitas();
  return { ok: true };
}

export interface DadosVisitaEditada {
  visitanteNome: string;
  empresa?: string;
  /** ISO do inicio, ja no fuso da portaria. */
  previstoEm: string;
  motivo?: string;
}

/**
 * Edicao pelo calendario de Visitantes. Quem altera e quem agendou ou o
 * nivel 1 do Agendamento - a policy de UPDATE da 0007 ja garante.
 */
export async function atualizarVisita(
  id: number,
  dados: DadosVisitaEditada,
): Promise<ResultadoAgendamento> {
  await exigirSessao();
  const nome = normalizarTexto(dados.visitanteNome);
  if (!nome) return { ok: false, erro: "Informe o nome do visitante." };
  const previstoEm = new Date(dados.previstoEm);
  if (Number.isNaN(previstoEm.getTime())) return { ok: false, erro: "Informe a data e o horário." };

  const conflito = await conferirHorarioDaVisita(previstoEm, id);
  if (conflito) return { ok: false, erro: conflito };

  const supabase = await supabaseServidor();
  const { data, error } = await supabase
    .from("agendamento")
    .update({
      visitante_nome: nome,
      empresa: normalizarTexto(dados.empresa) || null,
      previsto_em: previstoEm.toISOString(),
      previsto_ate: new Date(previstoEm.getTime() + 3_600_000).toISOString(),
      motivo: normalizarTexto(dados.motivo) || null,
    })
    .eq("id", id)
    .select("id");

  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel salvar.") };
  if (!data?.length) {
    return { ok: false, erro: "Só quem agendou ou o administrador altera esta visita." };
  }

  revalidarVisitas();
  return { ok: true, dados: { id } };
}

export interface DadosChegadaVisita {
  documento?: string;
  placa?: string;
  veiculo?: string;
  cor?: string;
  observacao?: string;
}

/**
 * Controle de portaria do Agendamento. Se a visita ainda estava aguardando, a
 * entrada vai direto para o Movimento da portaria (cria o acesso, 0024), com o
 * instante do clique; depois grava os dados da chegada (cor, observacao).
 */
export async function registrarEntradaVisita(
  id: number,
  dados: DadosChegadaVisita,
): Promise<ResultadoAgendamento> {
  await exigirSessao();
  const supabase = await supabaseServidor();

  const { data: visita } = await supabase
    .from("agendamento")
    .select("chegada_em")
    .eq("id", id)
    .maybeSingle();

  if (visita && !visita.chegada_em) {
    const documento = normalizarDocumento(dados.documento);
    if (!documento) return { ok: false, erro: "Informe o documento do visitante (CNH, CPF ou RG)." };
    // 11 digitos e CPF: tem de ser valido; RG e CNH passam como digitados
    if (/^\d{11}$/.test(documento) && !cpfValido(documento)) {
      return { ok: false, erro: "CPF invalido. Confira os numeros." };
    }

    const { data, error } = await supabase.rpc("agendamento_registrar_entrada", {
      p_id: id,
      p_placa: placaParaGravar(dados.placa) || null,
      p_tipo_veiculo: normalizarTexto(dados.veiculo) || null,
      p_documento: documento,
    });
    if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel registrar a entrada.") };
    const r = (data ?? {}) as { ok?: boolean; motivo?: string };
    if (!r.ok && r.motivo !== "ja_registrado") {
      return { ok: false, erro: "Informe o documento do visitante (CNH, CPF ou RG)." };
    }
    revalidatePath("/portaria");
  }

  const { error } = await supabase.rpc("agendamento_visita_entrada", {
    p_id: id,
    p_documento: dados.documento ?? null,
    p_placa: placaParaGravar(dados.placa) || null,
    p_veiculo: dados.veiculo ?? null,
    p_cor: dados.cor ?? null,
    p_observacao: dados.observacao ?? null,
  });
  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel registrar a entrada.") };

  revalidarVisitas();
  revalidatePath("/portaria/agendamento");
  return { ok: true, dados: { id } };
}

/** Saida com o instante do clique; `reabrir` desfaz a saida marcada por engano. */
export async function registrarSaidaVisita(
  id: number,
  reabrir = false,
): Promise<ResultadoAgendamento> {
  await exigirSessao();
  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("agendamento_visita_saida", {
    p_id: id,
    p_reabrir: reabrir,
  });
  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel registrar a saida.") };

  revalidarVisitas();
  return { ok: true, dados: { id } };
}

/**
 * Exclui a visita da agenda (0025). Se ela ja entrou, a entrada no Movimento
 * da portaria vai junto - so o nivel 1 faz isso, e com motivo.
 */
export async function excluirVisita(id: number, motivo?: string): Promise<ResultadoAgendamento> {
  await exigirSessao();
  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("agendamento_excluir_visita", {
    p_id: id,
    p_motivo: normalizarTexto(motivo) || null,
  });
  if (error) return { ok: false, erro: mensagem(error, "Nao foi possivel excluir.") };

  revalidarVisitas();
  revalidatePath("/portaria");
  revalidatePath("/portaria/agendamento");
  revalidatePath("/portaria/relatorios");
  return { ok: true, dados: { id } };
}
