"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { formatarDataHora, permanencia } from "@/lib/portaria/datas";
import { ROTULO_STATUS } from "@/lib/recebimento/constantes";
import type { TipoRelatorio } from "@/lib/recebimento/dados";
import { formatarCnpj } from "@/lib/recebimento/documento";
import { dataCurta, horaCurta } from "@/lib/recebimento/regras";
import type { RecebimentoAgendamentoRow, StatusRecebimento } from "@/lib/tipos/database";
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

type Linha = RecebimentoAgendamentoRow;

/** Duracao entre dois instantes, so quando os dois existem. */
const intervalo = (de: string | null, ate: string | null) => (de && ate ? permanencia(de, ate) : "—");

/**
 * Tudo o que o agendamento registra (10.2; fornecedor e transportadora ja vem
 * separados, D-01). As marcadas como padrao sao as colunas que o relatorio
 * tinha antes de ser personalizavel, mais o motivo do cancelamento, que saiu
 * de dentro do status.
 */
const COLUNAS: ColunaRelatorio<Linha>[] = [
  { id: "data", rotulo: "Data", grupo: "Agendamento", padrao: true, valor: (l) => dataCurta(l.data) },
  { id: "hora", rotulo: "Horário", grupo: "Agendamento", padrao: true, valor: (l) => horaCurta(l.hora) },
  { id: "protocolo", rotulo: "Protocolo", grupo: "Agendamento", padrao: true, valor: (l) => l.protocolo },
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
    rotulo: "Origem",
    grupo: "Agendamento",
    padrao: false,
    valor: (l) => (l.origem === "PORTAL" ? "Portal do fornecedor" : "Manual"),
  },
  {
    id: "criado_por",
    rotulo: "Agendado por",
    grupo: "Agendamento",
    padrao: false,
    valor: (l) => l.criado_por_login || (l.origem === "PORTAL" ? "Fornecedor" : "—"),
  },
  { id: "criado_em", rotulo: "Agendado em", grupo: "Agendamento", padrao: false, valor: (l) => formatarDataHora(l.criado_em) },
  { id: "empresa", rotulo: "Empresa", grupo: "Fornecedor", padrao: true, valor: (l) => l.fornecedor_nome },
  {
    id: "empresa_cnpj",
    rotulo: "CNPJ da empresa",
    grupo: "Fornecedor",
    padrao: false,
    valor: (l) => (l.fornecedor_cnpj ? formatarCnpj(l.fornecedor_cnpj) : "—"),
  },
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
  { id: "telefone", rotulo: "Telefone", grupo: "Transporte", padrao: true, valor: (l) => l.motorista_telefone || "—" },
  { id: "veiculo", rotulo: "Veículo", grupo: "Transporte", padrao: true, valor: (l) => l.veiculo },
  { id: "placa", rotulo: "Placa", grupo: "Transporte", padrao: true, valor: (l) => l.placa || "—" },
  { id: "volumes", rotulo: "Volumes", grupo: "Carga", padrao: true, valor: (l) => l.volumes },
  { id: "ajudantes", rotulo: "Ajudantes", grupo: "Carga", padrao: true, valor: (l) => l.ajudantes },
  { id: "duracao", rotulo: "Tempo na doca (previsto)", grupo: "Carga", padrao: false, valor: (l) => `${l.duracao_min} min` },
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
  { id: "cancelado_em", rotulo: "Cancelado em", grupo: "Andamento", padrao: false, valor: (l) => formatarDataHora(l.cancelado_em) },
  {
    id: "cancelado_por",
    rotulo: "Cancelado por",
    grupo: "Andamento",
    padrao: false,
    valor: (l) => l.cancelado_por_login || "—",
  },
];

const COMPACTAS = ["data", "hora", "protocolo", "placa", "criado_em", "chegada", "inicio", "conclusao", "cancelado_em"];

const OPCOES_STATUS = [
  { valor: "", rotulo: "Todos" },
  ...(["AGENDADO", "PATIO", "DESCARGA", "CONCLUIDO", "CANCELADO"] as StatusRecebimento[]).map((s) => ({
    valor: s,
    rotulo: ROTULO_STATUS[s],
  })),
];

/**
 * Relatorio de recebimento personalizado: tipo e periodo vao ao servidor;
 * status, busca e colunas sao aplicados aqui, e o CSV e a impressao saem
 * exatamente como a tabela esta.
 */
export function TelaRelatorioRecebimento({
  rota = "/recebimento/relatorios",
  linhas,
  de,
  ate,
  tipo,
}: {
  /** Pagina onde o relatorio esta. */
  rota?: string;
  linhas: Linha[];
  de: string;
  ate: string;
  tipo: TipoRelatorio;
}) {
  const router = useRouter();
  const [filtro, setFiltro] = useState({ de, ate, tipo });
  const [status, setStatus] = useState("");
  const [busca, setBusca] = useState("");
  const escolha = useColunasEscolhidas(COLUNAS, "impakto:recebimento-relatorio-colunas");

  const filtradas = useMemo(() => {
    const termo = busca.trim().toUpperCase();
    const digitos = termo.replace(/\D/g, "");
    return linhas.filter(
      (l) =>
        (!status || l.status === status) &&
        (!termo ||
          [
            l.protocolo,
            l.fornecedor_nome,
            l.transportadora_nome,
            l.motorista_nome,
            l.placa,
            l.numero_pedido,
            l.nota_fiscal,
          ].some((v) => v?.toUpperCase().includes(termo)) ||
          // CNPJ digitado com ou sem mascara
          (digitos.length >= 4 &&
            [l.fornecedor_cnpj, l.transportadora_cnpj].some((c) => c?.includes(digitos)))),
    );
  }, [linhas, status, busca]);

  const totais = useMemo(
    () => ({
      volumes: filtradas.reduce((s, l) => s + l.volumes, 0),
      concluidos: filtradas.filter((l) => l.status === "CONCLUIDO").length,
      cancelados: filtradas.filter((l) => l.status === "CANCELADO").length,
    }),
    [filtradas],
  );

  const periodo = de === ate ? dataCurta(de) : `${dataCurta(de)} a ${dataCurta(ate)}`;
  const vazio = filtradas.length === 0 || escolha.colunas.length === 0;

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
          <div className="w-52">
            <Seletor rotulo="Status" value={status} onChange={(e) => setStatus(e.target.value)} opcoes={OPCOES_STATUS} />
          </div>
          <div className="min-w-[16rem] flex-1">
            <Campo
              rotulo="Buscar no resultado"
              placeholder="PROTOCOLO, EMPRESA, CNPJ, PLACA, PEDIDO, NOTA..."
              value={busca}
              onChange={(e) => setBusca(e.target.value.toUpperCase())}
            />
          </div>
          <div className="flex gap-2">
            <Botao
              type="button"
              variante="secundario"
              disabled={vazio}
              onClick={() =>
                baixarCsvRelatorio(escolha.colunas, filtradas, `${ARQUIVO[tipo]}_${de}_a_${ate}.csv`)
              }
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

      <div>
        <h1 className="text-lg font-bold text-texto">{ROTULO_TIPO[tipo]}</h1>
        <p className="text-sm text-texto-2">
          Período: {periodo}
          {status ? ` · Status: ${ROTULO_STATUS[status as StatusRecebimento]}` : ""}
          {busca.trim() ? ` · Busca: ${busca.trim()}` : ""}
        </p>
        <p className="text-sm text-texto-2">
          {filtradas.length} {filtradas.length === 1 ? "registro encontrado" : "registros encontrados"} ·{" "}
          {totais.volumes} volumes · {totais.concluidos} {totais.concluidos === 1 ? "concluído" : "concluídos"} ·{" "}
          {totais.cancelados} {totais.cancelados === 1 ? "cancelado" : "cancelados"}
        </p>
      </div>

      {escolha.colunas.length === 0 ? (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-8 text-center text-sm text-texto-suave">
          Marque ao menos uma coluna.
        </p>
      ) : filtradas.length === 0 ? (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-8 text-center text-sm text-texto-suave">
          Nenhum registro encontrado.
        </p>
      ) : (
        <TabelaRelatorio colunas={escolha.colunas} linhas={filtradas} compactas={COMPACTAS} />
      )}
    </main>
  );
}
