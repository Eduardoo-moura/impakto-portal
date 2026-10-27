import Link from "next/link";
import { GUIA_OBRIGATORIO, GUIA_PROIBIDO, WHATSAPP_RECEBIMENTO, MENSAGEM_WHATSAPP } from "@/lib/recebimento/constantes";
import type { ResumoRegras } from "@/lib/recebimento/regras";

/** Selo pequeno acima dos titulos ("eyebrow" do prototipo). */
export function Selo({ children, claro = false }: { children: React.ReactNode; claro?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] ${
        claro
          ? "border-white/30 bg-white/12 text-white"
          : "border-destaque/40 bg-destaque/15 text-marca-contraste"
      }`}
    >
      {children}
    </span>
  );
}

/** Faixa de recado no rodape das paginas (callout-strip do prototipo). */
export function FaixaRecado({ icone, children }: { icone: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 rounded-lg border border-borda bg-superficie-2 px-5 py-4">
      <span className="text-[22px]" aria-hidden>
        {icone}
      </span>
      <p className="text-sm leading-relaxed text-texto">{children}</p>
    </div>
  );
}

/** Link "pelo WhatsApp" do recado; sem numero configurado vira texto (D-29). */
export function LinkWhatsApp() {
  if (!WHATSAPP_RECEBIMENTO) return <>pelo WhatsApp</>;
  return (
    <a
      href={`https://wa.me/${WHATSAPP_RECEBIMENTO}?text=${encodeURIComponent(MENSAGEM_WHATSAPP.duvidas)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold underline"
    >
      pelo WhatsApp
    </a>
  );
}

const ICONES_EPI: Array<{ rotulo: string; d: string }> = [
  { rotulo: "Bota", d: "M6 3h5v6l3 2h5v6a4 4 0 01-4 4H8a4 4 0 01-4-4V9z" },
  { rotulo: "Camiseta", d: "M8 3l4 2 4-2 3 4-3 2v11H5V9L2 7l3-4z" },
  { rotulo: "Calça", d: "M6 3h12l1 8-4 10h-2l-1-9-1 9H9L5 11z" },
];

/**
 * Pagina inicial do Agendamento - a "Inicio" do prototipo (12.1 e 12.2):
 * chamada para agendar, chamada para acompanhar, aviso de antecedencia, guia
 * do visitante com o EPI e o recado das duvidas. So tokens do tema: o amarelo
 * e o `destaque` das abas e o azul-escuro e o `marca-900`.
 */
export function InicioAgendamento({
  regras,
  hrefAgendar,
  hrefAcompanhar,
  hrefDuvidas,
}: {
  regras: ResumoRegras;
  hrefAgendar: string;
  hrefAcompanhar: string;
  hrefDuvidas: string;
}) {
  return (
    <main>
      <section className="border-b border-borda bg-linear-to-b from-superficie-2 to-fundo">
        <div className="mx-auto w-full max-w-[1100px] px-4 py-12 sm:py-14">
          <Selo>Recebimento de mercadorias · Galpão Impakto</Selo>
          <h1 className="mt-4 text-[clamp(28px,4vw,42px)] font-bold leading-tight text-texto">
            Agende a entrega da sua carga
          </h1>
          <p className="mt-3.5 max-w-[640px] leading-relaxed text-texto-2">
            Esta página serve para uma coisa: marcar o horário de descarga da sua mercadoria no
            galpão da Impakto. Informe o veículo, escolha data e horário — o sistema já calcula
            quantos ajudantes da sua equipe (transportadora/fornecedor) você precisa trazer.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href={hrefAgendar}
              className="rounded-full bg-destaque px-6 py-3 text-sm font-bold text-destaque-texto shadow-md transition hover:brightness-105"
            >
              Agendar entrega
            </Link>
            <Link
              href={hrefAcompanhar}
              className="rounded-full border border-borda-forte bg-superficie px-6 py-3 text-sm font-semibold text-texto transition hover:border-marca-500 hover:text-marca-contraste"
            >
              Já agendei, quero acompanhar
            </Link>
          </div>
          <div className="mt-7 flex max-w-[560px] items-start gap-3 rounded-lg border border-borda bg-superficie/70 px-4 py-4">
            <span className="text-xl" aria-hidden>
              ⏱️
            </span>
            <p className="text-sm leading-relaxed text-texto-2">
              <strong className="text-atencao-texto">
                Agendamento exige {regras.antecedenciaHoras}h de antecedência.
              </strong>{" "}
              Esse prazo garante tempo para sua equipe se organizar com o número de ajudantes exigido
              para o seu horário de chegada — sem ele, a entrega pode ser remarcada.
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-7 px-4 py-14">
        <div className="flex flex-col items-stretch justify-between gap-6 rounded-2xl border border-borda bg-superficie px-7 py-6 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <span className="text-[22px]" aria-hidden>
              🔍
            </span>
            <div>
              <h3 className="text-[17px] font-semibold text-texto">Já agendou sua entrega?</h3>
              <p className="mt-1 text-sm text-texto-2">
                Informe o número de protocolo para acompanhar o status ao vivo.
              </p>
            </div>
          </div>
          <Link
            href={hrefAcompanhar}
            className="rounded-full bg-marca-900 px-6 py-3 text-center text-sm font-bold text-white shadow-md transition hover:bg-marca-700"
          >
            Acompanhar entrega
          </Link>
        </div>

        <div className="flex flex-col items-center gap-10 rounded-2xl bg-linear-to-br from-marca-900 to-marca-700 px-6 py-9 text-center text-white sm:flex-row sm:px-12 sm:py-12 sm:text-left">
          <div className="flex-1">
            <Selo claro>Guia do visitante</Selo>
            <h2 className="mt-3.5 text-[28px] font-bold leading-tight">
              EPI obrigatório para motorista e ajudante
            </h2>
            <p className="mt-3 leading-relaxed text-white/80">
              Por segurança de todos no galpão, o uso completo dos equipamentos abaixo é obrigatório
              durante toda a operação de carga e descarga.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-4">
            {ICONES_EPI.map((i) => (
              <div key={i.rotulo} className="flex flex-col items-center gap-2 text-sm font-semibold">
                <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-white/10 text-destaque">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                    <path d={i.d} />
                  </svg>
                </span>
                {i.rotulo}
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <ListaGuia titulo="✔ É obrigatório" itens={GUIA_OBRIGATORIO} marca="✓" tom="ok" />
          <ListaGuia titulo="✖ É proibido" itens={GUIA_PROIBIDO} marca="✕" tom="erro" />
        </div>

        <FaixaRecado icone="💬">
          Ficou alguma dúvida sobre o processo? Veja as{" "}
          <Link href={hrefDuvidas} className="font-semibold underline">
            perguntas frequentes
          </Link>{" "}
          ou fale com a equipe de agendamento <LinkWhatsApp />.
        </FaixaRecado>
      </div>
    </main>
  );
}

function ListaGuia({
  titulo,
  itens,
  marca,
  tom,
}: {
  titulo: string;
  itens: readonly string[];
  marca: string;
  tom: "ok" | "erro";
}) {
  const cor = tom === "ok" ? "text-ok-texto" : "text-erro-texto";
  const fundoMarca = tom === "ok" ? "bg-ok-tenue" : "bg-erro-tenue";
  return (
    <div className="rounded-2xl border border-borda bg-superficie px-6 py-6">
      <h3 className={`mb-4 text-base font-bold ${cor}`}>{titulo}</h3>
      <ul className="flex flex-col gap-3">
        {itens.map((t) => (
          <li key={t} className="flex items-start gap-2.5 text-sm leading-normal text-texto-2">
            <span
              className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${fundoMarca} ${cor}`}
              aria-hidden
            >
              {marca}
            </span>
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
