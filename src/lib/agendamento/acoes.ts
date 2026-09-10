"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { exigirDepartamento, exigirSessao } from "@/lib/auth/sessao";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import { normalizarTexto, placaParaGravar } from "@/lib/portaria/mascaras";
import { formatarDataHora } from "@/lib/portaria/datas";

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

  revalidatePath("/agendamento");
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

  revalidatePath("/agendamento");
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
  extras: { placa?: string; tipoVeiculo?: string } = {},
): Promise<ResultadoAgendamento> {
  await exigirDepartamento("portaria");

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("agendamento_registrar_entrada", {
    p_id: id,
    p_placa: placaParaGravar(extras.placa) || null,
    p_tipo_veiculo: normalizarTexto(extras.tipoVeiculo) || null,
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
  revalidatePath("/agendamento");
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
  revalidatePath("/agendamento");
  return { ok: true };
}
