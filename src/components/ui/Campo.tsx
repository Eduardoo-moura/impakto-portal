"use client";

import { forwardRef } from "react";
import type { InputHTMLAttributes, SelectHTMLAttributes, ReactNode } from "react";

const baseInput =
  "w-full rounded-md border bg-superficie px-3 py-2 text-base text-texto placeholder:text-texto-fraco " +
  "disabled:bg-superficie-3 disabled:text-texto-suave";

export interface CampoProps extends InputHTMLAttributes<HTMLInputElement> {
  rotulo: string;
  /** Estado "conferir" do documento: fundo rosa, como no desktop (4.2). */
  suspeito?: boolean;
  dica?: ReactNode;
  acessorio?: ReactNode;
  /** Tudo em maiusculas por padrao (AplicarMaiusculas). */
  caixaAlta?: boolean;
}

export const Campo = forwardRef<HTMLInputElement, CampoProps>(function Campo(
  { rotulo, suspeito, dica, acessorio, caixaAlta = true, className = "", id, ...props },
  ref,
) {
  const idCampo = id ?? props.name ?? rotulo.toLowerCase().replace(/\W+/g, "-");
  return (
    <label className="flex flex-col gap-1" htmlFor={idCampo}>
      <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
        {rotulo}
      </span>
      <span className="flex items-stretch gap-1">
        <input
          ref={ref}
          id={idCampo}
          autoComplete="off"
          spellCheck={false}
          {...props}
          className={`${baseInput} ${caixaAlta ? "caixa-alta" : ""} ${
            suspeito
              ? "border-erro-borda bg-invalido"
              : "border-borda-forte focus:border-marca-500"
          } ${className}`}
        />
        {acessorio}
      </span>
      {dica ? <span className="text-xs text-texto-suave">{dica}</span> : null}
    </label>
  );
});

export interface SeletorProps extends SelectHTMLAttributes<HTMLSelectElement> {
  rotulo: string;
  /** `desabilitado`: aparece na lista mas nao pode ser escolhida (ex.: horario lotado). */
  opcoes: ReadonlyArray<{ valor: string; rotulo: string; desabilitado?: boolean }>;
}

export const Seletor = forwardRef<HTMLSelectElement, SeletorProps>(function Seletor(
  { rotulo, opcoes, className = "", id, ...props },
  ref,
) {
  const idCampo = id ?? props.name ?? rotulo.toLowerCase().replace(/\W+/g, "-");
  return (
    <label className="flex flex-col gap-1" htmlFor={idCampo}>
      <span className="text-[11px] font-bold uppercase tracking-widest text-texto-suave">
        {rotulo}
      </span>
      <select
        ref={ref}
        id={idCampo}
        {...props}
        className={`${baseInput} border-borda-forte focus:border-marca-500 ${className}`}
      >
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor} disabled={o.desabilitado}>
            {o.rotulo}
          </option>
        ))}
      </select>
    </label>
  );
});
