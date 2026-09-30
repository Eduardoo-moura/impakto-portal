"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { entrar, type EstadoFormulario } from "@/lib/auth/acoes";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";

function BotaoEntrar() {
  const { pending } = useFormStatus();
  return (
    <Botao type="submit" tamanho="grande" className="w-full" disabled={pending}>
      {pending ? "ENTRANDO..." : "ENTRAR"}
    </Botao>
  );
}

export function FormularioLogin({ proximo }: { proximo: string }) {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(entrar, {});

  return (
    <form action={acao} className="flex flex-col gap-4">
      <input type="hidden" name="proximo" value={proximo} />

      {/* Sem caixa alta: aqui tambem se digita e-mail, e e-mail em maiusculas
          na tela parece outro endereco. O login segue achando o usuario de
          qualquer jeito - quem compara e o servidor, sem diferenciar caixa. */}
      <Campo
        rotulo="Usuario"
        name="identificador"
        autoFocus
        required
        caixaAlta={false}
        autoComplete="username"
        placeholder="seu login ou e-mail"
        dica="Pode ser o login do sistema antigo ou o e-mail completo."
      />

      <Campo
        rotulo="Senha"
        name="senha"
        type="password"
        required
        caixaAlta={false}
        autoComplete="current-password"
      />

      {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

      <BotaoEntrar />

      {/* Abaixo do botao de proposito: quem esquece a senha ja tentou entrar. */}
      <Link
        href="/login/esqueci-senha"
        className="text-center text-sm font-semibold text-marca-contraste"
      >
        Esqueci minha senha
      </Link>
    </form>
  );
}
