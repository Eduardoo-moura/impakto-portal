"use client";

import { useState } from "react";

/**
 * Marca da IMPAKTO, com uma arte para cada tema.
 *
 *   public/impakto-logo.webp         - tema claro
 *   public/impakto-logo-escuro.webp  - tema escuro (letras com contorno branco)
 *
 * A troca e por CSS (`dark:hidden` / `hidden dark:block`), nao por JavaScript:
 * assim a arte certa ja vem na primeira pintura, sem piscar. Em troca, o
 * componente nao sabe qual tema esta ativo - por isso o tratamento de falha
 * abaixo tambem e resolvido por classe, nunca por condicao em JS.
 *
 * Se a arte escura nao existir, o tema escuro cai na arte clara sobre placa
 * branca, que e legivel. Se nenhuma das duas existir, aparece `alternativa` em
 * vez do icone de imagem quebrada: marca ausente e problema de conteudo; tela
 * quebrada e problema do sistema, e os dois nao precisam andar juntos.
 *
 * Por que `<img>` e nao `next/image`: os arquivos sao servidos de /public e nao
 * importados estaticamente, entao o Next nao conhece as dimensoes em tempo de
 * build. Com `<img>` a altura manda e a largura segue a proporcao do arquivo.
 */
const CLARA = "/impakto-logo.webp";
const ESCURA = "/impakto-logo-escuro.webp";

export function Logo({
  className = "h-7",
  alt = "IMPAKTO",
  /** O que mostrar se nenhuma das artes existir. */
  alternativa = null,
}: {
  className?: string;
  alt?: string;
  alternativa?: React.ReactNode;
}) {
  const [claraFalhou, setClaraFalhou] = useState(false);
  const [escuraFalhou, setEscuraFalhou] = useState(false);

  if (claraFalhou && escuraFalhou) return <>{alternativa}</>;

  const estilo = `${className} w-auto object-contain`;

  return (
    <>
      {/* tema claro */}
      {!claraFalhou ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={CLARA}
          alt={alt}
          onError={() => setClaraFalhou(true)}
          className={`${estilo} dark:hidden`}
        />
      ) : null}

      {/* tema escuro */}
      {!escuraFalhou ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ESCURA}
          alt={alt}
          onError={() => setEscuraFalhou(true)}
          className={`${estilo} hidden dark:block`}
        />
      ) : (
        // sem a arte escura: a clara sobre placa branca, so no tema escuro
        <span className="hidden items-center rounded bg-white px-1.5 py-0.5 dark:inline-flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={CLARA} alt={alt} className={estilo} />
        </span>
      )}
    </>
  );
}
