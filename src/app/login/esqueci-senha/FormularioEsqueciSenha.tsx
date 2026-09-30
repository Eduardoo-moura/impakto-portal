"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { pedirRedefinicaoSenha, type EstadoFormulario } from "@/lib/auth/acoes";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";

function BotaoEnviar() {
  const { pending } = useFormStatus();
  return (
    <Botao type="submit" tamanho="grande" className="w-full" disabled={pending}>
      {pending ? "ENVIANDO..." : "ENVIAR LINK"}
    </Botao>
  );
}

export function FormularioEsqueciSenha() {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(pedirRedefinicaoSenha, {});

  // Depois do envio o formulario sai da tela: reenviar em seguida so esbarra
  // no limite do provedor e faz o usuario achar que nao funcionou.
  if (estado.ok) {
    return (
      <div className="flex flex-col gap-4">
        <Aviso tom="sucesso">{estado.ok}</Aviso>
        <Link href="/login" className="text-center text-sm font-semibold text-marca-contraste">
          Voltar para a tela de entrada
        </Link>
      </div>
    );
  }

  return (
    <form action={acao} className="flex flex-col gap-4">
      <Campo
        rotulo="Usuario"
        name="identificador"
        autoFocus
        required
        caixaAlta={false}
        autoComplete="username"
        placeholder="seu login ou e-mail"
        dica="O link vai para o e-mail que esta no seu cadastro."
      />

      {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

      <BotaoEnviar />

      <Link href="/login" className="text-center text-sm font-semibold text-marca-contraste">
        Voltar para a tela de entrada
      </Link>
    </form>
  );
}
