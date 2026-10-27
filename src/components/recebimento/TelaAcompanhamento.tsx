"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { acompanharProtocolo, type Acompanhamento } from "@/lib/recebimento/acoes";
import { ETAPAS, INTERVALO_ACOMPANHAMENTO_MS, ORDEM_STATUS } from "@/lib/recebimento/constantes";
import { dataPorExtenso } from "@/lib/recebimento/regras";
import { formatarHora } from "@/lib/portaria/datas";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Selo } from "@/components/agendamento/InicioAgendamento";

const CARIMBO: Record<string, keyof Acompanhamento | null> = {
  AGENDADO: null,
  PATIO: "chegada_em",
  DESCARGA: "inicio_descarga_em",
  CONCLUIDO: "concluido_em",
};

/**
 * "Acompanhar processo" do prototipo (acompanhamento.html): primeiro o cartao
 * de entrada com o protocolo; depois a linha do tempo de 4 etapas, ao vivo
 * (ACO-02/03). Sem Realtime para quem nao tem login: a consulta se repete a
 * cada poucos segundos enquanto a entrega estiver em andamento.
 */
export function TelaAcompanhamento({
  protocoloInicial,
  inicial,
  rota = "/acompanhar",
  hrefNovo = "/login?tipo=fornecedor",
  sugestoes = [],
}: {
  protocoloInicial: string;
  inicial: Acompanhamento | null;
  /** Pagina onde a tela esta: a publica ou a aba do portal do fornecedor. */
  rota?: string;
  /** Destino do "Novo agendamento" do aviso de cancelado. */
  hrefNovo?: string;
  /** Atalhos para os protocolos em aberto (portal do fornecedor). */
  sugestoes?: Array<{ protocolo: string; rotulo: string }>;
}) {
  const [protocolo, setProtocolo] = useState(protocoloInicial.toUpperCase());
  const [atual, setAtual] = useState<Acompanhamento | null>(inicial);
  const [naoAchado, setNaoAchado] = useState(!!protocoloInicial && !inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [sincronizado, setSincronizado] = useState<Date | null>(inicial ? new Date() : null);
  const [mudou, setMudou] = useState<string | null>(null);
  const anterior = useRef<string | null>(inicial?.status ?? null);

  const consultar = async (p: string, silencioso = false) => {
    if (!silencioso) setConsultando(true);
    const r = await acompanharProtocolo(p).finally(() => setConsultando(false));
    if (!r.ok) {
      if (!silencioso) setErro(r.erro ?? "Não foi possível consultar.");
      return;
    }
    setErro(null);
    setSincronizado(new Date());
    if (!r.dados) {
      setAtual(null);
      setNaoAchado(true);
      return;
    }
    setNaoAchado(false);
    if (anterior.current && anterior.current !== r.dados.status) setMudou(r.dados.status);
    anterior.current = r.dados.status;
    setAtual(r.dados);
  };

  // repete so enquanto ha o que mudar
  const ativo = atual && atual.status !== "CONCLUIDO" && atual.status !== "CANCELADO";
  useEffect(() => {
    if (!ativo || !atual) return;
    const t = setInterval(() => void consultar(atual.protocolo, true), INTERVALO_ACOMPANHAMENTO_MS);
    return () => clearInterval(t);
  }, [ativo, atual?.protocolo]); // eslint-disable-line react-hooks/exhaustive-deps

  // o destaque da etapa que acabou de mudar some sozinho
  useEffect(() => {
    if (!mudou) return;
    const t = setTimeout(() => setMudou(null), 6000);
    return () => clearTimeout(t);
  }, [mudou]);

  const buscar = (valor: string = protocolo) => {
    const p = valor.trim().toUpperCase();
    if (!p) return;
    setProtocolo(p);
    anterior.current = null;
    setMudou(null);
    // a URL guarda o protocolo: da para mandar o link para o motorista
    window.history.replaceState(null, "", `${rota}?protocolo=${encodeURIComponent(p)}`);
    void consultar(p);
  };

  const voltar = () => {
    setAtual(null);
    setNaoAchado(false);
    setErro(null);
    anterior.current = null;
    window.history.replaceState(null, "", rota);
  };

  // ---------------------------------------------------------------------
  // Cartao de entrada (o "gate" do prototipo)
  // ---------------------------------------------------------------------
  if (!atual) {
    return (
      <section id="acompanhar" className="flex justify-center py-6">
        <div className="w-full max-w-[420px] rounded-2xl border border-borda bg-superficie px-8 py-10 text-center shadow-lg">
          <span className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-marca-900 text-destaque">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="4" y="10" width="16" height="10" rx="2" />
              <path d="M8 10V7a4 4 0 018 0v3" />
            </svg>
          </span>
          <h1 className="text-[22px] font-bold text-texto">Acompanhar entrega</h1>
          <p className="mt-2.5 text-[14.5px] leading-relaxed text-texto-2">
            Informe o número de protocolo recebido na confirmação do agendamento para ver o status da
            entrega ao vivo.
          </p>

          <form
            className="mt-6 flex flex-col gap-3.5 text-left"
            onSubmit={(e) => {
              e.preventDefault();
              buscar();
            }}
          >
            <Campo
              rotulo="Número do protocolo"
              value={protocolo}
              autoFocus
              placeholder="Ex.: IMK-20261026-4127"
              onChange={(e) => setProtocolo(e.target.value.toUpperCase())}
            />
            <button
              type="submit"
              disabled={consultando}
              className="w-full rounded-md bg-marca-900 px-5 py-3 text-base font-semibold text-white transition hover:bg-marca-700 disabled:opacity-60"
            >
              {consultando ? "Consultando..." : "Acompanhar"}
            </button>
            {erro || naoAchado ? (
              <p className="rounded-md border border-erro-borda bg-erro-tenue px-3.5 py-2.5 text-[13px] text-erro-texto">
                {erro ?? "Protocolo não encontrado. Confira o número recebido na confirmação do agendamento."}
              </p>
            ) : null}
          </form>

          {sugestoes.length > 0 ? (
            <div className="mt-6 text-left">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-texto-suave">
                Seus agendamentos em aberto
              </p>
              <div className="flex flex-col gap-1.5">
                {sugestoes.map((s) => (
                  <button
                    key={s.protocolo}
                    type="button"
                    onClick={() => buscar(s.protocolo)}
                    className="flex items-center justify-between gap-2 rounded-md border border-borda bg-superficie-2 px-3 py-2 text-left text-sm hover:border-marca-500 hover:bg-marca-tenue"
                  >
                    <span className="font-mono text-xs font-bold text-marca-contraste">{s.protocolo}</span>
                    <span className="text-xs text-texto-2 first-letter:uppercase">{s.rotulo}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <p className="mt-5 rounded-md bg-superficie-2 px-3.5 py-2.5 text-[12.5px] text-texto-suave">
            O acompanhamento é feito apenas pelo número de protocolo, sem necessidade de login.
          </p>
        </div>
      </section>
    );
  }

  // ---------------------------------------------------------------------
  // Linha do tempo ao vivo
  // ---------------------------------------------------------------------
  const ordem = ORDEM_STATUS[atual.status];
  const cancelado = atual.status === "CANCELADO";

  return (
    <section id="acompanhar" className="py-4">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Selo>Acompanhamento ao vivo</Selo>
          <h2 className="mt-3 text-2xl font-bold text-texto">Protocolo {atual.protocolo}</h2>
          <p className="mt-2 text-texto-2">
            {atual.fornecedor} · {atual.veiculo} · {atual.volumes} volumes · {atual.ajudantes}{" "}
            {atual.ajudantes === 1 ? "ajudante exigido" : "ajudantes exigidos"}
          </p>
          <p className="text-sm text-texto-2 first-letter:uppercase">
            {dataPorExtenso(atual.data)} às {atual.hora}
          </p>
        </div>
        <div className="text-right">
          {ativo ? (
            <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-ok-texto">
              <i className="h-2 w-2 animate-pulse rounded-full bg-ok-texto" aria-hidden />
              Atualizando ao vivo
            </span>
          ) : null}
          {sincronizado ? (
            <p className="mt-1 text-xs text-texto-suave">
              Última sincronização: {sincronizado.toLocaleTimeString("pt-BR")}
            </p>
          ) : null}
          <Botao tamanho="pequeno" variante="secundario" className="mt-2" onClick={voltar}>
            Outro protocolo
          </Botao>
        </div>
      </div>

      <div className="rounded-2xl border border-borda bg-superficie p-8 shadow-sm">
        {cancelado ? (
          // D-18: com o status gravado, o aviso aparece sempre, nao so quando
          // o protocolo some durante a sessao
          <div className="mb-5 flex items-center gap-3.5 rounded-lg border border-erro-borda bg-erro-tenue p-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-superficie text-erro-texto" aria-hidden>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M9 9l6 6M15 9l-6 6" />
              </svg>
            </span>
            <div>
              <h3 className="text-[15.5px] font-semibold text-erro-texto">
                {atual.motivo_cancelamento === "NAO COMPARECEU"
                  ? "Este agendamento foi cancelado automaticamente"
                  : "Este agendamento foi cancelado"}
              </h3>
              <p className="mt-1 text-[13.5px] text-texto-2">
                {atual.motivo_cancelamento === "NAO COMPARECEU"
                  ? "O horário marcado passou sem check-in na portaria. Será necessário fazer um novo agendamento."
                  : "Será necessário fazer um novo agendamento."}
              </p>
              <Link
                href={hrefNovo}
                className="mt-2.5 inline-block rounded-md bg-marca-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-marca-700"
              >
                Novo agendamento
              </Link>
            </div>
          </div>
        ) : null}

        <ol className={`flex flex-col ${cancelado ? "opacity-40 grayscale" : ""}`}>
          {ETAPAS.map((etapa, i) => {
            const feita = !cancelado && (i < ordem || (i === ordem && etapa.status === "CONCLUIDO"));
            const corrente = !cancelado && i === ordem && etapa.status !== "CONCLUIDO";
            const carimbo = CARIMBO[etapa.status];
            const quando = carimbo ? (atual[carimbo] as string | null) : null;
            const ultima = i === ETAPAS.length - 1;
            return (
              <li key={etapa.status} className="relative flex gap-4.5 pb-8 last:pb-0">
                {!ultima ? (
                  <span
                    aria-hidden
                    className={`absolute top-[38px] bottom-0 left-[17px] w-0.5 ${feita ? "bg-ok-borda" : "bg-borda"}`}
                  />
                ) : null}
                <span
                  className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold transition-shadow ${
                    feita
                      ? "border-ok-texto bg-ok-texto text-superficie"
                      : corrente
                        ? "border-marca-900 bg-marca-900 text-destaque ring-4 ring-marca-tenue-2"
                        : "border-borda bg-superficie-2 text-texto-suave"
                  } ${mudou === etapa.status ? "ring-8 ring-destaque/40" : ""}`}
                >
                  {feita ? "✓" : corrente ? "●" : i + 1}
                </span>
                <div className="pt-1">
                  <h4 className={`text-[15.5px] font-semibold ${feita || corrente ? "text-texto" : "text-texto-suave"}`}>
                    {etapa.titulo}
                  </h4>
                  {feita || corrente ? (
                    <p className="mt-1 text-[13px] text-texto-2">
                      {etapa.descricao({ hora: atual.hora, ajudantes: atual.ajudantes })}
                    </p>
                  ) : null}
                  {quando ? <p className="mt-1.5 text-xs text-texto-suave">{formatarHora(quando)}</p> : null}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <p className="mt-5 text-[13px] text-texto-suave">
        Este painel lê o mesmo fluxo de recebimento usado pela equipe da Impakto — assim que o status
        muda lá, ele muda aqui também.
      </p>
    </section>
  );
}
