"use client";

import { useEffect, useState } from "react";
import { montarCsv } from "@/lib/recebimento/regras";
import { Botao } from "./Botao";

/** Coluna de relatorio personalizado: o valor sai igual na tela, no CSV e na impressao. */
export type ColunaRelatorio<L> = {
  id: string;
  rotulo: string;
  grupo: string;
  /** Marcada quando a pessoa ainda nao escolheu nada. */
  padrao: boolean;
  valor: (l: L) => string | number;
};

/**
 * Colunas marcadas, guardadas neste navegador: e conforto de quem usa, nao
 * configuracao do sistema. Devolve as colunas na ordem do catalogo, nao na
 * ordem em que foram marcadas.
 */
export type EscolhaColunas<L> = {
  ids: string[];
  colunas: ColunaRelatorio<L>[];
  alternar: (id: string) => void;
  todas: () => void;
  restaurar: () => void;
};

export function useColunasEscolhidas<L>(catalogo: ColunaRelatorio<L>[], chave: string): EscolhaColunas<L> {
  const padrao = catalogo.filter((c) => c.padrao).map((c) => c.id);
  const [ids, setIds] = useState<string[]>(padrao);

  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem(chave) ?? "null");
      if (Array.isArray(salvo)) {
        const validas = salvo.filter((id) => catalogo.some((c) => c.id === id));
        if (validas.length > 0) setIds(validas);
      }
    } catch {
      // sem armazenamento, fica o padrao
    }
    // o catalogo e constante de modulo; so a chave importa
  }, [chave]);

  const trocar = (novos: string[]) => {
    setIds(novos);
    try {
      localStorage.setItem(chave, JSON.stringify(novos));
    } catch {
      // idem
    }
  };

  return {
    ids,
    colunas: catalogo.filter((c) => ids.includes(c.id)),
    alternar: (id: string) => trocar(ids.includes(id) ? ids.filter((c) => c !== id) : [...ids, id]),
    todas: () => trocar(catalogo.map((c) => c.id)),
    restaurar: () => trocar(padrao),
  };
}

/** Caixas de marcar por grupo, com "Marcar todas" e "Padrão". */
export function SeletorColunas<L>({
  catalogo,
  escolha,
}: {
  catalogo: ColunaRelatorio<L>[];
  escolha: EscolhaColunas<L>;
}) {
  const grupos = [...new Set(catalogo.map((c) => c.grupo))];
  return (
    <div className="mt-4 border-t border-borda pt-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
          Colunas do relatório ({escolha.colunas.length} de {catalogo.length})
        </p>
        <div className="flex gap-2">
          <Botao type="button" tamanho="pequeno" variante="fantasma" onClick={escolha.todas}>
            Marcar todas
          </Botao>
          <Botao type="button" tamanho="pequeno" variante="fantasma" onClick={escolha.restaurar}>
            Padrão
          </Botao>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
        {grupos.map((g) => (
          <fieldset key={g} className="rounded-md border border-borda p-2">
            <legend className="px-1 text-xs font-bold text-texto-2">{g}</legend>
            <div className="flex flex-col gap-1">
              {catalogo
                .filter((c) => c.grupo === g)
                .map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm text-texto">
                    <input
                      type="checkbox"
                      checked={escolha.ids.includes(c.id)}
                      onChange={() => escolha.alternar(c.id)}
                      className="h-4 w-4"
                    />
                    {c.rotulo}
                  </label>
                ))}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  );
}

/** Tabela do relatorio com as colunas escolhidas. */
export function TabelaRelatorio<L extends { id: number }>({
  colunas,
  linhas,
  compactas = [],
}: {
  colunas: ColunaRelatorio<L>[];
  linhas: L[];
  /** Ids de colunas curtas (datas, horas, documentos): nao quebram linha. */
  compactas?: string[];
}) {
  return (
    <div className="overflow-auto rounded-lg border border-borda bg-superficie">
      <table className="w-full border-collapse text-sm print:text-[10px]">
        <thead className="bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
          <tr>
            {colunas.map((c) => (
              <th key={c.id} className="whitespace-nowrap px-2 py-2 text-left font-bold">
                {c.rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.id} className="border-t border-borda align-top">
              {colunas.map((c) => (
                <td
                  key={c.id}
                  className={`px-2 py-1.5 print:px-1 print:py-0.5 ${
                    compactas.includes(c.id) ? "tabular whitespace-nowrap" : ""
                  }`}
                >
                  {c.valor(l)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Baixa o CSV (`;`, BOM) com as colunas escolhidas. */
export function baixarCsvRelatorio<L>(
  colunas: ColunaRelatorio<L>[],
  linhas: L[],
  arquivo: string,
) {
  const csv = montarCsv(
    colunas.map((c) => c.rotulo),
    linhas.map((l) => colunas.map((c) => c.valor(l))),
  );
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = arquivo;
  a.click();
  URL.revokeObjectURL(url);
}
