// Leituras do modulo Recebimento. Somente servidor.
import { supabaseServidor } from "@/lib/supabase/server";
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { hojeNoFuso } from "@/lib/portaria/datas";
import type { SessaoAtual } from "@/lib/auth/sessao";
import type {
  LinhaFornecedorDb,
  RecebimentoAgendamentoRow,
  RecebimentoBloqueioRow,
  RecebimentoConfigRow,
  RecebimentoTipoVeiculoRow,
  StatusRecebimento,
} from "@/lib/tipos/database";
import { MOTIVO_NAO_COMPARECEU } from "./constantes";
import type { FiltrosFornecedores, OpcoesFornecedores } from "./filtrosFornecedores";
import { horaCurta, type Capacidades, type ResumoRegras } from "./regras";

export interface ParametrosRecebimento {
  config: RecebimentoConfigRow;
  tipos: RecebimentoTipoVeiculoRow[];
  /** De hoje em diante - o calendario so precisa do futuro. */
  bloqueios: RecebimentoBloqueioRow[];
}

/** Valores da migration 0021, para a tela nao quebrar se a leitura falhar. */
const CONFIG_PADRAO: RecebimentoConfigRow = {
  id: 1,
  horario_abertura: "08:00:00",
  horario_fechamento: "18:00:00",
  dias_uteis: [1, 2, 3, 4, 5],
  pausa_inicio: "12:00:00",
  pausa_fim: "13:00:00",
  vagas_doca: 12,
  antecedencia_horas: 24,
  tolerancia_atraso_min: 30,
  limite_volumes_reforco: 500,
  ajudantes_reforco: 3,
  atualizado_em: new Date(0).toISOString(),
  atualizado_por_login: null,
};

export async function obterParametros({
  incluirInativos = false,
}: { incluirInativos?: boolean } = {}): Promise<ParametrosRecebimento> {
  const supabase = await supabaseServidor();
  let tiposQ = supabase.from("recebimento_tipo_veiculo").select("*").order("ordem");
  if (!incluirInativos) tiposQ = tiposQ.eq("ativo", true);

  const [{ data: config, error }, { data: tipos }, { data: bloqueios }] = await Promise.all([
    supabase.from("recebimento_config").select("*").eq("id", 1).maybeSingle(),
    tiposQ,
    supabase
      .from("recebimento_bloqueio")
      .select("*")
      .gte("data", hojeNoFuso())
      .order("data"),
  ]);
  if (error) console.error("[recebimento] config", error);

  return {
    config: config ?? CONFIG_PADRAO,
    tipos: tipos ?? [],
    bloqueios: bloqueios ?? [],
  };
}

export function resumoDeParametros(p: ParametrosRecebimento): ResumoRegras {
  return {
    abertura: horaCurta(p.config.horario_abertura),
    fechamento: horaCurta(p.config.horario_fechamento),
    diasUteis: p.config.dias_uteis,
    antecedenciaHoras: p.config.antecedencia_horas,
    limiteVolumes: p.config.limite_volumes_reforco,
    ajudantesReforco: p.config.ajudantes_reforco,
    tipos: p.tipos.map((t) => ({ nome: t.nome, ajudantes: t.ajudantes })),
  };
}

/** Para quem nao tem login: a funcao publica devolve so o necessario. */
export async function obterRegrasPublicas(): Promise<ResumoRegras> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("recebimento_regras_publicas");
  const r = (data ?? null) as {
    abertura: string;
    fechamento: string;
    dias_uteis: number[];
    antecedencia_horas: number;
    limite_volumes_reforco: number;
    ajudantes_reforco: number;
    tipos: Array<{ nome: string; ajudantes: number }>;
  } | null;
  if (error || !r) {
    if (error) console.error("[recebimento] regras publicas", error);
    return resumoDeParametros({ config: CONFIG_PADRAO, tipos: [], bloqueios: [] });
  }
  return {
    abertura: r.abertura,
    fechamento: r.fechamento,
    diasUteis: r.dias_uteis,
    antecedenciaHoras: r.antecedencia_horas,
    limiteVolumes: r.limite_volumes_reforco,
    ajudantesReforco: r.ajudantes_reforco,
    tipos: r.tipos,
  };
}

/**
 * Perfis da especificacao (secao 8) sobre o modelo do portal:
 * nivel 1 do Recebimento ou do Agendamento = administrador; os dois setores
 * conduzem a descarga (o Agendamento e o painel administrativo do prototipo,
 * 0023); o setor Portaria faz o check-in. O banco repete a regra em
 * recebimento_operador()/recebimento_admin().
 */
export function capacidadesDaSessao(sessao: SessaoAtual): Capacidades {
  const rec = sessao.departamentos.find((d) => d.slug === "recebimento");
  const ag = sessao.departamentos.find((d) => d.slug === "agendamento");
  const plataforma = !!sessao.perfil?.is_platform_admin;
  return {
    admin: plataforma || rec?.role === "admin" || ag?.role === "admin",
    recebimento: plataforma || !!rec || !!ag,
    portaria: plataforma || sessao.departamentos.some((d) => d.slug === "portaria"),
    agendamento: plataforma || sessao.departamentos.some((d) => d.slug === "agendamento"),
  };
}

/** Cancela quem passou do horario sem check-in (6.8). Idempotente. */
async function expirar(): Promise<void> {
  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("recebimento_expirar", { p_fuso: FUSO_PORTARIA });
  if (error) console.error("[recebimento] expirar", error);
}

/**
 * Cartoes do Kanban: os de hoje, os dos proximos dias e, de dias anteriores,
 * os que continuam no patio ou na doca. O prototipo escondia esses (6.9); aqui
 * eles ficam, em ambar, como a pendencia de dia anterior da grade da portaria -
 * um caminhao parado no patio desde ontem nao pode sumir da tela. Os futuros
 * entram porque o portal exige antecedencia: sem eles nenhum agendamento do
 * fornecedor apareceria no quadro antes do proprio dia. Os "nao compareceu"
 * de hoje tambem vem: a expiracao os cancela, mas a tela os mantem na coluna
 * Agendado ate o fim do dia, para quem procura o caminhao que nao veio.
 */
export async function obterQuadro(): Promise<RecebimentoAgendamentoRow[]> {
  await expirar();
  const hoje = hojeNoFuso();
  const supabase = await supabaseServidor();
  const { data, error } = await supabase
    .from("recebimento_agendamento")
    .select("*")
    .or(
      [
        `and(data.gte.${hoje},status.neq.CANCELADO)`,
        `and(data.lt.${hoje},status.in.(PATIO,DESCARGA))`,
        `and(data.eq.${hoje},status.eq.CANCELADO,motivo_cancelamento.eq."${MOTIVO_NAO_COMPARECEU}")`,
      ].join(","),
    )
    .order("data")
    .order("hora")
    .limit(500);
  if (error) {
    console.error("[recebimento] quadro", error);
    return [];
  }
  return data ?? [];
}

export type TipoRelatorio = "ENTRADAS" | "MANUAIS" | "TODOS";

/**
 * Relatorios (10). Entradas = so concluidos; manuais = origem MANUAL em
 * qualquer status; todos = o periodo inteiro, para conferir no-show (D-11).
 */
export async function obterRelatorio({
  de,
  ate,
  tipo,
}: {
  de: string;
  ate: string;
  tipo: TipoRelatorio;
}): Promise<RecebimentoAgendamentoRow[]> {
  await expirar();
  const [ini, fim] = de <= ate ? [de, ate] : [ate, de];
  const supabase = await supabaseServidor();

  let q = supabase
    .from("recebimento_agendamento")
    .select("*")
    .gte("data", ini)
    .lte("data", fim)
    .order("data", { ascending: false })
    .order("hora", { ascending: false })
    .limit(1000);

  if (tipo === "ENTRADAS") q = q.eq("status", "CONCLUIDO");
  if (tipo === "MANUAIS") q = q.eq("origem", "MANUAL");

  const { data, error } = await q;
  if (error) {
    console.error("[recebimento] relatorio", error);
    return [];
  }
  return data ?? [];
}

/**
 * Entregas do fornecedor logado. O RLS ja restringe as dele; o filtro por
 * fornecedor_id deixa isso explicito na consulta. `dataEncerrados`
 * ("yyyy-MM-dd") troca os 10 ultimos encerrados por todos os encerrados
 * daquele dia: o filtro da tela precisa achar datas antigas.
 */
export async function obterEntregasDoFornecedor(
  fornecedorId: number,
  dataEncerrados?: string,
): Promise<{
  abertas: RecebimentoAgendamentoRow[];
  recentes: RecebimentoAgendamentoRow[];
}> {
  await expirar();
  const supabase = await supabaseServidor();
  const [{ data: abertas }, { data: recentes }] = await Promise.all([
    supabase
      .from("recebimento_agendamento")
      .select("*")
      .eq("fornecedor_id", fornecedorId)
      .in("status", ["AGENDADO", "PATIO", "DESCARGA"])
      .order("data")
      .order("hora"),
    dataEncerrados
      ? supabase
          .from("recebimento_agendamento")
          .select("*")
          .eq("fornecedor_id", fornecedorId)
          .in("status", ["CONCLUIDO", "CANCELADO"])
          .eq("data", dataEncerrados)
          .order("hora")
          .limit(100)
      : supabase
          .from("recebimento_agendamento")
          .select("*")
          .eq("fornecedor_id", fornecedorId)
          .in("status", ["CONCLUIDO", "CANCELADO"])
          .order("atualizado_em", { ascending: false })
          .limit(10),
  ]);
  return { abertas: abertas ?? [], recentes: recentes ?? [] };
}

export const LIMITE_RELATORIO_FORNECEDOR = 2000;

/**
 * Relatorio do portal do fornecedor: todos os agendamentos dele no periodo
 * (pela data agendada), em ordem cronologica. Vem uma linha a mais que o
 * limite so para a tela saber que cortou.
 */
export async function obterRelatorioDoFornecedor(
  fornecedorId: number,
  { de, ate, status }: { de: string; ate: string; status: StatusRecebimento | null },
): Promise<RecebimentoAgendamentoRow[]> {
  await expirar();
  const supabase = await supabaseServidor();
  let q = supabase
    .from("recebimento_agendamento")
    .select("*")
    .eq("fornecedor_id", fornecedorId)
    .gte("data", de)
    .lte("data", ate)
    .order("data")
    .order("hora")
    .limit(LIMITE_RELATORIO_FORNECEDOR + 1);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) {
    console.error("[recebimento] relatorio do fornecedor", error);
    return [];
  }
  return data ?? [];
}

export const POR_PAGINA_FORNECEDORES = 25;

export async function listarFornecedores(
  f: FiltrosFornecedores,
): Promise<{ linhas: LinhaFornecedorDb[]; total: number }> {
  const supabase = await supabaseServidor();
  // Os filtros da 0027 so vao quando ligados: sem eles a chamada e a mesma
  // de antes e a tela segue funcionando num banco que ainda nao tem a 0027.
  const { data, error } = await supabase.rpc("recebimento_fornecedores", {
    p_busca: f.busca || null,
    p_filtro: f.filtro,
    p_limite: POR_PAGINA_FORNECEDORES,
    p_offset: (Math.max(f.pagina, 1) - 1) * POR_PAGINA_FORNECEDORES,
    ...(f.uf ? { p_uf: f.uf } : {}),
    ...(f.cidade ? { p_cidade: f.cidade } : {}),
    ...(f.ramo ? { p_ramo: f.ramo } : {}),
    ...(f.situacao ? { p_situacao: f.situacao } : {}),
    ...(f.email ? { p_email: f.email } : {}),
    ...(f.uso ? { p_uso: f.uso } : {}),
    ...(f.ordem !== "NOME" ? { p_ordem: f.ordem } : {}),
  });
  if (error) {
    console.error("[recebimento] fornecedores", error);
    return { linhas: [], total: 0 };
  }
  const linhas = (data ?? []) as LinhaFornecedorDb[];
  return { linhas, total: Number(linhas[0]?.total ?? 0) };
}

/** Valores de UF, ramo e situacao para as listas do painel de filtros. */
export async function obterOpcoesFornecedores(): Promise<OpcoesFornecedores> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("recebimento_fornecedores_opcoes");
  if (error || !data) {
    if (error) console.error("[recebimento] opcoes de fornecedores", error);
    return { ufs: [], ramos: [], situacoes: [] };
  }
  const o = data as Partial<OpcoesFornecedores>;
  return { ufs: o.ufs ?? [], ramos: o.ramos ?? [], situacoes: o.situacoes ?? [] };
}

/** Totais das abas da tela de fornecedores. */
export async function contarFornecedores(): Promise<{ todos: number; pendentes: number }> {
  const supabase = await supabaseServidor();
  const [{ count: todos }, { count: comAcesso }] = await Promise.all([
    supabase.from("recebimento_fornecedor").select("id", { count: "exact", head: true }),
    supabase
      .from("recebimento_fornecedor_acesso")
      .select("user_id", { count: "exact", head: true }),
  ]);
  return { todos: todos ?? 0, pendentes: Math.max((todos ?? 0) - (comAcesso ?? 0), 0) };
}
