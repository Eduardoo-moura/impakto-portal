"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  pedirRedefinicaoSenha,
  pedirRedefinicaoSenhaFornecedor,
  type EstadoFormulario,
} from "@/lib/auth/acoes";
import { aplicarMascaraCnpj, MAX_CNPJ_FORMATADO } from "@/lib/recebimento/documento";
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

/**
 * Mesmo formulario para as duas portas do login: o usuario informa login ou
 * e-mail; o fornecedor, o CNPJ. Em ambos o link vai para o e-mail do CADASTRO.
 */
export function FormularioEsqueciSenha({ fornecedor = false }: { fornecedor?: boolean }) {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(
    fornecedor ? pedirRedefinicaoSenhaFornecedor : pedirRedefinicaoSenha,
    {},
  );
  const [cnpj, setCnpj] = useState("");
  const voltar = fornecedor ? "/login?tipo=fornecedor" : "/login";

  // Depois do envio o formulario sai da tela: reenviar em seguida so esbarra
  // no limite do provedor e faz o usuario achar que nao funcionou.
  if (estado.ok) {
    return (
      <div className="flex flex-col gap-4">
        <Aviso tom="sucesso">{estado.ok}</Aviso>
        <Link href={voltar} className="text-center text-sm font-semibold text-marca-contraste">
          Voltar para a tela de entrada
        </Link>
      </div>
    );
  }

  return (
    <form action={acao} className="flex flex-col gap-4">
      {fornecedor ? (
        <Campo
          rotulo="CNPJ"
          name="cnpj"
          autoFocus
          required
          inputMode="numeric"
          autoComplete="username"
          placeholder="00.000.000/0000-00"
          maxLength={MAX_CNPJ_FORMATADO}
          value={cnpj}
          onChange={(e) => setCnpj(aplicarMascaraCnpj(e.target.value))}
          dica="O link vai para o e-mail de contato cadastrado na Impakto."
        />
      ) : (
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
      )}

      {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

      <BotaoEnviar />

      <Link href={voltar} className="text-center text-sm font-semibold text-marca-contraste">
        Voltar para a tela de entrada
      </Link>
    </form>
  );
}
