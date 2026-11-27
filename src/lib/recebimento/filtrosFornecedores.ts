/**
 * Filtros da pesquisa de fornecedores, lidos e escritos na URL. Mesmo modulo
 * no servidor (pagina) e na tela, para os dois lerem a URL do mesmo jeito.
 * A filtragem em si e no banco (recebimento_fornecedores, 0027).
 */

export type FiltroAcesso = "TODOS" | "PENDENTES" | "COM_ACESSO" | "DESATIVADOS";
export type FiltroEmail = "" | "COM" | "SEM";
export type FiltroUso = "" | "NUNCA" | "7D" | "30D" | "PARADO30";
export type OrdemFornecedores = "NOME" | "CODIGO" | "CIDADE" | "ULTIMO_ACESSO" | "ENVIO";

export interface FiltrosFornecedores {
  busca: string;
  filtro: FiltroAcesso;
  uf: string;
  cidade: string;
  ramo: string;
  situacao: string;
  email: FiltroEmail;
  uso: FiltroUso;
  ordem: OrdemFornecedores;
  pagina: number;
}

export interface OpcoesFornecedores {
  ufs: string[];
  ramos: string[];
  situacoes: string[];
}

export const ROTULO_EMAIL: Record<Exclude<FiltroEmail, "">, string> = {
  COM: "Com e-mail de contato",
  SEM: "Sem e-mail de contato",
};

export const ROTULO_USO: Record<Exclude<FiltroUso, "">, string> = {
  NUNCA: "Nunca entrou no portal",
  "7D": "Entrou nos últimos 7 dias",
  "30D": "Entrou nos últimos 30 dias",
  PARADO30: "Sem entrar há mais de 30 dias",
};

export const ROTULO_ORDEM: Record<OrdemFornecedores, string> = {
  NOME: "Razão social",
  CODIGO: "Código do ERP",
  CIDADE: "Cidade",
  ULTIMO_ACESSO: "Último acesso (mais recente)",
  ENVIO: "Acesso enviado (mais recente)",
};

const ACESSOS: FiltroAcesso[] = ["TODOS", "PENDENTES", "COM_ACESSO", "DESATIVADOS"];

const de = <T extends string>(valor: string | undefined, validos: readonly T[], padrao: T): T =>
  validos.includes(valor as T) ? (valor as T) : padrao;

export function lerFiltrosFornecedores(sp: Record<string, string | undefined>): FiltrosFornecedores {
  return {
    busca: (sp.q ?? "").trim(),
    filtro: de(sp.filtro, ACESSOS, "TODOS"),
    uf: (sp.uf ?? "").trim().toUpperCase(),
    cidade: (sp.cidade ?? "").trim(),
    ramo: (sp.ramo ?? "").trim(),
    situacao: (sp.situacao ?? "").trim(),
    email: de(sp.email, ["", "COM", "SEM"] as const, ""),
    uso: de(sp.uso, ["", "NUNCA", "7D", "30D", "PARADO30"] as const, ""),
    ordem: de(sp.ordem, Object.keys(ROTULO_ORDEM) as OrdemFornecedores[], "NOME"),
    pagina: Math.max(Number(sp.p) || 1, 1),
  };
}

/** URL da rota com so o que difere do padrao, para o link ficar curto. */
export function urlFiltrosFornecedores(rota: string, f: FiltrosFornecedores): string {
  const q = new URLSearchParams();
  if (f.busca) q.set("q", f.busca);
  if (f.filtro !== "TODOS") q.set("filtro", f.filtro);
  if (f.uf) q.set("uf", f.uf);
  if (f.cidade) q.set("cidade", f.cidade);
  if (f.ramo) q.set("ramo", f.ramo);
  if (f.situacao) q.set("situacao", f.situacao);
  if (f.email) q.set("email", f.email);
  if (f.uso) q.set("uso", f.uso);
  if (f.ordem !== "NOME") q.set("ordem", f.ordem);
  if (f.pagina > 1) q.set("p", String(f.pagina));
  const qs = q.toString();
  return `${rota}${qs ? `?${qs}` : ""}`;
}

/** Quantos filtros do painel "Filtros" estao ligados (busca e abas ficam fora). */
export function contarFiltrosAvancados(f: FiltrosFornecedores): number {
  return [f.uf, f.cidade, f.ramo, f.situacao, f.email, f.uso, f.ordem !== "NOME" ? "x" : ""].filter(Boolean)
    .length;
}

export const FILTROS_AVANCADOS_VAZIOS = {
  uf: "",
  cidade: "",
  ramo: "",
  situacao: "",
  email: "" as FiltroEmail,
  uso: "" as FiltroUso,
  ordem: "NOME" as OrdemFornecedores,
};
