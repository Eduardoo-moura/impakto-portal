"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import { cancelarRecebimento } from "@/lib/recebimento/acoes";
import {
  AVISO_CANCELAMENTO_AUTOMATICO,
  AVISO_PONTUALIDADE,
  CLASSE_STATUS,
  INTERVALO_SEGURANCA_MS,
  ROTULO_STATUS,
} from "@/lib/recebimento/constantes";
import { formatarCnpj } from "@/lib/recebimento/documento";
import { dataCurta, dataPorExtenso, horaCurta, type ResumoRegras } from "@/lib/recebimento/regras";
import type {
  RecebimentoAgendamentoRow,
  RecebimentoFornecedorRow,
} from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Confirmacao } from "@/components/ui/Modal";
import { EpiObrigatorio, RegrasAjudantes } from "./Institucional";

/**
 * FOR-02/FOR-03: dados da empresa, agendamentos em aberto (atualizam sozinhos)
 * e os ultimos encerrados - o fornecedor ve aqui quando um agendamento caiu
 * por falta de check-in, em vez de ele simplesmente sumir.
 */
export function PortalFornecedor({
  fornecedor,
  abertas,
  recentes,
  regras,
  dataFiltro,
}: {
  fornecedor: RecebimentoFornecedorRow;
  abertas: RecebimentoAgendamentoRow[];
  recentes: RecebimentoAgendamentoRow[];
  regras: ResumoRegras;
  /** "yyyy-MM-dd" quando os encerrados estao filtrados por data. */
  dataFiltro: string | null;
}) {
  const supabase = supabaseNavegador();
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [cancelando, setCancelando] = useState<RecebimentoAgendamentoRow | null>(null);
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso"; texto: string } | null>(null);
  const [filtroAberto, setFiltroAberto] = useState(false);

  // A data vai na URL: a busca e no servidor, porque sem filtro so chegam os 10 ultimos
  const filtrarPorData = (data: string) =>
    router.push(data ? `/fornecedor/agendamentos?data=${data}` : "/fornecedor/agendamentos");

  useEffect(() => {
    const canal = supabase
      .channel("fornecedor-entregas")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "recebimento_agendamento",
          filter: `fornecedor_id=eq.${fornecedor.id}`,
        },
        () => router.refresh(),
      )
      .subscribe();
    const intervalo = setInterval(() => router.refresh(), INTERVALO_SEGURANCA_MS);
    return () => {
      clearInterval(intervalo);
      void supabase.removeChannel(canal);
    };
  }, [supabase, router, fornecedor.id]);

  return (
    <main className="mx-auto grid w-full max-w-[1300px] grid-cols-1 gap-4 p-4 lg:grid-cols-[360px_1fr]">
      <div className="flex flex-col gap-4">
        <Cartao titulo="Dados da empresa">
          <dl className="flex flex-col gap-2 text-sm">
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">Empresa</dt>
              <dd className="font-semibold text-texto">{fornecedor.razao_social}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">CNPJ</dt>
              <dd className="tabular">{formatarCnpj(fornecedor.cnpj)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Cidade/UF
              </dt>
              <dd>{fornecedor.cidade ? `${fornecedor.cidade}/${fornecedor.uf ?? ""}` : "—"}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">Ramo</dt>
              <dd>{fornecedor.ramo || "—"}</dd>
            </div>
          </dl>
          <Link
            href="/fornecedor/agendar"
            className="mt-4 flex w-full items-center justify-center rounded-md bg-marca-600 px-5 py-3 text-base font-semibold tracking-wide text-white hover:bg-marca-700"
          >
            Novo agendamento
          </Link>
        </Cartao>

        <Aviso tom="info">
          O agendamento exige {regras.antecedenciaHoras} h de antecedência. Esse prazo garante tempo
          para sua equipe se organizar com o número de ajudantes exigido para o seu horário de
          chegada.
        </Aviso>
        <EpiObrigatorio />
      </div>

      <div className="flex flex-col gap-4">
        {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

        <Cartao titulo={`Agendamentos em aberto — ${abertas.length}`}>
          {abertas.length === 0 ? (
            <p className="py-6 text-center text-sm text-texto-suave">
              Nenhum agendamento em aberto.{" "}
              <Link href="/fornecedor/agendar" className="font-semibold text-marca-link">
                Agendar uma entrega
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {abertas.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-borda bg-superficie-2 p-3"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-bold text-marca-contraste">{a.protocolo}</p>
                    <p className="text-sm font-semibold text-texto first-letter:uppercase">
                      {dataPorExtenso(a.data)} às {horaCurta(a.hora)}
                    </p>
                    <p className="text-xs text-texto-2">
                      {a.veiculo} · {a.placa ?? "—"} · {a.volumes} volumes · {a.ajudantes}{" "}
                      {a.ajudantes === 1 ? "ajudante" : "ajudantes"} ·{" "}
                      {a.carro_proprio ? "Carro próprio" : a.transportadora_nome}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${CLASSE_STATUS[a.status]}`}>
                      {ROTULO_STATUS[a.status].toUpperCase()}
                    </span>
                    <Link
                      href={`/fornecedor/acompanhar?protocolo=${a.protocolo}`}
                      className="rounded-md border border-borda-forte bg-superficie px-2.5 py-1 text-xs font-semibold text-texto hover:bg-superficie-2"
                    >
                      Acompanhar
                    </Link>
                    {a.status === "AGENDADO" && a.origem === "PORTAL" ? (
                      <Botao
                        tamanho="pequeno"
                        variante="fantasma"
                        disabled={pendente}
                        onClick={() => setCancelando(a)}
                      >
                        Cancelar
                      </Botao>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-texto-suave">{AVISO_PONTUALIDADE}</p>
          <p className="mt-1 text-xs text-texto-suave">{AVISO_CANCELAMENTO_AUTOMATICO}</p>
        </Cartao>

        <Cartao titulo="Ajudantes exigidos">
          <RegrasAjudantes regras={regras} />
        </Cartao>

        {recentes.length > 0 || dataFiltro || filtroAberto ? (
          <Cartao
            titulo={dataFiltro ? `Encerrados em ${dataCurta(dataFiltro)}` : "Encerrados recentemente"}
            densidade="compacto"
            acoes={
              filtroAberto || dataFiltro ? (
                <>
                  <input
                    type="date"
                    aria-label="Filtrar encerrados por data"
                    autoFocus={!dataFiltro}
                    value={dataFiltro ?? ""}
                    onChange={(e) => filtrarPorData(e.target.value)}
                    className="rounded-md border border-borda-forte bg-superficie px-2 py-1 text-xs text-texto"
                  />
                  <Botao
                    tamanho="pequeno"
                    variante="secundario"
                    onClick={() => {
                      setFiltroAberto(false);
                      filtrarPorData("");
                    }}
                  >
                    Limpar
                  </Botao>
                </>
              ) : (
                <Botao tamanho="pequeno" variante="secundario" onClick={() => setFiltroAberto(true)}>
                  📅 Filtrar por data
                </Botao>
              )
            }
          >
            {recentes.length === 0 ? (
              <p className="py-4 text-center text-sm text-texto-suave">
                {dataFiltro
                  ? `Nenhum agendamento encerrado em ${dataCurta(dataFiltro)}.`
                  : "Escolha uma data para procurar."}
              </p>
            ) : (
              <ul className="divide-y divide-borda text-sm">
                {recentes.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-1 py-1.5">
                    <span>
                      <span className="font-mono text-xs font-bold">{a.protocolo}</span>{" "}
                      <span className="text-texto-2">
                        {dataCurta(a.data)} {horaCurta(a.hora)}
                      </span>
                    </span>
                    <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${CLASSE_STATUS[a.status]}`}>
                      {a.status === "CANCELADO" && a.motivo_cancelamento
                        ? a.motivo_cancelamento === "NAO COMPARECEU"
                          ? "CANCELADO — SEM CHECK-IN NO HORÁRIO"
                          : `CANCELADO — ${a.motivo_cancelamento}`
                        : ROTULO_STATUS[a.status].toUpperCase()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Cartao>
        ) : null}
      </div>

      <Confirmacao
        aberto={cancelando !== null}
        titulo="Cancelar agendamento"
        perigo
        mensagem={`Cancelar o agendamento ${cancelando?.protocolo ?? ""}? O horário na doca fica livre para outra entrega. Para entregar depois, faça um novo agendamento.`}
        rotuloConfirmar="CANCELAR AGENDAMENTO"
        rotuloCancelar="VOLTAR"
        onCancelar={() => setCancelando(null)}
        onConfirmar={() => {
          const alvo = cancelando;
          setCancelando(null);
          if (!alvo) return;
          iniciar(async () => {
            const r = await cancelarRecebimento(alvo.id);
            setAviso(
              r.ok
                ? { tom: "sucesso", texto: `Agendamento ${alvo.protocolo} cancelado.` }
                : { tom: "erro", texto: r.erro ?? "Não foi possível cancelar." },
            );
            router.refresh();
          });
        }}
      />
    </main>
  );
}
