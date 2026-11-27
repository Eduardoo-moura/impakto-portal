"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import {
  cancelarRecebimento,
  lerQuadro,
  moverRecebimento,
  type Resultado,
} from "@/lib/recebimento/acoes";
import type { ParametrosRecebimento } from "@/lib/recebimento/dados";
import {
  CLASSE_STATUS,
  COLUNAS,
  INTERVALO_SEGURANCA_MS,
  ROTULO_STATUS,
} from "@/lib/recebimento/constantes";
import {
  anteriorStatus,
  dataCurta,
  dataPorExtenso,
  horaCurta,
  naoCompareceu,
  pendenciaDeDiaAnterior,
  podeMover,
  proximoStatus,
  type Capacidades,
  type StatusAtivo,
} from "@/lib/recebimento/regras";
import { formatarCnpj } from "@/lib/recebimento/documento";
import { formatarDataHora, hojeNoFuso } from "@/lib/portaria/datas";
import type { RecebimentoAgendamentoRow } from "@/lib/tipos/database";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Modal } from "@/components/ui/Modal";
import { ModalAgendamentoManual } from "./ModalAgendamentoManual";

type Linha = RecebimentoAgendamentoRow;

/** Rotulo do botao principal de cada passo. */
const ROTULO_AVANCO: Record<StatusAtivo, string> = {
  AGENDADO: "Voltar para agendado",
  PATIO: "Check-in",
  DESCARGA: "Iniciar descarga",
  CONCLUIDO: "Concluir",
};

/**
 * Kanban do recebimento, com as 4 colunas.
 *
 * Arrastar e soltar e atalho; os botoes do cartao fazem o mesmo, para quem usa
 * teclado ou tablet (requisito de acessibilidade, secao 17). O banco confere a
 * transicao de novo em `recebimento_mover`.
 */
export function QuadroRecebimento({
  iniciais,
  parametros,
  capacidades,
}: {
  iniciais: Linha[];
  parametros: ParametrosRecebimento;
  capacidades: Capacidades;
}) {
  const supabase = supabaseNavegador();
  const [linhas, setLinhas] = useState(iniciais);
  const [pendente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ tom: "erro" | "sucesso" | "info"; texto: string } | null>(
    null,
  );
  const [busca, setBusca] = useState("");
  const [destacado, setDestacado] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState<Linha | null>(null);
  const [detalhe, setDetalhe] = useState<Linha | null>(null);
  const [cancelando, setCancelando] = useState<Linha | null>(null);
  const [motivo, setMotivo] = useState("");
  const [manualAberto, setManualAberto] = useState(false);
  const cartoes = useRef(new Map<number, HTMLElement>());

  const hoje = hojeNoFuso();
  const colunas = COLUNAS;
  const podeCriar = capacidades.admin || capacidades.recebimento || capacidades.portaria;

  useEffect(() => setLinhas(iniciais), [iniciais]);

  const recarregar = useCallback(async () => {
    const r = await lerQuadro();
    if (r.ok && r.dados) setLinhas(r.dados);
  }, []);

  // Realtime + rede de seguranca de 120 s (mesmo padrao da portaria)
  useEffect(() => {
    const canal = supabase
      .channel("recebimento-quadro")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "recebimento_agendamento" },
        () => void recarregar(),
      )
      .subscribe();
    const intervalo = setInterval(() => void recarregar(), INTERVALO_SEGURANCA_MS);
    return () => {
      clearInterval(intervalo);
      void supabase.removeChannel(canal);
    };
  }, [supabase, recarregar]);

  const executar = (fn: () => Promise<Resultado>, sucesso?: string) =>
    iniciar(async () => {
      const r = await fn();
      if (!r.ok) {
        setAviso({ tom: "erro", texto: r.erro ?? "Não foi possível concluir." });
        return;
      }
      if (sucesso) setAviso({ tom: "sucesso", texto: sucesso });
      await recarregar();
    });

  const mover = (l: Linha, para: StatusAtivo) => {
    if (!podeMover(capacidades, l.status, para)) {
      setAviso({ tom: "erro", texto: "Seu perfil não pode mover este cartão para essa coluna." });
      return;
    }
    // otimista: o cartao muda de coluna na hora; o Realtime confirma
    setLinhas((atual) => atual.map((x) => (x.id === l.id ? { ...x, status: para } : x)));
    executar(() => moverRecebimento(l.id, para), `${l.protocolo} → ${ROTULO_STATUS[para]}.`);
  };
  const moverRef = useRef(mover);
  moverRef.current = mover;

  // Arrastar por Pointer Events, nao pelo drag-and-drop do HTML5: este nao
  // funciona com toque (tablet da doca) e, no Firefox, nao sai de um <button>
  // nem sem dataTransfer. Mouse comeca a arrastar depois de alguns pixels;
  // toque so com toque longo, para nao roubar a rolagem da tela.
  const [ponteiro, setPonteiro] = useState<{ x: number; y: number } | null>(null);
  const [alvo, setAlvo] = useState<StatusAtivo | null>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const arraste = useRef<{
    linha: Linha;
    pointerId: number;
    toque: boolean;
    x0: number;
    y0: number;
    dx: number;
    dy: number;
    largura: number;
    ativo: boolean;
    alvo: StatusAtivo | null;
    timer: ReturnType<typeof setTimeout> | null;
    soltar: () => void;
  } | null>(null);

  const pressionar = (e: React.PointerEvent<HTMLElement>, l: Linha) => {
    if (pendente || arraste.current || naoCompareceu(l)) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // os botoes de acao do cartao continuam sendo so clique
    if ((e.target as HTMLElement).closest("[data-sem-arraste]")) return;

    const caixa = e.currentTarget.getBoundingClientRect();
    const toque = e.pointerType !== "mouse";

    const ativar = () => {
      const a = arraste.current;
      if (!a || a.ativo) return;
      a.ativo = true;
      if (a.toque) navigator.vibrate?.(30);
      setArrastando(a.linha);
      setPonteiro({ x: a.x0, y: a.y0 });
    };

    const aoMover = (ev: PointerEvent) => {
      const a = arraste.current;
      if (!a || ev.pointerId !== a.pointerId) return;
      const dist = Math.hypot(ev.clientX - a.x0, ev.clientY - a.y0);
      if (!a.ativo) {
        // toque que anda antes do toque longo e rolagem, nao arraste
        if (a.toque) {
          if (dist > 8) encerrar();
          return;
        }
        if (dist < 5) return;
        ativar();
      }
      setPonteiro({ x: ev.clientX, y: ev.clientY });
      const sob = document.elementFromPoint(ev.clientX, ev.clientY);
      const coluna = (sob?.closest("[data-coluna]")?.getAttribute("data-coluna") ??
        null) as StatusAtivo | null;
      if (coluna !== a.alvo) {
        a.alvo = coluna;
        setAlvo(coluna);
      }
      // rolagem automatica perto das bordas: o quadro rola na horizontal em
      // telas estreitas e a pagina na vertical
      const q = quadro.current?.getBoundingClientRect();
      if (q && quadro.current) {
        if (ev.clientX < q.left + 40) quadro.current.scrollLeft -= 20;
        else if (ev.clientX > q.right - 40) quadro.current.scrollLeft += 20;
      }
      if (ev.clientY < 40) window.scrollBy(0, -20);
      else if (ev.clientY > window.innerHeight - 40) window.scrollBy(0, 20);
    };

    const aoSoltar = (ev: PointerEvent) => {
      const a = arraste.current;
      if (!a || ev.pointerId !== a.pointerId) return;
      if (a.ativo) {
        // o clique que vem junto com o soltar abriria o detalhe do cartao
        const engolir = (c: MouseEvent) => c.stopPropagation();
        window.addEventListener("click", engolir, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", engolir, { capture: true }), 0);
        if (a.alvo && a.alvo !== a.linha.status) moverRef.current(a.linha, a.alvo);
      }
      encerrar();
    };

    const aoCancelar = (ev: PointerEvent) => {
      if (arraste.current && ev.pointerId === arraste.current.pointerId) encerrar();
    };
    const aoTecla = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") encerrar();
    };
    // com o arraste ativo, o dedo nao pode rolar a tela
    const aoTocar = (ev: TouchEvent) => {
      if (arraste.current?.ativo) ev.preventDefault();
    };
    const aoMenu = (ev: Event) => {
      if (arraste.current) ev.preventDefault();
    };

    const encerrar = () => {
      const a = arraste.current;
      if (a?.timer) clearTimeout(a.timer);
      a?.soltar();
      arraste.current = null;
      setArrastando(null);
      setPonteiro(null);
      setAlvo(null);
    };

    window.addEventListener("pointermove", aoMover);
    window.addEventListener("pointerup", aoSoltar);
    window.addEventListener("pointercancel", aoCancelar);
    window.addEventListener("keydown", aoTecla);
    window.addEventListener("touchmove", aoTocar, { passive: false });
    window.addEventListener("contextmenu", aoMenu);

    arraste.current = {
      linha: l,
      pointerId: e.pointerId,
      toque,
      x0: e.clientX,
      y0: e.clientY,
      dx: e.clientX - caixa.left,
      dy: e.clientY - caixa.top,
      largura: caixa.width,
      ativo: false,
      alvo: null,
      timer: toque ? setTimeout(ativar, 300) : null,
      soltar: () => {
        window.removeEventListener("pointermove", aoMover);
        window.removeEventListener("pointerup", aoSoltar);
        window.removeEventListener("pointercancel", aoCancelar);
        window.removeEventListener("keydown", aoTecla);
        window.removeEventListener("touchmove", aoTocar);
        window.removeEventListener("contextmenu", aoMenu);
      },
    };
  };

  // desmontar no meio de um arraste nao deixa ouvintes na janela
  useEffect(() => () => arraste.current?.soltar(), []);

  const porColuna = useMemo(() => {
    const mapa = new Map<StatusAtivo, Linha[]>();
    for (const c of COLUNAS) mapa.set(c.status, []);
    for (const l of linhas) {
      // o "nao compareceu" de hoje fica em Agendado, onde o cartao estava
      if (naoCompareceu(l)) mapa.get("AGENDADO")?.push(l);
      else if (l.status !== "CANCELADO") mapa.get(l.status)?.push(l);
    }
    return mapa;
  }, [linhas]);

  // KPIs: so o recorte de hoje (6.9)
  const doDia = linhas.filter((l) => l.data === hoje && l.status !== "CANCELADO");
  const kpis = [
    { rotulo: "Entregas de hoje", valor: doDia.length },
    {
      rotulo: "Em andamento",
      valor: doDia.filter((l) => l.status === "PATIO" || l.status === "DESCARGA").length,
    },
    { rotulo: "Concluídas", valor: doDia.filter((l) => l.status === "CONCLUIDO").length },
    {
      rotulo: "Próximos dias",
      valor: linhas.filter((l) => l.data > hoje && l.status !== "CANCELADO").length,
    },
  ];

  const buscar = () => {
    const termo = busca.trim().toUpperCase();
    if (!termo) return;
    const achado = linhas.find((l) => l.protocolo.includes(termo));
    if (!achado) {
      setDestacado(null);
      setAviso({ tom: "erro", texto: "Nenhum agendamento encontrado com esse protocolo." });
      return;
    }
    setAviso(null);
    setDestacado(achado.id);
    cartoes.current.get(achado.id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const avisoPerfil = capacidades.admin
    ? "Acesso de administrador: controle total — mover, criar e cancelar qualquer agendamento, em qualquer coluna."
    : capacidades.portaria
        ? "Recebimento e portaria: check-in, descarga e conclusão."
        : "Recebimento: você move os cartões a partir de “Aguardando no pátio” — a coluna Agendado é movimentada pela Portaria.";

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-texto">
            Dashboard de recebimento
          </h1>
          <p className="text-sm text-texto-2 first-letter:uppercase">
            Fluxo de recebimento — {dataPorExtenso(hoje)}
          </p>
        </div>

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            buscar();
          }}
        >
          <div className="w-60">
            <Campo
              rotulo="Buscar por protocolo"
              value={busca}
              placeholder="IMK-..."
              onChange={(e) => setBusca(e.target.value.toUpperCase())}
            />
          </div>
          <Botao type="submit" variante="secundario">
            Buscar
          </Botao>
          {podeCriar ? (
            <Botao type="button" onClick={() => setManualAberto(true)}>
              + Novo agendamento
            </Botao>
          ) : null}
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.rotulo} className="rounded-lg border border-borda bg-superficie p-3 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
              {k.rotulo}
            </p>
            <p className="text-3xl font-bold text-texto tabular">{k.valor}</p>
          </div>
        ))}
      </div>

      <Aviso tom="info">{avisoPerfil}</Aviso>
      {aviso ? <Aviso tom={aviso.tom}>{aviso.texto}</Aviso> : null}

      <div
        ref={quadro}
        className="grid grid-cols-[repeat(4,minmax(260px,1fr))] gap-3 overflow-x-auto pb-2"
      >
        {colunas.map((c) => {
          const itens = porColuna.get(c.status) ?? [];
          const aceita = arrastando ? podeMover(capacidades, arrastando.status, c.status) : false;
          const sobre = alvo === c.status && arrastando?.status !== c.status;
          return (
            <section
              key={c.status}
              aria-label={c.rotulo}
              data-coluna={c.status}
              className={`flex min-h-[50vh] flex-col rounded-lg border bg-superficie-2 transition ${
                aceita ? "border-marca-500 bg-marca-tenue" : "border-borda"
              } ${sobre ? (aceita ? "ring-3 ring-marca-500" : "ring-3 ring-erro-borda") : ""}`}
            >
              <header className="flex items-center justify-between border-b border-borda px-3 py-2">
                <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-texto-2">
                  <span className={`inline-block h-2.5 w-2.5 rounded-full ${CLASSE_STATUS[c.status]}`} />
                  {c.rotulo}
                </h2>
                <span className="rounded-full bg-superficie-4 px-2 text-xs font-bold text-texto tabular">
                  {itens.length}
                </span>
              </header>

              <div className="flex flex-1 flex-col gap-2 p-2">
                {itens.length === 0 ? (
                  <p className="py-6 text-center text-xs text-texto-fraco">Nenhum cartão.</p>
                ) : (
                  itens.map((l, i) => (
                    <Fragment key={l.id}>
                      {/* a lista vem ordenada por data: o primeiro futuro abre o bloco */}
                      {l.data > hoje && (i === 0 || itens[i - 1].data <= hoje) ? (
                        <p className="mt-2 border-t border-borda pt-2 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                          Próximos dias
                        </p>
                      ) : null}
                      <Cartao
                        linha={l}
                        hoje={hoje}
                        capacidades={capacidades}
                        destacado={destacado === l.id}
                        desabilitado={pendente}
                        emArraste={arrastando?.id === l.id}
                        registrar={(el) => {
                          if (el) cartoes.current.set(l.id, el);
                          else cartoes.current.delete(l.id);
                        }}
                        onPressionar={(e) => pressionar(e, l)}
                        onMover={(para) => mover(l, para)}
                        onDetalhe={() => setDetalhe(l)}
                        onCancelar={() => {
                          setMotivo("");
                          setCancelando(l);
                        }}
                      />
                    </Fragment>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-texto-suave">
        <p className="flex items-center gap-2">
          <span className="amostra-pendencia inline-block h-3 w-3 rounded-sm" />
          Veículo de dia anterior que ainda está no pátio ou na doca.
        </p>
        <p className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-sm border border-dashed border-erro-borda bg-erro-tenue" />
          Não fez check-in até o fim da tolerância: cancelado como “não compareceu”.
        </p>
        <p>Arraste o cartão para outra coluna (no tablet, toque e segure).</p>
      </div>

      {arrastando && ponteiro && arraste.current ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 rotate-2 rounded-md border border-marca-500 bg-superficie p-2.5 text-sm shadow-lg"
          style={{
            left: ponteiro.x - arraste.current.dx,
            top: ponteiro.y - arraste.current.dy,
            width: arraste.current.largura,
          }}
        >
          <span className="font-mono text-xs font-bold text-marca-contraste">
            {arrastando.protocolo}
          </span>
          <span className="mt-1 block font-semibold leading-tight text-texto">
            {arrastando.fornecedor_nome}
          </span>
          <span className="mt-1 block text-xs text-texto-2">
            {alvo && alvo !== arrastando.status
              ? podeMover(capacidades, arrastando.status, alvo)
                ? `Soltar em: ${ROTULO_STATUS[alvo]}`
                : "Seu perfil não pode mover para esta coluna"
              : `${ROTULO_STATUS[arrastando.status]} · ${horaCurta(arrastando.hora)}`}
          </span>
        </div>
      ) : null}

      <ModalAgendamentoManual
        aberto={manualAberto}
        parametros={parametros}
        onFechar={() => setManualAberto(false)}
        onCriado={(protocolo, status) => {
          setManualAberto(false);
          setAviso({
            tom: "sucesso",
            texto:
              status === "PATIO"
                ? `Agendamento ${protocolo} criado já com check-in.`
                : `Agendamento ${protocolo} criado.`,
          });
          void recarregar();
        }}
      />

      <Modal
        aberto={detalhe !== null}
        titulo={detalhe ? `Protocolo ${detalhe.protocolo}` : ""}
        onFechar={() => setDetalhe(null)}
        largura="max-w-xl"
      >
        {detalhe ? <Detalhe linha={detalhe} /> : null}
      </Modal>

      <Modal
        aberto={cancelando !== null}
        titulo="Cancelar agendamento"
        onFechar={() => setCancelando(null)}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setCancelando(null)}>
              Voltar
            </Botao>
            <Botao
              variante="perigo"
              onClick={() => {
                const alvo = cancelando;
                setCancelando(null);
                if (alvo) {
                  executar(
                    () => cancelarRecebimento(alvo.id, motivo),
                    `Agendamento ${alvo.protocolo} cancelado.`,
                  );
                }
              }}
            >
              Cancelar agendamento
            </Botao>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-texto-2">
            Cancelar o agendamento {cancelando?.protocolo} ({cancelando?.fornecedor_nome})? Ele sai do
            quadro e libera a vaga na doca. O histórico continua nos relatórios.
          </p>
          <Campo
            rotulo="Motivo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value.toUpperCase())}
            placeholder="Ex.: REMARCADO A PEDIDO DO FORNECEDOR"
          />
        </div>
      </Modal>
    </main>
  );
}

function Cartao({
  linha: l,
  hoje,
  capacidades,
  destacado,
  desabilitado,
  emArraste,
  registrar,
  onPressionar,
  onMover,
  onDetalhe,
  onCancelar,
}: {
  linha: Linha;
  hoje: string;
  capacidades: Capacidades;
  destacado: boolean;
  desabilitado: boolean;
  emArraste: boolean;
  registrar: (el: HTMLElement | null) => void;
  onPressionar: (e: React.PointerEvent<HTMLElement>) => void;
  onMover: (para: StatusAtivo) => void;
  onDetalhe: () => void;
  onCancelar: () => void;
}) {
  // ja cancelado pela expiracao: so leitura, o banco recusa mover
  const faltou = naoCompareceu(l);
  const proximo = faltou ? null : proximoStatus(l.status);
  const anterior = faltou ? null : anteriorStatus(l.status);
  const avancar = proximo && podeMover(capacidades, l.status, proximo) ? proximo : null;
  const voltar = anterior && podeMover(capacidades, l.status, anterior) ? anterior : null;
  const podeCancelar = capacidades.admin && !faltou;
  // todo cartao ativo arrasta; soltar onde o perfil nao pode explica o motivo,
  // em vez de o cartao simplesmente nao se mexer
  const arrastavel = !faltou && !desabilitado;
  const antigo = pendenciaDeDiaAnterior(l, hoje);

  return (
    <article
      ref={registrar}
      onPointerDown={onPressionar}
      className={`select-none rounded-md border p-2.5 text-sm shadow-sm transition [-webkit-touch-callout:none] ${emArraste ? "opacity-40" : ""} ${
        faltou
          ? "border-dashed border-erro-borda bg-erro-tenue"
          : antigo
            ? "linha-pendencia border-atencao-borda"
            : "border-borda bg-superficie"
      } ${destacado ? "ring-3 ring-marca-500" : ""} ${arrastavel ? "cursor-grab" : ""}`}
    >
      <button
        type="button"
        onClick={onDetalhe}
        className="block w-full text-left"
        title="Ver detalhes"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-bold text-marca-contraste">{l.protocolo}</span>
          <span className="text-xs font-bold tabular">
            {l.data !== hoje ? `${dataCurta(l.data)} ` : ""}
            {horaCurta(l.hora)}
          </span>
        </span>
        <span className="mt-1 block font-semibold leading-tight">{l.fornecedor_nome}</span>
        <span className="block text-xs opacity-80">
          {l.carro_proprio ? "Carro próprio" : l.transportadora_nome || "—"}
        </span>
        <span className="mt-1 block text-xs opacity-80">
          {l.veiculo} · {l.volumes} vol. · {l.ajudantes} {l.ajudantes === 1 ? "ajudante" : "ajudantes"}
          {l.placa ? ` · ${l.placa}` : ""}
        </span>
        {l.numero_pedido || l.nota_fiscal ? (
          <span className="block text-xs opacity-80">
            {l.numero_pedido ? `Pedido ${l.numero_pedido}` : ""}
            {l.numero_pedido && l.nota_fiscal ? " · " : ""}
            {l.nota_fiscal ? `NF ${l.nota_fiscal}` : ""}
          </span>
        ) : null}
        {faltou ? (
          <span className="mt-1 mr-1 inline-block rounded border border-erro-borda px-1.5 py-0.5 text-[10px] font-bold uppercase text-erro-texto">
            Não compareceu
          </span>
        ) : null}
        {l.origem === "MANUAL" ? (
          <span className="mt-1 inline-block rounded bg-superficie-4 px-1.5 py-0.5 text-[10px] font-bold uppercase text-texto-2">
            Manual
          </span>
        ) : null}
      </button>

      {avancar || voltar || podeCancelar ? (
        <div
          data-sem-arraste
          className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-borda pt-2"
        >
          {avancar ? (
            <Botao
              tamanho="pequeno"
              variante={avancar === "CONCLUIDO" ? "sucesso" : "primario"}
              disabled={desabilitado}
              onClick={() => onMover(avancar)}
            >
              {ROTULO_AVANCO[avancar]} →
            </Botao>
          ) : null}
          {voltar ? (
            <Botao
              tamanho="pequeno"
              variante="fantasma"
              disabled={desabilitado}
              title={`Voltar para ${ROTULO_STATUS[voltar]}`}
              onClick={() => onMover(voltar)}
            >
              ↩ Voltar
            </Botao>
          ) : null}
          {podeCancelar ? (
            <Botao
              tamanho="pequeno"
              variante="fantasma"
              className="ml-auto text-erro-texto"
              disabled={desabilitado}
              title="Cancelar agendamento"
              aria-label={`Cancelar ${l.protocolo}`}
              onClick={onCancelar}
            >
              🗑
            </Botao>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function Detalhe({ linha: l }: { linha: Linha }) {
  const itens: Array<[string, string]> = [
    ["Status", naoCompareceu(l) ? "Cancelado — não compareceu" : ROTULO_STATUS[l.status]],
    ["Origem", l.origem === "PORTAL" ? "Portal do fornecedor" : "Manual"],
    ["Fornecedor", l.fornecedor_nome],
    ["CNPJ do fornecedor", formatarCnpj(l.fornecedor_cnpj)],
    ["Transportadora", l.carro_proprio ? "Carro próprio" : l.transportadora_nome || "—"],
    ["CNPJ da transportadora", l.carro_proprio ? "—" : formatarCnpj(l.transportadora_cnpj)],
    ["Motorista", l.motorista_nome || "—"],
    ["Telefone", l.motorista_telefone || "—"],
    ["Veículo", `${l.veiculo}${l.placa ? ` · ${l.placa}` : ""}`],
    ["Volumes", String(l.volumes)],
    ["Ajudantes exigidos", String(l.ajudantes)],
    ["Data e horário", `${dataCurta(l.data)} ${horaCurta(l.hora)}`],
    ["Número do pedido", l.numero_pedido || "—"],
    ["Nota fiscal", l.nota_fiscal || "—"],
    ["Criado por", `${l.criado_por_login ?? "—"} em ${formatarDataHora(l.criado_em)}`],
    ["Chegada", formatarDataHora(l.chegada_em)],
    ["Início da descarga", formatarDataHora(l.inicio_descarga_em)],
    ["Conclusão", formatarDataHora(l.concluido_em)],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      {itens.map(([k, v]) => (
        <div key={k}>
          <dt className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">{k}</dt>
          <dd className="text-texto">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
