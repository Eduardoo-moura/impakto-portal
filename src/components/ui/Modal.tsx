"use client";

import { useEffect, useRef } from "react";
import { Botao } from "./Botao";

export function Modal({
  aberto,
  titulo,
  onFechar,
  children,
  rodape,
  largura = "max-w-lg",
}: {
  aberto: boolean;
  titulo: string;
  onFechar: () => void;
  children: React.ReactNode;
  rodape?: React.ReactNode;
  largura?: string;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const corpo = useRef<HTMLDivElement>(null);

  // onFechar costuma ser uma arrow inline, recriada a cada render do pai. Se
  // entrasse nas dependencias do efeito abaixo, CADA TECLA digitada dentro do
  // modal reexecutaria o foco inicial. Guardar em ref quebra esse laco.
  const fechar = useRef(onFechar);
  useEffect(() => {
    fechar.current = onFechar;
  });

  useEffect(() => {
    if (!aberto) return;

    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar.current();
    };
    document.addEventListener("keydown", aoTeclar);

    // Foco no primeiro campo do CORPO - o porteiro nao usa mouse.
    // Nunca no "X" do cabecalho: ele vem antes no DOM, e com o foco nele um
    // Enter distraido fecharia a janela e perderia o que estava digitado.
    const primeiroCampo = corpo.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])',
    );
    // Sem campo (uma confirmacao, por exemplo), foco no botao do rodape, que
    // e sempre o conservador.
    const alvo =
      primeiroCampo ?? caixa.current?.querySelector<HTMLElement>("footer button");
    alvo?.focus();

    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aberto]);

  if (!aberto) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onFechar();
      }}
    >
      <div
        ref={caixa}
        className={`w-full ${largura} rounded-lg border border-borda bg-superficie shadow-xl`}
      >
        <header className="flex items-center justify-between border-b border-borda px-4 py-3">
          <h2 className="text-sm font-bold uppercase tracking-widest text-texto-2">{titulo}</h2>
          <Botao variante="fantasma" tamanho="pequeno" onClick={onFechar} aria-label="Fechar">
            ✕
          </Botao>
        </header>
        <div ref={corpo} className="px-4 py-4">
          {children}
        </div>
        {rodape ? (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-borda bg-superficie-2 px-4 py-3">
            {rodape}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Confirmacao. Substitui os MessageBox Sim/Nao do desktop, com o botao
 * conservador como padrao (ex.: "Nao" na conferencia de documento).
 */
export function Confirmacao({
  aberto,
  titulo,
  mensagem,
  rotuloConfirmar = "CONFIRMAR",
  rotuloCancelar = "CANCELAR",
  perigo = false,
  onConfirmar,
  onCancelar,
}: {
  aberto: boolean;
  titulo: string;
  mensagem: React.ReactNode;
  rotuloConfirmar?: string;
  rotuloCancelar?: string;
  perigo?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  return (
    <Modal
      aberto={aberto}
      titulo={titulo}
      onFechar={onCancelar}
      largura="max-w-md"
      rodape={
        <>
          {/* botao padrao = o conservador, como no desktop. O Modal foca o
              primeiro do rodape sozinho quando nao ha campo no corpo. */}
          <Botao variante="secundario" onClick={onCancelar}>
            {rotuloCancelar}
          </Botao>
          <Botao variante={perigo ? "perigo" : "primario"} onClick={onConfirmar}>
            {rotuloConfirmar}
          </Botao>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-texto-2">{mensagem}</p>
    </Modal>
  );
}
