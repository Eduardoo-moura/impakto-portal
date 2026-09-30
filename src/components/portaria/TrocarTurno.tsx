"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { trocarTurno, type EstadoFormulario } from "@/lib/auth/acoes";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Modal } from "@/components/ui/Modal";

/**
 * Troca de turno sem fechar o sistema (PROJETO-WEB 4.9).
 *
 * O que o porteiro estiver digitando NAO se perde: o formulario de entrada
 * guarda o rascunho em sessionStorage a cada tecla (ver RASCUNHO_ENTRADA em
 * FormularioEntrada.tsx). Cancelar mantem quem ja estava - o sistema nunca
 * fica aberto sem usuario na sessao.
 */
export function TrocarTurno() {
  const [aberto, setAberto] = useState(false);
  const [estado, acao, enviando] = useActionState<EstadoFormulario, FormData>(trocarTurno, {});
  const router = useRouter();

  useEffect(() => {
    if (estado.ok) {
      setAberto(false);
      router.refresh();
    }
  }, [estado.ok, router]);

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="ml-auto rounded border border-borda-forte px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-texto-2 hover:bg-superficie-3"
      >
        Trocar usuario
      </button>

      <Modal
        aberto={aberto}
        titulo="Troca de turno"
        onFechar={() => setAberto(false)}
        largura="max-w-sm"
      >
        <form action={acao} className="flex flex-col gap-4">
          <p className="text-sm text-texto-2">
            Quem assume o turno entra aqui. O que estiver digitado na tela de entrada e
            preservado.
          </p>

          <Campo
            rotulo="Usuario"
            name="identificador"
            required
            autoFocus
            caixaAlta={false}
            autoComplete="username"
            placeholder="seu login ou e-mail"
          />
          <Campo rotulo="Senha" name="senha" type="password" required caixaAlta={false} />

          {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>
              CANCELAR
            </Botao>
            <Botao type="submit" disabled={enviando}>
              {enviando ? "..." : "ASSUMIR TURNO"}
            </Botao>
          </div>
        </form>
      </Modal>
    </>
  );
}
