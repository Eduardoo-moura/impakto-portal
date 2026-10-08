/**
 * Fundo animado escolhido na tela de login (fluxo ou aurora). A barra do
 * sistema le a mesma escolha: quem escolheu a aurora no login nao entra e da
 * de cara com o fluxo.
 *
 * Fica no navegador, como o tema - e preferencia de quem usa a maquina.
 */
export type Fundo = "fluxo" | "aurora";

export const CHAVE_FUNDO = "impakto:fundo-login";

/** Sem escolha guardada (ou sem storage), o padrao e o fluxo. */
export function lerFundo(): Fundo {
  try {
    return localStorage.getItem(CHAVE_FUNDO) === "aurora" ? "aurora" : "fluxo";
  } catch {
    return "fluxo";
  }
}
