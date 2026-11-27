// Leituras do modulo Agendamento. Somente servidor.
import { supabaseServidor } from "@/lib/supabase/server";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { fimExclusivo, inicioDoDia } from "@/lib/portaria/datas";

export type SituacaoAgendamento = "AGENDADO" | "CHEGOU" | "CANCELADO" | "NAO_COMPARECEU";

/** Linha da agenda que a portaria consulta (public.agendamento_agenda). */
export interface LinhaAgenda {
  id: number;
  visitante_nome: string;
  visitante_documento: string | null;
  visitante_telefone: string | null;
  empresa: string | null;
  placa: string | null;
  previsto_em: string;
  previsto_ate: string | null;
  anfitriao_nome: string | null;
  anfitriao_login: string | null;
  setor: string | null;
  motivo: string | null;
  observacao: string | null;
  situacao: SituacaoAgendamento;
  /** Ficou para tras sem ninguem dar baixa. */
  atrasado: boolean;
  acesso_id: number | null;
  chegada_em: string | null;
}

/** Agenda da portaria: a janela pedida + os atrasados ainda em aberto. */
export async function obterAgenda(dias = 1): Promise<LinhaAgenda[]> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("agendamento_agenda", {
    p_dias: dias,
    p_fuso: FUSO_PORTARIA,
  });
  if (error) {
    console.error("[agendamento] agenda", error);
    return [];
  }
  return (data ?? []) as LinhaAgenda[];
}

/** Um agendamento, para pre-preencher a entrada na portaria. */
export async function obterAgendamento(id: number): Promise<LinhaAgenda | null> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase
    .from("agendamento")
    .select(
      "id, visitante_nome, visitante_documento, visitante_telefone, empresa, placa, previsto_em, previsto_ate, anfitriao_nome, anfitriao_login, motivo, observacao, situacao, acesso_id, chegada_em",
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  return { ...data, setor: null, atrasado: false } as unknown as LinhaAgenda;
}

/** Visita como o painel do Agendamento mostra (Visitantes e Controle de portaria). */
export interface VisitaPainel {
  id: number;
  visitante_nome: string;
  visitante_documento: string | null;
  empresa: string | null;
  placa: string | null;
  veiculo: string | null;
  cor: string | null;
  previsto_em: string;
  motivo: string | null;
  observacao: string | null;
  situacao: SituacaoAgendamento;
  chegada_em: string | null;
  saida_em: string | null;
  acesso_id: number | null;
  anfitriao_nome: string | null;
  criado_por: string | null;
  setor: string | null;
}

/**
 * Visitas entre dois instantes (ISO). O RLS ja limita: o setor Agendamento e
 * a portaria enxergam tudo; os demais, o que agendaram.
 */
export async function obterVisitas(desde: string, ateExclusivo: string): Promise<VisitaPainel[]> {
  const supabase = await supabaseServidor();
  const [{ data, error }, { data: setores }] = await Promise.all([
    supabase
      .from("agendamento")
      .select(
        "id, visitante_nome, visitante_documento, empresa, placa, veiculo, cor, previsto_em, motivo, observacao, situacao, chegada_em, saida_em, acesso_id, anfitriao_nome, criado_por, department_id",
      )
      .gte("previsto_em", desde)
      .lt("previsto_em", ateExclusivo)
      .order("previsto_em")
      .limit(1000),
    supabase.from("departments").select("id, name"),
  ]);
  if (error) {
    console.error("[agendamento] visitas", error);
    return [];
  }
  const nomes = new Map((setores ?? []).map((d) => [d.id, d.name]));
  const saidas = await saidasNoMovimento((data ?? []).map((v) => v.acesso_id));
  return (data ?? []).map(({ department_id, ...v }) => ({
    ...v,
    // a saida dada direto no Movimento da portaria tambem encerra a visita
    saida_em: v.saida_em ?? (v.acesso_id ? (saidas.get(v.acesso_id) ?? null) : null),
    setor: department_id ? (nomes.get(department_id) ?? null) : null,
  })) as VisitaPainel[];
}

/**
 * Saida registrada no Movimento para as visitas que entraram por la. Quem nao
 * tem o setor Portaria nao le o Movimento (RLS) - ai vale so a saida da visita.
 */
async function saidasNoMovimento(ids: Array<number | null>): Promise<Map<number, string>> {
  const validos = [...new Set(ids.filter((id): id is number => !!id))];
  if (validos.length === 0) return new Map();
  const supabase = await supabaseServidor();
  const { data } = await supabase
    .from("portaria_acesso")
    .select("id, saida_em")
    .in("id", validos)
    .not("saida_em", "is", null);
  return new Map((data ?? []).map((a) => [a.id, a.saida_em as string]));
}

export type TipoRelatorioVisitas = "TODAS" | "ENTRADAS" | "NAO_COMPARECEU" | "CANCELADAS";

export interface LinhaRelatorioVisita extends VisitaPainel {
  visitante_telefone: string | null;
  recebido_por_login: string | null;
  criado_por_login: string | null;
  motivo_cancelamento: string | null;
  cancelado_por_login: string | null;
  cancelado_em: string | null;
  criado_em: string;
}

/**
 * Relatorio de visitas do Agendamento, pela data prevista da visita - o mesmo
 * recorte do Controle de portaria. "Nao compareceu" inclui a visita que ficou
 * AGENDADO com o horario ja passado: ninguem marca no-show a mao.
 */
export async function obterRelatorioVisitas({
  de,
  ate,
  tipo,
}: {
  de: string;
  ate: string;
  tipo: TipoRelatorioVisitas;
}): Promise<LinhaRelatorioVisita[]> {
  const supabase = await supabaseServidor();
  let q = supabase
    .from("agendamento")
    .select(
      "id, visitante_nome, visitante_documento, visitante_telefone, empresa, placa, veiculo, cor, previsto_em, motivo, observacao, situacao, chegada_em, saida_em, acesso_id, anfitriao_nome, criado_por, criado_por_login, recebido_por_login, motivo_cancelamento, cancelado_por_login, cancelado_em, criado_em, department_id",
    )
    .gte("previsto_em", inicioDoDia(de))
    .lt("previsto_em", fimExclusivo(ate))
    .order("previsto_em")
    .limit(2000);
  if (tipo === "ENTRADAS") q = q.eq("situacao", "CHEGOU");
  if (tipo === "CANCELADAS") q = q.eq("situacao", "CANCELADO");
  if (tipo === "NAO_COMPARECEU") {
    q = q.or(`situacao.eq.NAO_COMPARECEU,and(situacao.eq.AGENDADO,previsto_em.lt.${new Date().toISOString()})`);
  }

  const [{ data, error }, { data: setores }] = await Promise.all([
    q,
    supabase.from("departments").select("id, name"),
  ]);
  if (error) {
    console.error("[agendamento] relatorio", error);
    return [];
  }
  const nomes = new Map((setores ?? []).map((d) => [d.id, d.name]));
  const saidas = await saidasNoMovimento((data ?? []).map((v) => v.acesso_id));
  return (data ?? []).map(({ department_id, ...v }) => ({
    ...v,
    saida_em: v.saida_em ?? (v.acesso_id ? (saidas.get(v.acesso_id) ?? null) : null),
    setor: department_id ? (nomes.get(department_id) ?? null) : null,
  })) as LinhaRelatorioVisita[];
}

/** Entrada de visitante dada pela portaria, para o sino do Agendamento. */
export interface EntradaVisita {
  id: number;
  visitante_nome: string;
  empresa: string | null;
  chegada_em: string;
  recebido_por_login: string | null;
}

/**
 * Entradas dos ultimos 7 dias nas visitas que a pessoa agendou ou recebe. So a
 * entrada da portaria preenche recebido_por_login - mudar o status a mao nao
 * conta como chegada. Avisa mesmo quando foi a propria pessoa que deu a
 * entrada: quem agendou quer o aviso de toda chegada das suas visitas.
 */
export async function obterEntradasParaAvisar(userId: string): Promise<EntradaVisita[]> {
  const supabase = await supabaseServidor();
  const desde = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from("agendamento")
    .select("id, visitante_nome, empresa, chegada_em, recebido_por_login")
    .or(`criado_por.eq.${userId},anfitriao_id.eq.${userId}`)
    .eq("situacao", "CHEGOU")
    .not("recebido_por_login", "is", null)
    .gte("chegada_em", desde)
    .order("chegada_em", { ascending: false })
    .limit(20);
  return (data ?? []) as EntradaVisita[];
}

/**
 * Quem esta dentro agora, de qualquer data (KPI do Controle de portaria - D-16).
 * So conta a visita que teve entrada na portaria (acesso no Movimento): a
 * chegada_em tambem e preenchida por mudanca de status ou cadastro "ja chegou",
 * e isso nao quer dizer que a pessoa passou pelo portao.
 */
export async function contarVisitasDentro(): Promise<number> {
  const supabase = await supabaseServidor();
  const { data } = await supabase
    .from("agendamento")
    .select("id, acesso_id")
    .eq("situacao", "CHEGOU")
    .not("acesso_id", "is", null)
    .is("saida_em", null)
    .limit(1000);
  const saidas = await saidasNoMovimento((data ?? []).map((v) => v.acesso_id));
  return (data ?? []).filter((v) => !saidas.has(v.acesso_id as number)).length;
}
