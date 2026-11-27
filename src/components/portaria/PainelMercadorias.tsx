"use client";

import Link from "next/link";
import { Cartao } from "@/components/ui/Cartao";
import { formatarDataHora } from "@/lib/portaria/datas";
import type { MercadoriaRow } from "@/lib/tipos/database";

/**
 * "MERCADORIAS NA PORTARIA": lembrete a vista do porteiro, so com CHEGADA,
 * DESTINATARIO e EMPRESA. O detalhe fica na tela de mercadorias (4.6 / 7).
 */
export function PainelMercadorias({ pendentes }: { pendentes: MercadoriaRow[] }) {
  return (
    <Cartao
      titulo={`Mercadorias na portaria (${pendentes.length})`}
      densidade="compacto"
      acoes={
        <Link
          href="/portaria/mercadorias"
          className="rounded border border-borda-forte px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-texto-2 hover:bg-superficie-2 dark:text-[#ffffff]!"
        >
          Abrir mercadorias
        </Link>
      }
    >
      {pendentes.length === 0 ? (
        <p className="px-1 py-5 text-center text-sm text-texto-suave">
          Nada parado na portaria.
        </p>
      ) : (
        <div className="max-h-56 overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-1.5 text-left font-bold">Chegada</th>
                <th className="px-2 py-1.5 text-left font-bold">Destinatario</th>
                <th className="px-2 py-1.5 text-left font-bold">Empresa</th>
              </tr>
            </thead>
            <tbody>
              {pendentes.map((m) => (
                <tr key={m.id} className="border-t border-borda">
                  <td className="whitespace-nowrap px-2 py-1 tabular">
                    {formatarDataHora(m.chegada_em)}
                  </td>
                  <td className="px-2 py-1 font-medium">{m.destinatario}</td>
                  <td className="px-2 py-1">{m.empresa_snapshot || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Cartao>
  );
}
