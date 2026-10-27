"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LinhaRelatorioVisita, TipoRelatorioVisitas } from "@/lib/agendamento/dados";
import { formatarData, formatarHora } from "@/lib/portaria/datas";
import { formatarDocumento } from "@/lib/portaria/mascaras";
import { dataCurta, montarCsv } from "@/lib/recebimento/regras";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { ImpressaoPaisagem } from "@/components/ui/ImpressaoPaisagem";

const ROTULO_TIPO: Record<TipoRelatorioVisitas, string> = {
  TODAS: "Todas as visitas do período",
  ENTRADAS: "Visitas com entrada na portaria",
  NAO_COMPARECEU: "Visitantes que não compareceram",
  CANCELADAS: "Visitas canceladas ou excluídas",
};

const ARQUIVO: Record<TipoRelatorioVisitas, string> = {
  TODAS: "relatorio-visitas",
  ENTRADAS: "relatorio-visitas-entradas",
  NAO_COMPARECEU: "relatorio-visitas-nao-compareceu",
  CANCELADAS: "relatorio-visitas-canceladas",
};

const CABECALHO = [
  "Data",
  "Previsto",
  "Visitante",
  "Documento",
  "Empresa",
  "Responsável",
  "Setor",
  "Situação",
  "Entrada",
  "Saída",
  "Recebido por",
  "Placa",
  "Agendado por",
];

/** No relatorio, AGENDADO com o horario passado ja e no-show: ninguem marca a mao. */
function situacao(l: LinhaRelatorioVisita, agora: number): string {
  if (l.situacao === "CANCELADO") {
    return l.motivo_cancelamento ? `Cancelada (${l.motivo_cancelamento})` : "Cancelada";
  }
  if (l.situacao === "NAO_COMPARECEU") return "Não compareceu";
  if (l.saida_em) return "Visita encerrada";
  if (l.chegada_em) return "Dentro da empresa";
  return new Date(l.previsto_em).getTime() < agora ? "Não compareceu" : "Aguardando chegada";
}

function colunas(l: LinhaRelatorioVisita, agora: number): Array<string> {
  return [
    formatarData(l.previsto_em),
    formatarHora(l.previsto_em),
    l.visitante_nome,
    l.visitante_documento ? formatarDocumento(l.visitante_documento) : "—",
    l.empresa || "—",
    l.anfitriao_nome || "—",
    l.setor || "—",
    situacao(l, agora),
    formatarHora(l.chegada_em),
    formatarHora(l.saida_em),
    l.recebido_por_login || "—",
    l.placa || "—",
    l.criado_por_login || "—",
  ];
}

/** Relatorio de visitas do Agendamento: filtro por data prevista, CSV e impressao. */
export function TelaRelatorioVisitas({
  linhas,
  de,
  ate,
  tipo,
}: {
  linhas: LinhaRelatorioVisita[];
  de: string;
  ate: string;
  tipo: TipoRelatorioVisitas;
}) {
  const router = useRouter();
  const [filtro, setFiltro] = useState({ de, ate, tipo });
  const [agora] = useState(() => Date.now());

  const periodo = de === ate ? dataCurta(de) : `${dataCurta(de)} a ${dataCurta(ate)}`;
  const vazio = linhas.length === 0;

  const baixarCsv = () => {
    const csv = montarCsv(CABECALHO, linhas.map((l) => colunas(l, agora)));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ARQUIVO[tipo]}_${de}_a_${ate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4 print:p-0">
      <ImpressaoPaisagem />
      <Cartao titulo="Relatório de visitas" className="sem-impressao">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const q = new URLSearchParams(filtro);
            router.push(`/agendamento/relatorios?${q.toString()}`);
          }}
        >
          <div className="w-72">
            <Seletor
              rotulo="Relatório"
              value={filtro.tipo}
              onChange={(e) => setFiltro((f) => ({ ...f, tipo: e.target.value as TipoRelatorioVisitas }))}
              opcoes={(Object.keys(ROTULO_TIPO) as TipoRelatorioVisitas[]).map((t) => ({
                valor: t,
                rotulo: ROTULO_TIPO[t],
              }))}
            />
          </div>
          <div className="w-44">
            <Campo
              rotulo="De"
              type="date"
              value={filtro.de}
              onChange={(e) => setFiltro((f) => ({ ...f, de: e.target.value }))}
            />
          </div>
          <div className="w-44">
            <Campo
              rotulo="Até"
              type="date"
              value={filtro.ate}
              onChange={(e) => setFiltro((f) => ({ ...f, ate: e.target.value }))}
            />
          </div>
          <Botao type="submit">Gerar</Botao>
          <div className="ml-auto flex gap-2">
            <Botao type="button" variante="secundario" disabled={vazio} onClick={baixarCsv}>
              Exportar CSV
            </Botao>
            <Botao type="button" variante="secundario" disabled={vazio} onClick={() => window.print()}>
              Imprimir
            </Botao>
          </div>
        </form>
      </Cartao>

      <div>
        <h1 className="text-lg font-bold text-texto">{ROTULO_TIPO[tipo]}</h1>
        <p className="text-sm text-texto-2">
          {linhas.length} {linhas.length === 1 ? "visita encontrada" : "visitas encontradas"} — período
          (data prevista): {periodo}
        </p>
      </div>

      {vazio ? (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-8 text-center text-sm text-texto-suave">
          Nenhuma visita neste período.
        </p>
      ) : (
        <div className="overflow-auto rounded-lg border border-borda bg-superficie">
          <table className="w-full border-collapse text-sm print:text-[10px]">
            <thead className="bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                {CABECALHO.map((c) => (
                  <th key={c} className="whitespace-nowrap px-2 py-2 text-left font-bold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id} className="border-t border-borda align-top">
                  {colunas(l, agora).map((v, i) => (
                    <td key={i} className={`px-2 py-1.5 print:px-1 print:py-0.5 ${i <= 1 || i === 3 || i === 8 || i === 9 ? "tabular whitespace-nowrap" : ""}`}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
