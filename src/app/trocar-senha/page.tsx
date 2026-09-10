"use client";

import { useActionState } from "react";
import { trocarSenha, type EstadoFormulario } from "@/lib/auth/acoes";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { SENHA_MINIMA } from "@/lib/portaria/constantes";

export default function PaginaTrocarSenha() {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(trocarSenha, {});

  return (
    <main className="flex min-h-screen items-center justify-center bg-superficie-3 p-4">
      <form
        action={acao}
        className="w-full max-w-sm rounded-xl border border-borda bg-superficie p-6 shadow-lg"
      >
        <h1 className="text-lg font-bold text-texto">Definir nova senha</h1>
        <p className="mt-1 mb-5 text-sm text-texto-2">
          Sua conta esta marcada para troca de senha. Escolha uma senha de no minimo{" "}
          {SENHA_MINIMA} caracteres.
        </p>

        <div className="flex flex-col gap-4">
          <Campo
            rotulo="Nova senha"
            name="nova"
            type="password"
            required
            minLength={SENHA_MINIMA}
            caixaAlta={false}
            autoComplete="new-password"
            autoFocus
          />
          <Campo
            rotulo="Repita a nova senha"
            name="confirmacao"
            type="password"
            required
            minLength={SENHA_MINIMA}
            caixaAlta={false}
            autoComplete="new-password"
          />

          {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

          <Botao type="submit" tamanho="grande">
            SALVAR SENHA
          </Botao>
        </div>
      </form>
    </main>
  );
}
