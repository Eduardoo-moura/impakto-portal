"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import { AuroraBackground } from "@/components/ui/aurora-background";
import GatewayFlow from "@/components/ui/gateway-flow";

type Fundo = "fluxo" | "aurora";

const CHAVE = "impakto:fundo-login";

type EstadoFundo = { fundo: Fundo; montado: boolean; escolher: (novo: Fundo) => void };

const ContextoFundo = createContext<EstadoFundo | null>(null);

function lerFundo(): Fundo {
  return localStorage.getItem(CHAVE) === "aurora" ? "aurora" : "fluxo";
}

/**
 * Fundo animado so da tela de login: o fluxo (curvas convergindo para o
 * centro) ou a aurora. Vem no fluxo; a escolha fica guardada para as
 * proximas visitas. Os dois respeitam o "reduzir movimento" do sistema.
 *
 * Antes de montar nenhuma camada aparece: assim quem escolheu a aurora nao ve
 * o fluxo piscar enquanto o localStorage ainda nao foi lido.
 */
export function FundoLogin({ children }: { children: React.ReactNode }) {
  const [fundo, setFundo] = useState<Fundo>("fluxo");
  const [montado, setMontado] = useState(false);

  useEffect(() => {
    try {
      setFundo(lerFundo());
    } catch {
      /* navegador sem storage: fica o padrao */
    }
    setMontado(true);
  }, []);

  const escolher = (novo: Fundo) => {
    setFundo(novo);
    try {
      localStorage.setItem(CHAVE, novo);
    } catch {
      /* navegador sem storage: a escolha vale so nesta sessao */
    }
  };

  return (
    <ContextoFundo.Provider value={{ fundo, montado, escolher }}>
      <MotionConfig reducedMotion="user">
        <AuroraBackground showAurora={montado && fundo === "aurora"} className="p-4">
          {montado && fundo === "fluxo" ? (
            <GatewayFlow className="absolute inset-0 transition-opacity duration-700 starting:opacity-0" />
          ) : null}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.6, ease: "easeInOut" }}
            className="relative flex w-full justify-center"
          >
            {children}
          </motion.div>
        </AuroraBackground>
      </MotionConfig>
    </ContextoFundo.Provider>
  );
}

const OPCOES: { valor: Fundo; titulo: string; icone: React.ReactNode }[] = [
  {
    valor: "fluxo",
    titulo: "Fundo fluxo",
    icone: (
      <>
        <path d="M3 5c6 0 6 7 9 7M3 19c6 0 6-7 9-7M21 5c-6 0-6 7-9 7M21 19c-6 0-6-7-9-7" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),
  },
  {
    valor: "aurora",
    titulo: "Fundo aurora",
    icone: (
      <>
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
        <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
      </>
    ),
  },
];

/**
 * Um botao so, que alterna fluxo e aurora. Mesmo visual do BotaoTema: mostra
 * o icone do fundo para onde vai.
 */
export function AlternarFundo() {
  const estado = useContext(ContextoFundo);
  if (!estado) return null;

  const { fundo, montado, escolher } = estado;
  const destino = OPCOES.find((o) => o.valor !== fundo)!;
  const titulo = `Mudar para ${destino.titulo.toLowerCase()}`;

  return (
    <div className="flex items-center rounded-md border border-borda-forte bg-superficie p-0.5">
      <button
        type="button"
        onClick={() => escolher(destino.valor)}
        disabled={!montado}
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
          {montado ? destino.icone : null}
        </svg>
      </button>
    </div>
  );
}
