import { FUSO_PORTARIA } from "./constantes";

/**
 * Datas sempre no fuso da portaria.
 *
 * PROJETO-WEB 4.5: o desktop ja pagou essa armadilha. Com DATE('now') puro o
 * SQLite devolvia a data UTC, a data virava as 21 h e a grade ficava vazia pelo
 * resto do turno da madrugada. Aqui nada usa o fuso do navegador nem o do
 * servidor da Vercel (que roda em UTC).
 */

const partes = (data: Date, fuso: string) => {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p: Record<string, number> = {};
  for (const { type, value } of fmt.formatToParts(data)) {
    if (type !== "literal") p[type] = Number(value);
  }
  if (p.hour === 24) p.hour = 0;
  return p;
};

function deslocamentoMs(data: Date, fuso: string): number {
  const p = partes(data, fuso);
  const comoUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return comoUtc - data.getTime();
}

/** Converte um horario "de parede" do fuso da portaria para o instante real. */
export function doFusoParaInstante(
  ano: number,
  mes: number,
  dia: number,
  hora = 0,
  minuto = 0,
  segundo = 0,
  fuso: string = FUSO_PORTARIA,
): Date {
  const palpite = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo);
  let desloc = deslocamentoMs(new Date(palpite), fuso);
  desloc = deslocamentoMs(new Date(palpite - desloc), fuso);
  return new Date(palpite - desloc);
}

/** "yyyy-MM-dd" de hoje no fuso da portaria. */
export function hojeNoFuso(fuso: string = FUSO_PORTARIA): string {
  const p = partes(new Date(), fuso);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Primeiro dia do mes corrente - padrao do relatorio personalizado. */
export function primeiroDiaDoMes(fuso: string = FUSO_PORTARIA): string {
  const p = partes(new Date(), fuso);
  return `${p.year}-${String(p.month).padStart(2, "0")}-01`;
}

export function somarDias(dataIso: string, dias: number): string {
  const [a, m, d] = dataIso.split("-").map(Number);
  const base = new Date(Date.UTC(a, m - 1, d));
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

/** Inicio do dia (00:00:00) no fuso da portaria, em ISO com offset. */
export function inicioDoDia(dataIso: string, fuso: string = FUSO_PORTARIA): string {
  const [a, m, d] = dataIso.split("-").map(Number);
  return doFusoParaInstante(a, m, d, 0, 0, 0, fuso).toISOString();
}

/**
 * Limite superior EXCLUSIVO: 00:00 do dia seguinte.
 * Igual ao `fim.AddDays(1)` do Frm_relatorio_personalizado.
 */
export function fimExclusivo(dataIso: string, fuso: string = FUSO_PORTARIA): string {
  return inicioDoDia(somarDias(dataIso, 1), fuso);
}

const fmtDataHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_PORTARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const fmtDataHoraSeg = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_PORTARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const fmtData = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_PORTARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const fmtHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO_PORTARIA,
  hour: "2-digit",
  minute: "2-digit",
});

/** Registros legados sem data existem de verdade (11.257 linhas). */
export const SEM_DATA = "DATA DESCONHECIDA";

export function formatarDataHora(iso: string | null | undefined, vazio = "—"): string {
  if (!iso) return vazio;
  return fmtDataHora.format(new Date(iso)).replace(",", "");
}

export function formatarDataHoraSegundos(iso: string | null | undefined, vazio = "—"): string {
  if (!iso) return vazio;
  return fmtDataHoraSeg.format(new Date(iso)).replace(",", "");
}

export function formatarData(iso: string | null | undefined, vazio = "—"): string {
  if (!iso) return vazio;
  return fmtData.format(new Date(iso));
}

export function formatarHora(iso: string | null | undefined, vazio = "—"): string {
  if (!iso) return vazio;
  return fmtHora.format(new Date(iso));
}

/** Tempo de permanencia - impossivel de calcular no modelo antigo. */
export function permanencia(
  entrada: string | null | undefined,
  saida: string | null | undefined,
): string {
  if (!entrada) return "—";
  const fim = saida ? new Date(saida).getTime() : Date.now();
  const ms = fim - new Date(entrada).getTime();
  if (ms < 0) return "—";
  const min = Math.floor(ms / 60000);
  const h = Math.floor(min / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}d ${h % 24}h`;
  if (h > 0) return `${h}h ${String(min % 60).padStart(2, "0")}min`;
  return `${min}min`;
}
