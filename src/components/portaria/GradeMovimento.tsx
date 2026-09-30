"use client";

import { useMemo, useState } from "react";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Confirmacao } from "@/components/ui/Modal";
import { formatarDataHora, permanencia } from "@/lib/portaria/datas";
import { DIAS_PENDENCIA_NA_GRADE } from "@/lib/portaria/constantes";
import type { LinhaGrade } from "@/lib/tipos/database";

const simNao = (v: boolean | null) => (v === null ? "" : v ? "SIM" : "NAO");

/**
 * Comparacao tolerante: sem acento e sem caixa. O porteiro digita "jose" e
 * acha "JOSÉ"; digita "veiculo" e acha "VEÍCULO".
 */
const paraBusca = (t: string | null | undefined) =>
  (t ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

/**
 * Grade do movimento. Duas origens somadas (PROJETO-WEB 4.5):
 *   1. tudo que entrou hoje;
 *   2. tudo sem saida nos ultimos 3 dias - e o que faz o veiculo que pernoita
 *      seguir alcancavel pelo botao SAIDA depois da virada do turno.
 * Linhas da origem 2 saem em ambar.
 */
export function GradeMovimento({
  linhas,
  atualizando,
  onAtualizar,
  onSaida,
  onSelecionarHistorico,
  onAbrirDetalhe,
}: {
  linhas: LinhaGrade[];
  atualizando?: boolean;
  onAtualizar: () => void;
  onSaida: (id: number, forcar: boolean) => Promise<{ ok: boolean; conflito?: boolean; erro?: string }>;
  onSelecionarHistorico: (linha: LinhaGrade) => void;
  /** Clique na linha: painel lateral com o registro completo. */
  onAbrirDetalhe: (linha: LinhaGrade) => void;
}) {
  const [ocultarSaidas, setOcultarSaidas] = useState(true);
  const [busca, setBusca] = useState("");
  const [selecionada, setSelecionada] = useState<number | null>(null);
  const [confirmando, setConfirmando] = useState<LinhaGrade | null>(null);
  const [conflito, setConflito] = useState<LinhaGrade | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  /**
   * Pesquisa no que ja esta na tela - hoje mais as pendencias dos ultimos dias.
   * Nao vai ao banco: a grade e pequena, e o porteiro quer o filtro respondendo
   * enquanto digita. Para procurar visita antiga existe a busca por CPF/placa,
   * que consulta o historico inteiro.
   */
  const visiveis = useMemo(() => {
    const base = ocultarSaidas ? linhas.filter((l) => !l.saida_em) : linhas;
    const termo = paraBusca(busca).trim();
    if (!termo) return base;

    // varios termos: todos precisam casar ("jose hr" acha JOSE de caminhao HR)
    const termos = termo.split(/\s+/);
    return base.filter((l) => {
      const alvo = [l.nome, l.empresa, l.tipo_veiculo].map(paraBusca).join(" ");
      return termos.every((t) => alvo.includes(t));
    });
  }, [linhas, ocultarSaidas, busca]);

  const dentro = linhas.filter((l) => !l.saida_em).length;

  const confirmarSaida = async (linha: LinhaGrade, forcar: boolean) => {
    setErro(null);
    const r = await onSaida(linha.id, forcar);
    if (r.conflito) {
      setConflito(linha);
      return;
    }
    if (!r.ok) setErro(r.erro ?? "Nao foi possivel registrar a saida.");
  };

  return (
    // `data-abre-detalhe`: clicar em qualquer canto desta grade (linha, filtro,
    // ATUALIZAR, SAIDA) mexe com o painel lateral em vez de fecha-lo. Fechar no
    // caminho reajustaria a tela e o clique se perderia no meio.
    <div data-abre-detalhe className="flex min-h-0 flex-col">
    <Cartao
      titulo={`Movimento — ${dentro} dentro / ${linhas.length} no periodo`}
      densidade="compacto"
      centro={
        <div className="relative w-full max-w-sm">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Pesquisar motorista, empresa ou tipo de veiculo"
            aria-label="Pesquisar na grade do dia"
            className="w-full rounded-md border border-borda-forte bg-superficie px-3 py-1 text-sm text-texto placeholder:text-texto-fraco"
          />
        </div>
      }
      acoes={
        <>
          <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-texto-2">
            <input
              type="checkbox"
              checked={ocultarSaidas}
              onChange={(e) => setOcultarSaidas(e.target.checked)}
              className="h-4 w-4"
            />
            Ocultar saidas
          </label>
          <Botao variante="secundario" tamanho="pequeno" onClick={onAtualizar} disabled={atualizando}>
            {atualizando ? "..." : "ATUALIZAR"}
          </Botao>
          <Botao
            tamanho="pequeno"
            disabled={selecionada === null}
            onClick={() => {
              const linha = linhas.find((l) => l.id === selecionada);
              if (linha) setConfirmando(linha);
            }}
          >
            SAIDA
          </Botao>
        </>
      }
    >
      {erro ? (
        <p className="mb-2 rounded border border-erro-borda bg-erro-tenue px-2 py-1 text-sm text-erro-texto">
          {erro}
        </p>
      ) : null}

      <div className="max-h-[52vh] overflow-auto rounded border border-borda">
        <table className="w-full border-collapse text-[15px]">
          <thead className="sticky top-0 z-10 bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
            <tr>
              <th className="px-2 py-2 text-left font-bold">Entrada</th>
              <th className="px-2 py-2 text-left font-bold">Saida</th>
              <th className="px-2 py-2 text-left font-bold">Placa</th>
              <th className="px-2 py-2 text-left font-bold">Motorista</th>
              <th className="px-2 py-2 text-left font-bold">CPF</th>
              <th className="px-2 py-2 text-left font-bold">Empresa</th>
              <th className="px-2 py-2 text-left font-bold">Tipo</th>
              <th className="px-2 py-2 text-left font-bold">Ajud.</th>
              <th className="px-2 py-2 text-left font-bold">Prest.</th>
              <th className="px-2 py-2 text-left font-bold">Agreg.</th>
              <th className="px-2 py-2 text-left font-bold">Perm.</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {visiveis.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-3 py-8 text-center text-sm text-texto-suave">
                  {busca.trim() ? (
                    <>
                      Nada encontrado para <strong>{busca}</strong> no movimento do dia. A busca
                      por CPF ou placa, ao lado, procura no historico inteiro.
                    </>
                  ) : (
                    <>
                      Nenhum movimento no periodo (hoje + pendencias dos ultimos{" "}
                      {DIAS_PENDENCIA_NA_GRADE} dias).
                    </>
                  )}
                </td>
              </tr>
            ) : (
              visiveis.map((l) => {
                const selec = selecionada === l.id;
                const classeLinha = l.pendencia_antiga
                  ? selec
                    ? "linha-pendencia-selecionada"
                    : "linha-pendencia"
                  : selec
                    ? "linha-selecionada"
                    : "hover:bg-superficie-2";
                return (
                  <tr
                    key={l.id}
                    onClick={() => {
                      setSelecionada(l.id);
                      onSelecionarHistorico(l);
                      onAbrirDetalhe(l);
                    }}
                    className={`cursor-pointer border-t border-borda ${classeLinha}`}
                    title={
                      l.pendencia_antiga
                        ? "Pendencia de dia anterior — confira antes de dar saida"
                        : undefined
                    }
                  >
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {formatarDataHora(l.entrada_em)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {l.saida_em ? formatarDataHora(l.saida_em) : "—"}
                    </td>
                    <td className="px-2 py-1.5 font-semibold">{l.placa || "—"}</td>
                    <td className="px-2 py-1.5">{l.nome}</td>
                    <td className="px-2 py-1.5 tabular">{l.documento}</td>
                    <td className="px-2 py-1.5">{l.empresa || "—"}</td>
                    <td className="px-2 py-1.5">{l.tipo_veiculo || "—"}</td>
                    <td className="px-2 py-1.5 text-center" title={l.acompanhantes ?? ""}>
                      {l.qtd_acompanhantes || ""}
                    </td>
                    <td className="px-2 py-1.5">{simNao(l.prestador)}</td>
                    <td className="px-2 py-1.5">{simNao(l.agregado)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular">
                      {permanencia(l.entrada_em, l.saida_em)}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {!l.saida_em ? (
                        <Botao
                          tamanho="pequeno"
                          variante="secundario"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelecionada(l.id);
                            setConfirmando(l);
                          }}
                        >
                          SAIDA
                        </Botao>
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-2 text-xs text-texto-suave">
        <span className="amostra-pendencia mr-1 inline-block h-3 w-3 rounded-sm align-middle" />
        Pendencia de dia anterior. <strong>Clique na linha</strong> para abrir o registro
        completo ao lado.
      </p>

      {/* Confirmacao antes de registrar saida (4.10). A de pendencia antiga diz
          de quando e o veiculo, para a saida de hoje nao cair na linha errada. */}
      <Confirmacao
        aberto={confirmando !== null}
        titulo="Confirmar saida"
        mensagem={
          confirmando?.pendencia_antiga
            ? `Este veiculo (${confirmando.placa || "sem placa"} — ${confirmando.nome}) entrou em ${formatarDataHora(confirmando.entrada_em)} e continua sem saida. Registrar a saida agora?`
            : `Confirmar saida de ${confirmando?.nome ?? ""} (${confirmando?.placa || "sem placa"})?`
        }
        rotuloConfirmar="REGISTRAR SAIDA"
        onCancelar={() => setConfirmando(null)}
        onConfirmar={() => {
          const linha = confirmando;
          setConfirmando(null);
          if (linha) void confirmarSaida(linha, false);
        }}
      />

      {/* Sobrescrever saida existente exige confirmacao explicita e vai para a
          auditoria como SAIDA SOBRESCRITA. */}
      <Confirmacao
        aberto={conflito !== null}
        titulo="Saida ja registrada"
        perigo
        mensagem={`Este registro ja tem saida em ${formatarDataHora(conflito?.saida_em)}. Sobrescrever? A troca fica registrada na auditoria.`}
        rotuloConfirmar="SOBRESCREVER"
        onCancelar={() => setConflito(null)}
        onConfirmar={() => {
          const linha = conflito;
          setConflito(null);
          if (linha) void confirmarSaida(linha, true);
        }}
      />
    </Cartao>
    </div>
  );
}
