// Leituras do modulo Portaria. Somente servidor.
import { supabaseServidor } from "@/lib/supabase/server";
import {
  DIAS_INICIAIS_AUDITORIA,
  DIAS_NA_LISTA_MERCADORIA,
  DIAS_PENDENCIA_NA_GRADE,
  FUSO_PORTARIA,
} from "./constantes";
import { fimExclusivo, hojeNoFuso, inicioDoDia, somarDias } from "./datas";
import type {
  AuditoriaRow,
  LinhaGrade,
  MercadoriaRow,
  ProfileRow,
  TipoVeiculoRow,
} from "@/lib/tipos/database";

export async function obterGrade(dias = DIAS_PENDENCIA_NA_GRADE): Promise<LinhaGrade[]> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("portaria_grade", {
    p_dias: dias,
    p_fuso: FUSO_PORTARIA,
  });
  if (error) {
    console.error("[portaria] grade", error);
    return [];
  }
  return (data ?? []) as LinhaGrade[];
}

export async function obterMercadorias({
  dias = DIAS_NA_LISTA_MERCADORIA,
  somentePendentes = false,
}: { dias?: number; somentePendentes?: boolean } = {}): Promise<MercadoriaRow[]> {
  const supabase = await supabaseServidor();
  let q = supabase
    .from("portaria_mercadoria")
    .select("*")
    .gte("chegada_em", inicioDoDia(somarDias(hojeNoFuso(), -(dias - 1))))
    .order("chegada_em", { ascending: false })
    .limit(500);

  if (somentePendentes) q = q.is("entregue_em", null);

  const { data, error } = await q;
  if (error) {
    console.error("[portaria] mercadorias", error);
    return [];
  }
  return data ?? [];
}

/** Painel "MERCADORIAS NA PORTARIA": tudo que ainda nao foi retirado. */
export async function obterMercadoriasPendentes(): Promise<MercadoriaRow[]> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase
    .from("portaria_mercadoria")
    .select("*")
    .is("entregue_em", null)
    .order("chegada_em", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[portaria] mercadorias pendentes", error);
    return [];
  }
  return data ?? [];
}

export async function obterTiposVeiculo(): Promise<TipoVeiculoRow[]> {
  const supabase = await supabaseServidor();
  const { data } = await supabase
    .from("portaria_tipo_veiculo")
    .select("*")
    .eq("ativo", true)
    .order("nome");
  return data ?? [];
}

export async function obterResumo(): Promise<{
  entradas_hoje: number;
  dentro_agora: number;
  mercadorias_pendentes: number;
}> {
  const supabase = await supabaseServidor();
  const { data } = await supabase.rpc("portaria_resumo", { p_fuso: FUSO_PORTARIA });
  return (data ?? {
    entradas_hoje: 0,
    dentro_agora: 0,
    mercadorias_pendentes: 0,
  }) as { entradas_hoje: number; dentro_agora: number; mercadorias_pendentes: number };
}

// ---------------------------------------------------------------------------
// AUDITORIA (nivel 1)
// ---------------------------------------------------------------------------
export interface FiltroAuditoria {
  de?: string;
  ate?: string;
  tipo?: string;
  usuario?: string;
  pagina?: number;
  porPagina?: number;
}

export async function obterAuditoria(filtro: FiltroAuditoria = {}): Promise<{
  linhas: AuditoriaRow[];
  total: number;
}> {
  const supabase = await supabaseServidor();
  const de = filtro.de || somarDias(hojeNoFuso(), -(DIAS_INICIAIS_AUDITORIA - 1));
  const ate = filtro.ate || hojeNoFuso();
  const porPagina = filtro.porPagina ?? 200;
  const pagina = Math.max(filtro.pagina ?? 1, 1);

  let q = supabase
    .from("portaria_auditoria")
    .select("*", { count: "exact" })
    .gte("em", inicioDoDia(de))
    .lt("em", fimExclusivo(ate))
    .order("em", { ascending: false })
    .range((pagina - 1) * porPagina, pagina * porPagina - 1);

  if (filtro.tipo) q = q.eq("tipo", filtro.tipo as AuditoriaRow["tipo"]);
  if (filtro.usuario) q = q.eq("usuario_login", filtro.usuario.toUpperCase());

  const { data, count, error } = await q;
  if (error) {
    console.error("[portaria] auditoria", error);
    return { linhas: [], total: 0 };
  }
  return { linhas: data ?? [], total: count ?? 0 };
}

// ---------------------------------------------------------------------------
// RELATORIOS
// ---------------------------------------------------------------------------
export interface FiltroRelatorioAcesso {
  de: string;
  ate: string;
  usuario?: string;
  somenteSemSaida?: boolean;
  /** "(SEM USUARIO REGISTRADO)" do relatorio personalizado */
  semUsuario?: boolean;
}

export interface LinhaRelatorioAcesso {
  id: number;
  entrada_em: string | null;
  saida_em: string | null;
  nome_snapshot: string;
  documento_snapshot: string;
  celular_snapshot: string | null;
  placa_snapshot: string | null;
  tipo_veiculo_snapshot: string | null;
  empresa_snapshot: string | null;
  prestador: boolean | null;
  agregado: boolean | null;
  usuario_entrada_login: string | null;
  acompanhantes: { nome_snapshot: string; ordem: number }[];
}

export async function obterRelatorioAcessos(
  filtro: FiltroRelatorioAcesso,
): Promise<LinhaRelatorioAcesso[]> {
  const supabase = await supabaseServidor();

  let q = supabase
    .from("portaria_acesso")
    .select(
      "id, entrada_em, saida_em, nome_snapshot, documento_snapshot, celular_snapshot," +
        " placa_snapshot, tipo_veiculo_snapshot, empresa_snapshot, prestador, agregado," +
        " usuario_entrada_login, acompanhantes:portaria_acesso_acompanhante(nome_snapshot, ordem)",
    )
    .gte("entrada_em", inicioDoDia(filtro.de))
    .lt("entrada_em", fimExclusivo(filtro.ate)) // limite superior exclusivo
    .order("entrada_em", { ascending: true })
    .limit(5000);

  if (filtro.somenteSemSaida) q = q.is("saida_em", null);
  if (filtro.semUsuario) q = q.is("usuario_entrada_login", null);
  else if (filtro.usuario) q = q.eq("usuario_entrada_login", filtro.usuario.toUpperCase());

  const { data, error } = await q;
  if (error) {
    console.error("[portaria] relatorio acessos", error);
    return [];
  }
  return (data ?? []) as unknown as LinhaRelatorioAcesso[];
}

export interface FiltroRelatorioMercadoria {
  de: string;
  ate: string;
  somentePendentes?: boolean;
}

export async function obterRelatorioMercadorias(
  filtro: FiltroRelatorioMercadoria,
): Promise<MercadoriaRow[]> {
  const supabase = await supabaseServidor();
  let q = supabase
    .from("portaria_mercadoria")
    .select("*")
    .gte("chegada_em", inicioDoDia(filtro.de))
    .lt("chegada_em", fimExclusivo(filtro.ate))
    .order("chegada_em", { ascending: true })
    .limit(5000);

  if (filtro.somentePendentes) q = q.is("entregue_em", null);

  const { data, error } = await q;
  if (error) {
    console.error("[portaria] relatorio mercadorias", error);
    return [];
  }
  return data ?? [];
}

/**
 * Filtro "por porteiro": usuarios cadastrados + logins que aparecem nos acessos
 * mas nao existem mais no cadastro, marcados (REMOVIDO). Igual ao desktop.
 */
export async function obterPorteirosParaFiltro(): Promise<
  { login: string; rotulo: string }[]
> {
  const supabase = await supabaseServidor();

  const [{ data: perfis }, { data: logins }] = await Promise.all([
    supabase.from("profiles").select("login, full_name, active").not("login", "is", null),
    supabase
      .from("portaria_acesso")
      .select("usuario_entrada_login")
      .not("usuario_entrada_login", "is", null)
      .limit(5000),
  ]);

  const cadastrados = new Map<string, string>();
  for (const p of (perfis ?? []) as Pick<ProfileRow, "login" | "full_name" | "active">[]) {
    if (!p.login) continue;
    cadastrados.set(p.login, `${p.login}${p.full_name ? ` — ${p.full_name}` : ""}${p.active ? "" : " (INATIVO)"}`);
  }

  const usados = new Set(
    ((logins ?? []) as { usuario_entrada_login: string | null }[])
      .map((l) => l.usuario_entrada_login)
      .filter((l): l is string => !!l),
  );

  const lista = [...cadastrados].map(([login, rotulo]) => ({ login, rotulo }));
  for (const login of usados) {
    if (!cadastrados.has(login)) lista.push({ login, rotulo: `${login} (REMOVIDO)` });
  }

  return lista.sort((a, b) => a.login.localeCompare(b.login));
}
