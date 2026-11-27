/**
 * Feriados nacionais calculados no proprio codigo: os fixos por lei e os
 * moveis a partir da Pascoa. Sem tabela nem API externa porque a lista
 * nacional quase nao muda; feriado estadual e municipal fica de fora.
 * Carnaval e Corpus Christi sao ponto facultativo (nao sao feriado por lei),
 * mas entram marcados como tal porque costumam esvaziar a empresa.
 */

export type Feriado = { data: string; nome: string; facultativo: boolean };

const FIXOS: Array<[string, string]> = [
  ["01-01", "Confraternização Universal"],
  ["04-21", "Tiradentes"],
  ["05-01", "Dia do Trabalho"],
  ["09-07", "Independência do Brasil"],
  ["10-12", "Nossa Senhora Aparecida"],
  ["11-02", "Finados"],
  ["11-15", "Proclamação da República"],
  ["12-25", "Natal"],
];

/** Domingo de Pascoa (algoritmo de Meeus/Jones/Butcher, calendario gregoriano). */
function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function deslocar(base: Date, dias: number): string {
  return new Date(base.getTime() + dias * 86_400_000).toISOString().slice(0, 10);
}

const cache = new Map<number, Map<string, Feriado>>();

/** Feriados do ano, por data "yyyy-MM-dd". */
export function feriadosDoAno(ano: number): Map<string, Feriado> {
  const pronto = cache.get(ano);
  if (pronto) return pronto;
  const p = pascoa(ano);
  const lista: Feriado[] = [
    ...FIXOS.map(([md, nome]) => ({ data: `${ano}-${md}`, nome, facultativo: false })),
    // Lei 14.759/2023: nacional a partir de 2024
    ...(ano >= 2024 ? [{ data: `${ano}-11-20`, nome: "Consciência Negra", facultativo: false }] : []),
    { data: deslocar(p, -48), nome: "Carnaval", facultativo: true },
    { data: deslocar(p, -47), nome: "Carnaval", facultativo: true },
    { data: deslocar(p, -2), nome: "Sexta-feira Santa", facultativo: false },
    { data: deslocar(p, 60), nome: "Corpus Christi", facultativo: true },
  ];
  const mapa = new Map(lista.map((f) => [f.data, f]));
  cache.set(ano, mapa);
  return mapa;
}

/** Feriado nacional (ou ponto facultativo) na data "yyyy-MM-dd", se houver. */
export function feriadoEm(dataIso: string): Feriado | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIso)) return null;
  return feriadosDoAno(Number(dataIso.slice(0, 4))).get(dataIso) ?? null;
}
