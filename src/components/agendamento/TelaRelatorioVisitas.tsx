"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { LinhaRelatorioVisita, TipoRelatorioVisitas } from "@/lib/agendamento/dados";
import { formatarData, formatarDataHora, formatarHora, permanencia } from "@/lib/portaria/datas";
import { formatarDocumento } from "@/lib/portaria/mascaras";
import { dataCurta } from "@/lib/recebimento/regras";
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

/** No relatorio, AGENDADO com o horario passado ja e no-show: ninguem marca a mao. */
function situacao(l: LinhaRelatorioVisita, agora: number): string {
  if (l.situacao === "CANCELADO") return "Cancelada";
  if (l.situacao === "NAO_COMPARECEU") return "Não compareceu";
  if (l.saida_em) return "Visita encerrada";
  if (l.chegada_em) return "Dentro da empresa";
  return new Date(l.previsto_em).getTime() < agora ? "Não compareceu" : "Aguardando chegada";
}

type Linha = LinhaRelatorioVisita;

/**
 * Tudo o que a visita registra. As marcadas como padrao sao as colunas que o
 * relatorio tinha antes de ser personalizavel.
 */
function catalogo(agora: number): ColunaRelatorio<Linha>[] {
  return [
    { id: "data", rotulo: "Data", grupo: "Visita", padrao: true, valor: (l) => formatarData(l.previsto_em) },
    { id: "previsto", rotulo: "Previsto", grupo: "Visita", padrao: true, valor: (l) => formatarHora(l.previsto_em) },
    { id: "situacao", rotulo: "Situação", grupo: "Visita", padrao: true, valor: (l) => situacao(l, agora) },
    { id: "assunto", rotulo: "Assunto", grupo: "Visita", padrao: false, valor: (l) => l.motivo || "—" },
    { id: "obs", rotulo: "Observação", grupo: "Visita", padrao: false, valor: (l) => l.observacao || "—" },
    { id: "agendado_por", rotulo: "Agendado por", grupo: "Visita", padrao: true, valor: (l) => l.criado_por_login || "—" },
    { id: "agendado_em", rotulo: "Agendado em", grupo: "Visita", padrao: false, valor: (l) => formatarDataHora(l.criado_em) },
    { id: "visitante", rotulo: "Visitante", grupo: "Visitante", padrao: true, valor: (l) => l.visitante_nome },
    {
      id: "documento",
      rotulo: "Documento",
      grupo: "Visitante",
      padrao: true,
      valor: (l) => (l.visitante_documento ? formatarDocumento(l.visitante_documento) : "—"),
    },
    { id: "telefone", rotulo: "Telefone", grupo: "Visitante", padrao: false, valor: (l) => l.visitante_telefone || "—" },
    { id: "empresa", rotulo: "Empresa", grupo: "Visitante", padrao: true, valor: (l) => l.empresa || "—" },
    { id: "responsavel", rotulo: "Responsável", grupo: "Responsável", padrao: true, valor: (l) => l.anfitriao_nome || "—" },
    { id: "setor", rotulo: "Setor", grupo: "Responsável", padrao: true, valor: (l) => l.setor || "—" },
    { id: "entrada", rotulo: "Entrada", grupo: "Portaria", padrao: true, valor: (l) => formatarHora(l.chegada_em) },
    { id: "saida", rotulo: "Saída", grupo: "Portaria", padrao: true, valor: (l) => formatarHora(l.saida_em) },
    {
      id: "permanencia",
      rotulo: "Permanência",
      grupo: "Portaria",
      padrao: false,
      valor: (l) => (l.chegada_em && l.saida_em ? permanencia(l.chegada_em, l.saida_em) : "—"),
    },
    { id: "recebido_por", rotulo: "Recebido por", grupo: "Portaria", padrao: true, valor: (l) => l.recebido_por_login || "—" },
    { id: "placa", rotulo: "Placa", grupo: "Portaria", padrao: true, valor: (l) => l.placa || "—" },
    { id: "veiculo", rotulo: "Veículo", grupo: "Portaria", padrao: false, valor: (l) => l.veiculo || "—" },
    { id: "cor", rotulo: "Cor", grupo: "Portaria", padrao: false, valor: (l) => l.cor || "—" },
    {
      id: "motivo_cancelamento",
      rotulo: "Motivo do cancelamento",
      grupo: "Cancelamento",
      padrao: true,
      valor: (l) => l.motivo_cancelamento || "—",
    },
    {
      id: "cancelado_em",
      rotulo: "Cancelado em",
      grupo: "Cancelamento",
      padrao: false,
      valor: (l) => formatarDataHora(l.cancelado_em),
    },
    {
      id: "cancelado_por",
      rotulo: "Cancelado por",
      grupo: "Cancelamento",
      padrao: false,
      valor: (l) => l.cancelado_por_login || "—",
    },
  ];
}

const COMPACTAS = ["data", "previsto", "documento", "entrada", "saida", "agendado_em", "cancelado_em"];

/**
 * Relatorio de visitas personalizado: tipo e periodo vao ao servidor; setor,
 * busca e colunas sao aplicados aqui, e o CSV e a impressao saem exatamente
 * como a tabela esta.
 */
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
  const [setor, setSetor] = useState("");
  const [busca, setBusca] = useState("");
  const [agora] = useState(() => Date.now());
  const colunasDisponiveis = useMemo(() => catalogo(agora), [agora]);
  const escolha = useColunasEscolhidas(colunasDisponiveis, "impakto:agendamento-relatorio-colunas");

  const setores = useMemo(
    () => [...new Set(linhas.map((l) => l.setor).filter((s): s is string => Boolean(s)))].sort(),
    [linhas],
  );

  const filtradas = useMemo(() => {
    const termo = busca.trim().toUpperCase();
    return linhas.filter(
      (l) =>
        (!setor || l.setor === setor) &&
        (!termo ||
          [l.visitante_nome, l.visitante_documento, l.empresa, l.anfitriao_nome, l.placa, l.motivo]
            .some((v) => v?.toUpperCase().includes(termo))),
    );
  }, [linhas, setor, busca]);

  const totais = useMemo(() => {
    const conta = (s: string) => filtradas.filter((l) => situacao(l, agora) === s).length;
    return {
      entraram: filtradas.filter((l) => l.chegada_em).length,
      faltaram: conta("Não compareceu"),
      canceladas: conta("Cancelada"),
    };
  }, [filtradas, agora]);

  const periodo = de === ate ? dataCurta(de) : `${dataCurta(de)} a ${dataCurta(ate)}`;
  const vazio = filtradas.length === 0 || escolha.colunas.length === 0;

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
          <div className="w-52">
            <Seletor
              rotulo="Setor"
              value={setor}
              onChange={(e) => setSetor(e.target.value)}
              opcoes={[{ valor: "", rotulo: "Todos" }, ...setores.map((s) => ({ valor: s, rotulo: s }))]}
            />
          </div>
          <div className="min-w-[16rem] flex-1">
            <Campo
              rotulo="Buscar no resultado"
              placeholder="VISITANTE, DOCUMENTO, EMPRESA, RESPONSÁVEL, PLACA..."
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
        <SeletorColunas catalogo={colunasDisponiveis} escolha={escolha} />
      </Cartao>

      <div>
        <h1 className="text-lg font-bold text-texto">{ROTULO_TIPO[tipo]}</h1>
        <p className="text-sm text-texto-2">
          Período (data prevista): {periodo}
          {setor ? ` · Setor: ${setor}` : ""}
          {busca.trim() ? ` · Busca: ${busca.trim()}` : ""}
        </p>
        <p className="text-sm text-texto-2">
          {filtradas.length} {filtradas.length === 1 ? "visita encontrada" : "visitas encontradas"} ·{" "}
          {totais.entraram} com entrada · {totais.faltaram} não compareceram · {totais.canceladas}{" "}
          {totais.canceladas === 1 ? "cancelada" : "canceladas"}
        </p>
      </div>

      {escolha.colunas.length === 0 ? (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-8 text-center text-sm text-texto-suave">
          Marque ao menos uma coluna.
        </p>
      ) : filtradas.length === 0 ? (
        <p className="rounded-lg border border-borda bg-superficie px-3 py-8 text-center text-sm text-texto-suave">
          Nenhuma visita encontrada.
        </p>
      ) : (
        <TabelaRelatorio colunas={escolha.colunas} linhas={filtradas} compactas={COMPACTAS} />
      )}
    </main>
  );
}
