"use client";
import { cn } from "@/lib/utils";
import React, { ReactNode } from "react";

/*
 * Adaptado do Aceternity UI para o Tailwind v4:
 * - as cores vem das variaveis que o v4 ja publica (--color-blue-500...), sem
 *   o plugin addVariablesForColors do tailwind.config.js do v3;
 * - "after:dark:" virou "dark:after:" (no v4 as variantes leem da esquerda
 *   para a direita);
 * - fundo e texto usam os tokens do portal, para o tema escuro seguir o resto;
 * - showAurora liga e desliga a camada animada sem desmontar o conteudo.
 */

interface AuroraBackgroundProps extends React.HTMLProps<HTMLDivElement> {
  children: ReactNode;
  showRadialGradient?: boolean;
  /** Falso tira a camada animada (e o custo de GPU dela). */
  showAurora?: boolean;
}

export const AuroraBackground = ({
  className,
  children,
  showRadialGradient = true,
  showAurora = true,
  ...props
}: AuroraBackgroundProps) => {
  return (
    <main>
      <div
        className={cn(
          "relative flex min-h-dvh flex-col items-center justify-center bg-fundo text-texto",
          className,
        )}
        {...props}
      >
        {showAurora ? <CamadaAurora showRadialGradient={showRadialGradient} /> : null}
        {children}
      </div>
    </main>
  );
};

/**
 * So a camada animada da aurora, sem o <main> de tela inteira: o login a usa
 * por tras do formulario e a BarraSuperior por tras da barra. Quem a usa
 * precisa ser posicionado, e o conteudo por cima precisa de `relative`.
 *
 * O recorte (overflow-hidden) fica nesta camada, e nao em quem a usa: assim a
 * barra nao corta o menu suspenso do chip, que sai para baixo dela.
 * `className` vai na faixa animada: e por ela que se ajusta opacidade e
 * mascara.
 */
export function CamadaAurora({
  showRadialGradient = true,
  className,
}: {
  showRadialGradient?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden opacity-100 transition-opacity duration-700 starting:opacity-0"
    >
      <div
        className={cn(
          `
      [--white-gradient:repeating-linear-gradient(100deg,var(--color-white)_0%,var(--color-white)_7%,transparent_10%,transparent_12%,var(--color-white)_16%)]
      [--dark-gradient:repeating-linear-gradient(100deg,var(--color-black)_0%,var(--color-black)_7%,transparent_10%,transparent_12%,var(--color-black)_16%)]
      [--aurora:repeating-linear-gradient(100deg,var(--color-blue-500)_10%,var(--color-indigo-300)_15%,var(--color-blue-300)_20%,var(--color-violet-200)_25%,var(--color-blue-400)_30%)]
      [background-image:var(--white-gradient),var(--aurora)]
      dark:[background-image:var(--dark-gradient),var(--aurora)]
      [background-size:300%,_200%]
      [background-position:50%_50%,50%_50%]
      blur-[10px] invert dark:invert-0
      after:absolute after:inset-0 after:content-[""]
      after:[background-image:var(--white-gradient),var(--aurora)]
      dark:after:[background-image:var(--dark-gradient),var(--aurora)]
      after:[background-size:200%,_100%]
      after:animate-aurora after:[background-attachment:fixed] after:mix-blend-difference
      motion-reduce:after:animate-none
      pointer-events-none
      absolute -inset-[10px] opacity-50 will-change-transform`,

          showRadialGradient &&
            `[mask-image:radial-gradient(ellipse_at_100%_0%,black_10%,transparent_70%)]`,
          className,
        )}
      ></div>
    </div>
  );
}
