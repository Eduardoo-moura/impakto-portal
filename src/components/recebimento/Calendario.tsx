"use client";

import { diasDoMes } from "@/lib/recebimento/regras";

const NOMES_MES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/**
 * Calendario mensal (etapa 3). As datas sao strings "yyyy-MM-dd" do fuso da
 * portaria - nada de Date local do navegador decidindo que dia e hoje.
 */
export function Calendario({
  ano,
  mes,
  selecionada,
  hoje,
  mesMinimo,
  habilitado,
  onEscolher,
  onMudarMes,
}: {
  ano: number;
  mes: number;
  selecionada: string | null;
  hoje: string;
  /** "yyyy-MM": o botao de mes anterior trava aqui (6.4). */
  mesMinimo: string;
  habilitado: (data: string) => boolean;
  onEscolher: (data: string) => void;
  onMudarMes: (ano: number, mes: number) => void;
}) {
  const atual = `${ano}-${String(mes).padStart(2, "0")}`;
  const anterior = mes === 1 ? [ano - 1, 12] : [ano, mes - 1];
  const proximo = mes === 12 ? [ano + 1, 1] : [ano, mes + 1];

  return (
    <div className="rounded-lg border border-borda bg-superficie p-3">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          disabled={atual <= mesMinimo}
          onClick={() => onMudarMes(anterior[0], anterior[1])}
          className="rounded-md px-2 py-1 text-lg text-texto-2 hover:bg-superficie-3 disabled:opacity-30"
          aria-label="Mês anterior"
        >
          ‹
        </button>
        <span className="text-sm font-bold text-texto">
          {NOMES_MES[mes - 1]} de {ano}
        </span>
        <button
          type="button"
          onClick={() => onMudarMes(proximo[0], proximo[1])}
          className="rounded-md px-2 py-1 text-lg text-texto-2 hover:bg-superficie-3"
          aria-label="Próximo mês"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {SEMANA.map((d) => (
          <span key={d} className="py-1 text-[11px] font-bold uppercase text-texto-suave">
            {d}
          </span>
        ))}
        {diasDoMes(ano, mes).map((data, i) => {
          if (!data) return <span key={`v${i}`} />;
          const ok = habilitado(data);
          const escolhido = data === selecionada;
          return (
            <button
              key={data}
              type="button"
              disabled={!ok}
              onClick={() => onEscolher(data)}
              aria-pressed={escolhido}
              className={`rounded-md py-2 text-sm tabular transition-colors ${
                escolhido
                  ? "bg-marca-600 font-bold text-white"
                  : ok
                    ? "bg-superficie-2 font-semibold text-texto hover:bg-marca-tenue"
                    : "text-texto-fraco"
              } ${data === hoje && !escolhido ? "ring-1 ring-marca-500" : ""}`}
            >
              {Number(data.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
