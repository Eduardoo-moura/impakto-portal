import { forwardRef } from "react";
import type { ButtonHTMLAttributes } from "react";

type Variante = "primario" | "secundario" | "perigo" | "sucesso" | "fantasma";
type Tamanho = "normal" | "grande" | "pequeno";

const variantes: Record<Variante, string> = {
  primario: "bg-marca-600 text-white hover:bg-marca-700 disabled:bg-marca-tenue-2",
  secundario: "bg-superficie text-texto border border-borda-forte hover:bg-superficie-2",
  perigo: "bg-red-600 text-white hover:bg-red-700",
  sucesso: "bg-emerald-600 text-white hover:bg-emerald-700",
  fantasma: "bg-transparent text-texto-2 hover:bg-superficie-3",
};

const tamanhos: Record<Tamanho, string> = {
  pequeno: "px-2.5 py-1 text-xs",
  normal: "px-4 py-2 text-sm",
  grande: "px-5 py-3 text-base",
};

export interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  tamanho?: Tamanho;
}

/** Botao unico do sistema. Alvo grande: a tela e usada em balcao e tablet. */
export const Botao = forwardRef<HTMLButtonElement, BotaoProps>(function Botao(
  { variante = "primario", tamanho = "normal", className = "", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-semibold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${variantes[variante]} ${tamanhos[tamanho]} ${className}`}
    />
  );
});
