"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ROTULO_STATUS } from "@/lib/recebimento/constantes";
import { dataCurta, horaCurta, montarCsv } from "@/lib/recebimento/regras";
import type { TipoRelatorio } from "@/lib/recebimento/dados";
import type { RecebimentoAgendamentoRow } from "@/lib/tipos/database";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { ImpressaoPaisagem } from "@/components/ui/ImpressaoPaisagem";

const ROTULO_TIPO: Record<TipoRelatorio, string> = {
  ENTRADAS: "Entradas (recebimentos concluídos)",
  MANUAIS: "Agendamentos manuais (qualquer status)",
  TODOS: "Todos os agendamentos do período",
};

const ARQUIVO: Record<TipoRelatorio, string> = {
  ENTRADAS: "relatorio-entradas",
  MANUAIS: "relatorio-agendamentos-manuais",
  TODOS: "relatorio-recebimentos",
};

const CABECALHO = [
  "Data",
  "Protocolo",
  "Empresa",
  "Transportadora",
  "Motorista",
  "Telefone",
  "Veículo",
  "Placa",
  "Volumes",
  "Ajudantes",
  "Horário",
  "Status",
  "Pedido",
  "Nota fiscal",
];

/** 10.2. Fornecedor e transportadora ja vem separados (D-01). */
function colunas(l: RecebimentoAgendamentoRow): Array<string | number> {
  return [
    dataCurta(l.data),
    l.protocolo,
    l.fornecedor_nome,
    l.carro_proprio ? "Carro próprio" : l.transportadora_nome || "—",
    l.motorista_nome || "—",
    l.motorista_telefone || "—",
    l.veiculo,
    l.placa || "—",
    l.volumes,
    l.ajudantes,
    horaCurta(l.hora),
    l.status === "CANCELADO" && l.motivo_cancelamento
      ? `${ROTULO_STATUS[l.status]} (${l.motivo_cancelamento})`
      : ROTULO_STATUS[l.status],
    l.numero_pedido || "—",
    l.nota_fiscal || "—",
  ];
}

export function TelaRelatorioRecebimento({
  rota = "/recebimento/relatorios",
  linhas,
  de,
  ate,
  tipo,
}: {
  /** Pagina onde o relatorio esta: no Recebimento ou no Agendamento. */
  rota?: string;
  linhas: RecebimentoAgendamentoRow[];
  de: string;
  ate: string;
  tipo: TipoRelatorio;
}) {
  const router = useRouter();
  const [filtro, setFiltro] = useState({ de, ate, tipo });

  const periodo = de === ate ? dataCurta(de) : `${dataCurta(de)} a ${dataCurta(ate)}`;
  const vazio = linhas.length === 0;

  const baixarCsv = () => {
    const csv = montarCsv(CABECALHO, linhas.map(colunas));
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
      <Cartao titulo="Relatório de recebimento" className="sem-impressao">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const q = new URLSearchParams(filtro);
            router.push(`${rota}?${q.toString()}`);
          }}
        >
          <div className="w-72">
            <Seletor
              rotulo="Relatório"
              value={filtro.tipo}
              onChange={(e) => setFiltro((f) => ({ ...f, tipo: e.target.value as TipoRelatorio }))}
              opcoes={(Object.keys(ROTULO_TIPO) as TipoRelatorio[]).map((t) => ({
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
          {linhas.length} {linhas.length === 1 ? "registro encontrado" : "registros encontrados"} —
          período: {periodo}
        </p>
      </div>

      {vazio ? null : (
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
                  {colunas(l).map((v, i) => (
                    <td key={i} className={`px-2 py-1.5 ${i === 1 ? "font-mono text-xs" : ""}`}>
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
