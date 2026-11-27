"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatarDataHora, permanencia } from "@/lib/portaria/datas";
import { ROTULO_STATUS } from "@/lib/recebimento/constantes";
import { formatarCnpj } from "@/lib/recebimento/documento";
import { dataCurta, horaCurta } from "@/lib/recebimento/regras";
import type {
  RecebimentoAgendamentoRow,
  RecebimentoFornecedorRow,
  StatusRecebimento,
} from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo, Seletor } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { ImpressaoPaisagem } from "@/components/ui/ImpressaoPaisagem";
import {
  baixarCsvRelatorio,
  SeletorColunas,
  TabelaRelatorio,
  useColunasEscolhidas,
  type ColunaRelatorio,
} from "@/components/ui/SeletorColunas";

type Linha = RecebimentoAgendamentoRow;

/** Duracao entre dois instantes, so quando os dois existem. */
const intervalo = (de: string | null, ate: string | null) => (de && ate ? permanencia(de, ate) : "—");

/**
 * Tudo o que o agendamento registra e interessa ao fornecedor. Fica de fora
 * so o login de quem criou ou cancelou do lado da empresa (usuario interno).
 */
const COLUNAS: ColunaRelatorio<Linha>[] = [
  { id: "protocolo", rotulo: "Protocolo", grupo: "Agendamento", padrao: true, valor: (l) => l.protocolo },
  { id: "data", rotulo: "Data", grupo: "Agendamento", padrao: true, valor: (l) => dataCurta(l.data) },
  { id: "hora", rotulo: "Horário", grupo: "Agendamento", padrao: true, valor: (l) => horaCurta(l.hora) },
  { id: "status", rotulo: "Status", grupo: "Agendamento", padrao: true, valor: (l) => ROTULO_STATUS[l.status] },
  {
    id: "motivo",
    rotulo: "Motivo do cancelamento",
    grupo: "Agendamento",
    padrao: true,
    valor: (l) =>
      l.motivo_cancelamento === "NAO COMPARECEU" ? "Sem check-in no horário" : l.motivo_cancelamento || "—",
  },
  {
    id: "origem",
    rotulo: "Agendado por",
    grupo: "Agendamento",
    padrao: false,
    valor: (l) => (l.origem === "PORTAL" ? "Portal do fornecedor" : "Equipe IMPAKTO"),
  },
  { id: "criado", rotulo: "Agendado em", grupo: "Agendamento", padrao: false, valor: (l) => formatarDataHora(l.criado_em) },
  {
    id: "transportadora",
    rotulo: "Transportadora",
    grupo: "Transporte",
    padrao: true,
    valor: (l) => (l.carro_proprio ? "Carro próprio" : l.transportadora_nome || "—"),
  },
  {
    id: "transportadora_cnpj",
    rotulo: "CNPJ da transportadora",
    grupo: "Transporte",
    padrao: false,
    valor: (l) => (l.transportadora_cnpj ? formatarCnpj(l.transportadora_cnpj) : "—"),
  },
  { id: "motorista", rotulo: "Motorista", grupo: "Transporte", padrao: true, valor: (l) => l.motorista_nome || "—" },
  {
    id: "telefone",
    rotulo: "Telefone do motorista",
    grupo: "Transporte",
    padrao: false,
    valor: (l) => l.motorista_telefone || "—",
  },
  { id: "veiculo", rotulo: "Veículo", grupo: "Transporte", padrao: true, valor: (l) => l.veiculo },
  { id: "placa", rotulo: "Placa", grupo: "Transporte", padrao: true, valor: (l) => l.placa || "—" },
  { id: "volumes", rotulo: "Volumes", grupo: "Carga", padrao: true, valor: (l) => l.volumes },
  { id: "ajudantes", rotulo: "Ajudantes", grupo: "Carga", padrao: false, valor: (l) => l.ajudantes },
  { id: "pedido", rotulo: "Pedido", grupo: "Carga", padrao: true, valor: (l) => l.numero_pedido || "—" },
  { id: "nf", rotulo: "Nota fiscal", grupo: "Carga", padrao: true, valor: (l) => l.nota_fiscal || "—" },
  { id: "chegada", rotulo: "Chegada", grupo: "Andamento", padrao: false, valor: (l) => formatarDataHora(l.chegada_em) },
  {
    id: "inicio",
    rotulo: "Início da descarga",
    grupo: "Andamento",
    padrao: false,
    valor: (l) => formatarDataHora(l.inicio_descarga_em),
  },
  { id: "conclusao", rotulo: "Conclusão", grupo: "Andamento", padrao: false, valor: (l) => formatarDataHora(l.concluido_em) },
  {
    id: "espera",
    rotulo: "Espera no pátio",
    grupo: "Andamento",
    padrao: false,
    valor: (l) => intervalo(l.chegada_em, l.inicio_descarga_em),
  },
  {
    id: "descarga",
    rotulo: "Tempo de descarga",
    grupo: "Andamento",
    padrao: false,
    valor: (l) => intervalo(l.inicio_descarga_em, l.concluido_em),
  },
  {
    id: "cancelado",
    rotulo: "Cancelado em",
    grupo: "Andamento",
    padrao: false,
    valor: (l) => formatarDataHora(l.cancelado_em),
  },
];

const CHAVE_COLUNAS = "impakto:fornecedor-relatorio-colunas";

const OPCOES_STATUS: Array<{ valor: string; rotulo: string }> = [
  { valor: "", rotulo: "Todos" },
  ...(["AGENDADO", "PATIO", "DESCARGA", "CONCLUIDO", "CANCELADO"] as StatusRecebimento[]).map((s) => ({
    valor: s,
    rotulo: ROTULO_STATUS[s],
  })),
];

/**
 * Relatorio personalizado do fornecedor: periodo e status vao ao servidor;
 * a busca e as colunas sao aplicadas aqui, e o CSV e a impressao saem
 * exatamente como a tabela esta.
 */
export function TelaRelatorioFornecedor({
  fornecedor,
  linhas,
  cortado,
  de,
  ate,
  status,
}: {
  fornecedor: RecebimentoFornecedorRow;
  linhas: Linha[];
  cortado: boolean;
  de: string;
  ate: string;
  status: StatusRecebimento | null;
}) {
  const router = useRouter();
  const [filtro, setFiltro] = useState({ de, ate, status: status ?? "" });
  const [busca, setBusca] = useState("");
  const escolha = useColunasEscolhidas(COLUNAS, CHAVE_COLUNAS);
  const colunas = escolha.colunas;

  const filtradas = useMemo(() => {
    const termo = busca.trim().toUpperCase();
    if (!termo) return linhas;
    return linhas.filter((l) =>
      [l.protocolo, l.placa, l.numero_pedido, l.nota_fiscal, l.motorista_nome, l.transportadora_nome]
        .some((v) => v?.toUpperCase().includes(termo)),
    );
  }, [linhas, busca]);

  const totais = useMemo(
    () => ({
      volumes: filtradas.reduce((s, l) => s + l.volumes, 0),
      concluidos: filtradas.filter((l) => l.status === "CONCLUIDO").length,
      cancelados: filtradas.filter((l) => l.status === "CANCELADO").length,
    }),
    [filtradas],
  );

  const periodo = de === ate ? dataCurta(de) : `${dataCurta(de)} a ${dataCurta(ate)}`;
  const vazio = filtradas.length === 0 || colunas.length === 0;

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4 print:p-0">
      <ImpressaoPaisagem />
      <Cartao titulo="Relatório personalizado" className="sem-impressao">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const q = new URLSearchParams({ de: filtro.de, ate: filtro.ate });
            if (filtro.status) q.set("status", filtro.status);
            router.push(`/fornecedor/relatorio?${q.toString()}`);
          }}
        >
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
          <div className="w-52">
            <Seletor
              rotulo="Status"
              value={filtro.status}
              onChange={(e) => setFiltro((f) => ({ ...f, status: e.target.value }))}
              opcoes={OPCOES_STATUS}
            />
          </div>
          <Botao type="submit">Gerar</Botao>
          <div className="min-w-[16rem] flex-1">
            <Campo
              rotulo="Buscar no resultado"
              placeholder="PROTOCOLO, PLACA, PEDIDO, NOTA, MOTORISTA..."
              value={busca}
              onChange={(e) => setBusca(e.target.value.toUpperCase())}
            />
          </div>
          <div className="flex gap-2">
            <Botao
              type="button"
              variante="secundario"
              disabled={vazio}
              onClick={() => baixarCsvRelatorio(colunas, filtradas, `relatorio-agendamentos_${de}_a_${ate}.csv`)}
            >
              Exportar CSV
            </Botao>
            <Botao type="button" variante="secundario" disabled={vazio} onClick={() => window.print()}>
              Imprimir
            </Botao>
          </div>
        </form>

        <SeletorColunas catalogo={COLUNAS} escolha={escolha} />
      </Cartao>

      {cortado ? (
        <Aviso tom="atencao" className="sem-impressao">
          O período tem mais agendamentos do que o relatório mostra de uma vez. Reduza o período para
          ver todos.
        </Aviso>
      ) : null}

      <div>
        <h1 className="text-lg font-bold text-texto">Relatório de agendamentos</h1>
        <p className="text-sm text-texto-2">
          {fornecedor.razao_social} — CNPJ {formatarCnpj(fornecedor.cnpj)}
        </p>
        <p className="text-sm text-texto-2">
          Período: {periodo}
          {status ? ` · Status: ${ROTULO_STATUS[status]}` : ""}
          {busca.trim() ? ` · Busca: ${busca.trim()}` : ""}
        </p>
        <p className="text-sm text-texto-2">
          {filtradas.length} {filtradas.length === 1 ? "agendamento" : "agendamentos"} · {totais.volumes}{" "}
          volumes · {totais.concluidos} {totais.concluidos === 1 ? "concluído" : "concluídos"} ·{" "}
          {totais.cancelados} {totais.cancelados === 1 ? "cancelado" : "cancelados"}
        </p>
      </div>

      {colunas.length === 0 ? (
        <p className="py-6 text-center text-sm text-texto-suave">Marque ao menos uma coluna.</p>
      ) : filtradas.length === 0 ? (
        <p className="py-6 text-center text-sm text-texto-suave">Nenhum agendamento encontrado.</p>
      ) : (
        <TabelaRelatorio
          colunas={colunas}
          linhas={filtradas}
          compactas={["data", "hora", "criado", "chegada", "inicio", "conclusao", "cancelado", "placa"]}
        />
      )}
    </main>
  );
}
