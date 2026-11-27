/**
 * Regras do recebimento que a TELA precisa para se antecipar ao banco: quais
 * botoes mostrar, que dia o calendario libera, quantos ajudantes exibir.
 * Quem decide de verdade sao as funcoes recebimento_* no banco - aqui so se
 * evita oferecer o que vai ser recusado.
 */
import { FUSO_PORTARIA } from "@/lib/portaria/constantes";
import { somarDias } from "@/lib/portaria/datas";
import { MOTIVO_NAO_COMPARECEU, ORDEM_STATUS } from "./constantes";
import type {
  RecebimentoAgendamentoRow,
  RecebimentoConfigRow,
  RecebimentoTipoVeiculoRow,
  StatusRecebimento,
} from "@/lib/tipos/database";

export type StatusAtivo = Exclude<StatusRecebimento, "CANCELADO">;

const fmtParede = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO_PORTARIA,
  hour12: false,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Data ("yyyy-MM-dd") e minutos desde 00:00 de um instante, no fuso da
 * portaria - para "agora + antecedencia" e "aberto agora". Nunca o fuso do
 * navegador nem o do servidor.
 */
export function dataEMinutosNoFuso(instante: Date): { data: string; minutos: number } {
  const p: Record<string, string> = {};
  for (const { type, value } of fmtParede.formatToParts(instante)) p[type] = value;
  const hora = Number(p.hour) % 24;
  return { data: `${p.year}-${p.month}-${p.day}`, minutos: hora * 60 + Number(p.minute) };
}

/**
 * O que o usuario pode fazer no quadro. Calculado no servidor a partir dos
 * setores e repetido no banco por `recebimento_mover`.
 */
export interface Capacidades {
  /** Nivel 1 do Recebimento (ou administrador da plataforma). */
  admin: boolean;
  /** Setor Recebimento: conduz a descarga. */
  recebimento: boolean;
  /** Setor Portaria: faz o check-in. */
  portaria: boolean;
  /** Setor Agendamento: marca entrega para um fornecedor, nao mexe na doca. */
  agendamento: boolean;
}

/** Espelho de `recebimento_mover` (D-08). */
export function podeMover(cap: Capacidades, de: StatusRecebimento, para: StatusAtivo): boolean {
  if (de === para || de === "CANCELADO") return false;
  if (cap.admin) return true;
  if (
    cap.portaria &&
    ((de === "AGENDADO" && para === "PATIO") || (de === "PATIO" && para === "AGENDADO"))
  ) {
    return true;
  }
  const fluxo: StatusRecebimento[] = ["PATIO", "DESCARGA", "CONCLUIDO"];
  return cap.recebimento && fluxo.includes(de) && fluxo.includes(para);
}

/** Proximo passo natural do cartao (o botao principal). */
export function proximoStatus(status: StatusRecebimento): StatusAtivo | null {
  if (status === "AGENDADO") return "PATIO";
  if (status === "PATIO") return "DESCARGA";
  if (status === "DESCARGA") return "CONCLUIDO";
  return null;
}

export function anteriorStatus(status: StatusRecebimento): StatusAtivo | null {
  if (status === "CONCLUIDO") return "DESCARGA";
  if (status === "DESCARGA") return "PATIO";
  if (status === "PATIO") return "AGENDADO";
  return null;
}

export function statusMaisAvancado(a: StatusRecebimento, b: StatusRecebimento): boolean {
  return ORDEM_STATUS[a] > ORDEM_STATUS[b];
}

/** "08:00:00" -> "08:00" */
export function horaCurta(hora: string | null | undefined): string {
  return (hora ?? "").slice(0, 5);
}

/** 6.2: "08:00" -> "08h"; "08:30" -> "08:30". */
export function horaExpediente(hora: string): string {
  const h = horaCurta(hora);
  return h.endsWith(":00") ? `${h.slice(0, 2)}h` : h;
}

function minutos(hora: string): number {
  const [h, m] = horaCurta(hora).split(":").map(Number);
  return h * 60 + (m || 0);
}

/** isodow de uma data "yyyy-MM-dd": 1 = segunda ... 7 = domingo. */
export function diaDaSemanaIso(dataIso: string): number {
  const [a, m, d] = dataIso.split("-").map(Number);
  const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** O que as paginas publicas e o portal mostram das regras (12.1 e 12.3). */
export interface ResumoRegras {
  /** "HH:MM" */
  abertura: string;
  fechamento: string;
  diasUteis: number[];
  antecedenciaHoras: number;
  limiteVolumes: number;
  ajudantesReforco: number;
  tipos: Array<{ nome: string; ajudantes: number }>;
}

/** 6.2: aberto em dia util, de abertura (inclusive) a fechamento (exclusive). */
export function abertoAgora(h: ResumoRegras, agora: Date = new Date()): boolean {
  const { data, minutos: m } = dataEMinutosNoFuso(agora);
  return (
    h.diasUteis.includes(diaDaSemanaIso(data)) &&
    m >= minutos(h.abertura) &&
    m < minutos(h.fechamento)
  );
}

const NOMES_DIA = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

/** [1,2,3,4,5] -> "segunda a sexta" */
export function descreverDias(dias: number[]): string {
  const ord = [...dias].sort((a, b) => a - b);
  if (ord.length === 0) return "nenhum dia";
  const seguidos = ord.every((d, i) => i === 0 || d === ord[i - 1] + 1);
  if (seguidos && ord.length > 2) return `${NOMES_DIA[ord[0] - 1]} a ${NOMES_DIA[ord.at(-1)! - 1]}`;
  return ord.map((d) => NOMES_DIA[d - 1]).join(", ");
}

/** 6.5: volume acima do limite exige o reforco - nunca menos que a base. */
export function ajudantesPara(
  tipo: Pick<RecebimentoTipoVeiculoRow, "ajudantes"> | null | undefined,
  volumes: number,
  config: Pick<RecebimentoConfigRow, "limite_volumes_reforco" | "ajudantes_reforco">,
): { quantidade: number; reforco: boolean } {
  if (!tipo) return { quantidade: 0, reforco: false };
  const reforco = volumes > config.limite_volumes_reforco;
  return {
    quantidade: reforco ? Math.max(tipo.ajudantes, config.ajudantes_reforco) : tipo.ajudantes,
    reforco,
  };
}

/**
 * Restricao do veiculo no portal (migration 0030): "somente às 09:00 · até 3
 * por dia". Nulo quando o veiculo usa a grade inteira, sem limite.
 */
export function restricaoPortal(
  tipo: Pick<RecebimentoTipoVeiculoRow, "hora_portal" | "limite_diario_portal"> | null | undefined,
): string | null {
  if (!tipo) return null;
  const partes: string[] = [];
  if (tipo.hora_portal) partes.push(`somente às ${horaCurta(tipo.hora_portal)}`);
  if (tipo.limite_diario_portal) partes.push(`até ${tipo.limite_diario_portal} por dia`);
  return partes.length ? partes.join(" · ") : null;
}

/** 6.4: primeiro dia que o calendario do portal libera (agora + antecedencia). */
export function primeiraDataDoPortal(antecedenciaHoras: number, agora: Date = new Date()): string {
  return dataEMinutosNoFuso(new Date(agora.getTime() + antecedenciaHoras * 3_600_000)).data;
}

/** Dia selecionavel no calendario: dia util, sem bloqueio, a partir do minimo. */
export function diaAgendavel(
  dataIso: string,
  minimo: string,
  diasUteis: number[],
  bloqueios: ReadonlySet<string>,
): boolean {
  return dataIso >= minimo && diasUteis.includes(diaDaSemanaIso(dataIso)) && !bloqueios.has(dataIso);
}

/** "2026-10-26" -> "segunda-feira, 26 de outubro de 2026" */
export function dataPorExtenso(dataIso: string): string {
  const [a, m, d] = dataIso.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(a, m - 1, d)));
}

/** "2026-10-26" -> "26/10/2026" */
export function dataCurta(dataIso: string | null | undefined): string {
  if (!dataIso) return "—";
  const [a, m, d] = dataIso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

/** Celulas de um mes para o calendario: null nos dias de fora. Comeca na segunda. */
export function diasDoMes(ano: number, mes: number): Array<string | null> {
  const primeiro = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const vazios = diaDaSemanaIso(primeiro) - 1;
  const total = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const celulas: Array<string | null> = Array(vazios).fill(null);
  for (let i = 0; i < total; i++) celulas.push(somarDias(primeiro, i));
  while (celulas.length % 7 !== 0) celulas.push(null);
  return celulas;
}

/** Cartao de outro dia que ainda esta na operacao (patio ou descarga). */
export function pendenciaDeDiaAnterior(
  a: Pick<RecebimentoAgendamentoRow, "data" | "status">,
  hoje: string,
): boolean {
  return a.data < hoje && (a.status === "PATIO" || a.status === "DESCARGA");
}

/** Cancelado pela expiracao (recebimento_expirar): passou do horario sem check-in. */
export function naoCompareceu(
  a: Pick<RecebimentoAgendamentoRow, "status" | "motivo_cancelamento">,
): boolean {
  return a.status === "CANCELADO" && a.motivo_cancelamento === MOTIVO_NAO_COMPARECEU;
}

// ---------------------------------------------------------------------------
// CSV (10.3): `;`, CRLF e BOM - abre certo no Excel pt-BR
// ---------------------------------------------------------------------------
export function montarCsv(cabecalho: string[], linhas: Array<Array<string | number | null>>): string {
  const celula = (v: string | number | null) => {
    const t = v === null || v === undefined ? "" : String(v);
    return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const corpo = [cabecalho, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n");
  return `﻿${corpo}\r\n`;
}
