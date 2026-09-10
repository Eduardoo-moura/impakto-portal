"use client";

import { Cartao } from "@/components/ui/Cartao";
import { formatarDataHora, permanencia, SEM_DATA } from "@/lib/portaria/datas";
import type { LinhaHistorico } from "@/lib/tipos/database";

/**
 * ULTIMAS VISITAS da placa/documento em tela. Abre achando ou nao achando -
 * o porteiro precisa ver o passado daquele veiculo antes de liberar.
 */
export function GradeHistorico({
  alvo,
  linhas,
  carregando,
}: {
  alvo: string | null;
  linhas: LinhaHistorico[];
  carregando?: boolean;
}) {
  return (
    <Cartao
      titulo={alvo ? `Ultimas visitas — ${alvo}` : "Ultimas visitas"}
      densidade="compacto"
    >
      {!alvo ? (
        <p className="px-1 py-6 text-center text-sm text-texto-suave">
          Busque por placa ou documento para ver o historico.
        </p>
      ) : carregando ? (
        <p className="px-1 py-6 text-center text-sm text-texto-suave">Carregando...</p>
      ) : linhas.length === 0 ? (
        <p className="px-1 py-6 text-center text-sm text-texto-suave">
          Nenhuma visita anterior encontrada.
        </p>
      ) : (
        <div className="max-h-64 overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-1.5 text-left font-bold">Entrada</th>
                <th className="px-2 py-1.5 text-left font-bold">Saida</th>
                <th className="px-2 py-1.5 text-left font-bold">Permanencia</th>
                <th className="px-2 py-1.5 text-left font-bold">Motorista</th>
                <th className="px-2 py-1.5 text-left font-bold">Placa</th>
                <th className="px-2 py-1.5 text-left font-bold">Empresa</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id} className="border-t border-borda">
                  <td className="whitespace-nowrap px-2 py-1 tabular">
                    {l.entrada_em ? formatarDataHora(l.entrada_em) : SEM_DATA}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 tabular">
                    {l.saida_em ? formatarDataHora(l.saida_em) : "—"}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 tabular">
                    {l.entrada_em ? permanencia(l.entrada_em, l.saida_em) : "—"}
                  </td>
                  <td className="px-2 py-1">{l.nome}</td>
                  <td className="px-2 py-1">{l.placa || "—"}</td>
                  <td className="px-2 py-1">{l.empresa || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Cartao>
  );
}
