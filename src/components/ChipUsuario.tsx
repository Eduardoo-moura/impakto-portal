"use client";

import { useEffect, useRef, useState } from "react";
import { sair } from "@/lib/auth/acoes";
import { ModalApiRest, type PropsApiRest } from "@/components/admin/BotaoApiRest";
import { ModalTrocarTurno } from "@/components/portaria/TrocarTurno";

const CLASSE_ITEM =
  "flex w-full items-center px-3 py-2 text-left text-sm font-medium transition-colors";

/**
 * Chip do usuario na BarraSuperior: inicial, nome e nivel, com um menu para
 * Trocar usuario (so na portaria), API REST (so o administrador da
 * plataforma) e Sair.
 *
 * O nome continua a vista de proposito (vem do "USUARIO: <nome>" do desktop):
 * o porteiro precisa ver de relance em nome de quem o turno esta sendo
 * gravado. Abaixo de 1100px fica so a inicial.
 *
 * Os modais ficam FORA do menu suspenso: o menu fecha ao escolher o item, e
 * levaria o modal junto.
 */
export function ChipUsuario({
  usuario,
  nivel,
  apiRest = null,
  trocarUsuario = false,
}: {
  usuario: string;
  /** Nivel no modulo. Ausente no portal de quem nao e administrador: la cada
   *  setor pode ter um nivel diferente, e nenhum numero seria verdade. */
  nivel?: 1 | 2;
  /** So para o administrador da plataforma; null esconde o item do menu. */
  apiRest?: PropsApiRest | null;
  /** Troca de turno sem sair: so a portaria tem turno. */
  trocarUsuario?: boolean;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const [modal, setModal] = useState<"turno" | "api" | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuAberto) return;

    const aoClicar = (e: MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setMenuAberto(false);
    };
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuAberto(false);
        gatilho.current?.focus();
      }
    };
    document.addEventListener("mousedown", aoClicar);
    document.addEventListener("keydown", aoTeclar);

    // operado muito por teclado: abrir o menu ja poe o foco no primeiro item
    caixa.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();

    return () => {
      document.removeEventListener("mousedown", aoClicar);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [menuAberto]);

  const abrirModal = (qual: "turno" | "api") => {
    setMenuAberto(false);
    setModal(qual);
  };

  const inicial = usuario.trim().charAt(0) || "?";

  return (
    <div ref={caixa} className="relative">
      <button
        ref={gatilho}
        type="button"
        onClick={() => setMenuAberto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={menuAberto}
        title={nivel ? `${usuario} — nível ${nivel}` : usuario}
        className="flex h-8 items-center gap-2 rounded-full bg-controle py-1 pl-1 pr-2.5 text-sm transition-colors hover:bg-controle-hover"
      >
        <span
          aria-hidden="true"
          className="flex h-6 w-6 items-center justify-center rounded-full bg-contador text-xs font-bold text-white"
        >
          {inicial}
        </span>
        <span className="hidden max-w-[16rem] truncate font-bold text-texto min-[1100px]:inline">
          {usuario}
        </span>
        {nivel ? <span className="text-xs font-semibold text-contador">Nv {nivel}</span> : null}
        <span aria-hidden="true" className="text-xs text-texto-suave">
          ▾
        </span>
      </button>

      {menuAberto ? (
        <div
          role="menu"
          aria-label="Usuário"
          className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-lg border border-borda bg-superficie py-1 shadow-lg"
        >
          {trocarUsuario ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => abrirModal("turno")}
              className={`${CLASSE_ITEM} text-texto hover:bg-superficie-3 focus-visible:bg-superficie-3`}
            >
              Trocar usuário
            </button>
          ) : null}

          {/* Integracao com sistema externo e decisao centralizada: so o
              administrador da plataforma enxerga, e a acao revalida. */}
          {apiRest ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => abrirModal("api")}
              className={`${CLASSE_ITEM} text-texto hover:bg-superficie-3 focus-visible:bg-superficie-3`}
            >
              API REST
            </button>
          ) : null}

          <form
            action={sair}
            className={trocarUsuario || apiRest ? "mt-1 border-t border-borda pt-1" : undefined}
          >
            <button
              type="submit"
              role="menuitem"
              className={`${CLASSE_ITEM} text-erro-texto hover:bg-erro-tenue focus-visible:bg-erro-tenue`}
            >
              Sair
            </button>
          </form>
        </div>
      ) : null}

      {/* Troca de turno vale para todos os niveis: quem mais troca e o
          nivel 2, que sequer enxerga o menu de nivel 1. */}
      {trocarUsuario ? (
        <ModalTrocarTurno aberto={modal === "turno"} onFechar={() => setModal(null)} />
      ) : null}
      {apiRest ? (
        <ModalApiRest {...apiRest} aberto={modal === "api"} onFechar={() => setModal(null)} />
      ) : null}
    </div>
  );
}
