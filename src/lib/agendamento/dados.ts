// Leituras do modulo Agendamento. Somente servidor.
import { supabaseServidor } from "@/lib/supabase/server";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";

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

export interface MeuAgendamento {
  id: number;
  visitante_nome: string;
  visitante_documento: string | null;
  visitante_telefone: string | null;
  empresa: string | null;
  placa: string | null;
  previsto_em: string;
  previsto_ate: string | null;
  motivo: string | null;
  observacao: string | null;
  situacao: SituacaoAgendamento;
  chegada_em: string | null;
  recebido_por_login: string | null;
  motivo_cancelamento: string | null;
  criado_por_login: string | null;
  anfitriao_nome: string | null;
}

/**
 * O que este usuario agendou. O RLS ja restringe ao proprio, exceto para quem
 * e da portaria ou do agendamento - que enxergam tudo, por isso o filtro
 * explicito quando `somenteMeus`.
 */
export async function obterMeusAgendamentos({
  somenteMeus = true,
  dias = 30,
}: { somenteMeus?: boolean; dias?: number } = {}): Promise<MeuAgendamento[]> {
  const supabase = await supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();

  let q = supabase
    .from("agendamento")
    .select(
      "id, visitante_nome, visitante_documento, visitante_telefone, empresa, placa, previsto_em, previsto_ate, motivo, observacao, situacao, chegada_em, recebido_por_login, motivo_cancelamento, criado_por_login, anfitriao_nome",
    )
    .gte("previsto_em", desde)
    .order("previsto_em", { ascending: false })
    .limit(300);

  if (somenteMeus) q = q.eq("criado_por", user.id);

  const { data, error } = await q;
  if (error) {
    console.error("[agendamento] meus", error);
    return [];
  }
  return (data ?? []) as MeuAgendamento[];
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
