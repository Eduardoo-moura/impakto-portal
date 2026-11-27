"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const CLASSE_LINK =
  "relative flex shrink-0 items-center whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors";

/**
 * Aba do controle segmentado da BarraSuperior: vive dentro do trilho que a
 * barra desenha em volta. Ativa quando a rota e exatamente a da aba.
 */
export function AbaPilula({
  href,
  rotulo,
  contador,
}: {
  href: string;
  rotulo: string;
  /** Badge azul com o que esta em aberto; zero ou ausente nao mostra nada. */
  contador?: number;
}) {
  const ativo = usePathname() === href;

  return (
    <Link
      href={href}
      aria-current={ativo ? "page" : undefined}
      className={`${CLASSE_LINK} ${
        ativo
          ? "bg-destaque font-bold text-destaque-texto"
          : // No escuro a aba inativa e branca, com !important e cor literal:
            // houve relato de texto preto no navegador do usuario mesmo com o
            // token certo - algo de fora (extensao/modo escuro do navegador)
            // pintava por cima.
            "font-medium text-pilula-texto hover:bg-pilula-hover hover:text-texto dark:text-[#ffffff]!"
      }`}
    >
      {rotulo}
      {contador && contador > 0 ? (
        <span
          title={`${contador} em aberto`}
          className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-contador px-1.5 text-[11px] font-bold leading-none text-white tabular"
        >
          {contador > 99 ? "99+" : contador}
        </span>
      ) : null}
    </Link>
  );
}
