"use client";

import { useEffect, useState } from "react";

export type Tema = "claro" | "escuro";

const CHAVE = "impakto:tema";

/**
 * Script injetado no <head>, antes de qualquer pintura. Sem ele a tela pisca
 * branca antes de virar escura - e no turno da madrugada isso ofusca.
 * Fica como string porque precisa rodar sincronamente, antes do React.
 *
 * Sem escolha guardada, parte da preferencia do aparelho. Isso nao e um "modo
 * automatico": e so o estado inicial. O primeiro clique vira decisao explicita
 * e passa a valer sempre.
 */
export const SCRIPT_TEMA = `(function(){try{
var t=localStorage.getItem('${CHAVE}');
var escuro = t ? t==='escuro' : matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.classList.toggle('dark', escuro);
}catch(e){}})();`;

function aplicar(tema: Tema) {
  document.documentElement.classList.toggle("dark", tema === "escuro");
}

function guardarEAplicar(tema: Tema) {
  try {
    localStorage.setItem(CHAVE, tema);
  } catch {
    /* navegador sem storage: o tema vale so nesta sessao */
  }
  aplicar(tema);
}

const OPCOES: { valor: Tema; titulo: string; icone: React.ReactNode }[] = [
  {
    valor: "claro",
    titulo: "Tema claro",
    icone: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  {
    valor: "escuro",
    titulo: "Tema escuro",
    icone: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  },
];

/** Alternador de tema: dois icones, claro e escuro. */
export function AlternarTema() {
  const [tema, setTema] = useState<Tema>("claro");
  const [montado, setMontado] = useState(false);

  useEffect(() => {
    const guardado = localStorage.getItem(CHAVE) as Tema | null;
    setTema(
      guardado ??
        (window.matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro"),
    );
    setMontado(true);
  }, []);

  const escolher = (novo: Tema) => {
    setTema(novo);
    guardarEAplicar(novo);
  };

  return (
    <div
      role="group"
      aria-label="Tema da tela"
      className="flex items-center gap-0.5 rounded-md border border-borda-forte bg-superficie p-0.5"
    >
      {OPCOES.map((o) => {
        const ativo = montado && tema === o.valor;
        return (
          <button
            key={o.valor}
            type="button"
            onClick={() => escolher(o.valor)}
            title={o.titulo}
            aria-label={o.titulo}
            aria-pressed={ativo}
            className={`flex items-center justify-center rounded p-1.5 transition-colors ${
              ativo
                ? "bg-marca-600 text-white"
                : "text-texto-suave hover:bg-superficie-3"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.7}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              {o.icone}
            </svg>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Botao quadrado da barra da portaria: mostra o tema ATUAL (lua no escuro, sol
 * no claro) e alterna ao clicar. O icone e escolhido por CSS a partir da
 * classe que o SCRIPT_TEMA ja pos no <html> - assim ele vem certo na primeira
 * pintura, sem esperar o React montar.
 */
export function BotaoTemaQuadrado() {
  const alternar = () =>
    guardarEAplicar(document.documentElement.classList.contains("dark") ? "claro" : "escuro");

  const icone = (o: (typeof OPCOES)[number], classe: string) => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`h-4 w-4 ${classe}`}
      aria-hidden="true"
    >
      {o.icone}
    </svg>
  );

  return (
    <button
      type="button"
      onClick={alternar}
      title="Alternar tema claro/escuro"
      aria-label="Alternar tema claro/escuro"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-controle text-texto-2 transition-colors hover:bg-controle-hover hover:text-texto"
    >
      {icone(OPCOES[0], "dark:hidden")}
      {icone(OPCOES[1], "hidden dark:block")}
    </button>
  );
}

/**
 * Um botao so, que alterna claro e escuro - para telas com pouco espaco.
 * Mostra o icone do tema para onde vai. O tema atual vem da classe que o
 * SCRIPT_TEMA ja pos no <html>; antes de montar, o botao fica sem icone.
 */
export function BotaoTema() {
  const [tema, setTema] = useState<Tema | null>(null);

  useEffect(() => {
    setTema(document.documentElement.classList.contains("dark") ? "escuro" : "claro");
  }, []);

  const destino = OPCOES.find((o) => o.valor !== (tema ?? "claro"))!;
  const titulo = `Mudar para ${destino.titulo.toLowerCase()}`;

  return (
    <div className="flex items-center rounded-md border border-borda-forte bg-superficie p-0.5">
      <button
        type="button"
        onClick={() => {
          setTema(destino.valor);
          guardarEAplicar(destino.valor);
        }}
        disabled={!tema}
        title={titulo}
        aria-label={titulo}
        className="flex items-center justify-center rounded p-1.5 text-texto-suave transition-colors hover:bg-superficie-3"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
          aria-hidden="true"
        >
          {tema ? destino.icone : null}
        </svg>
      </button>
    </div>
  );
}
