"use client";

import { useActionState } from "react";
import { trocarSenha, type EstadoFormulario } from "@/lib/auth/acoes";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { SENHA_MINIMA } from "@/lib/portaria/constantes";

export function FormularioTrocarSenha() {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(trocarSenha, {});

  return (
    <form action={acao} className="flex flex-col gap-4">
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
    </form>
  );
}
