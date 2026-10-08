"use client";

import { useActionState, useEffect, useRef } from "react";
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
 *
 * So o modal: quem o abre e o menu do chip do usuario (ChipUsuario). O modal
 * fica fora do menu suspenso, senao fecharia junto com ele.
 */
export function ModalTrocarTurno({
  aberto,
  onFechar,
}: {
  aberto: boolean;
  onFechar: () => void;
}) {
  const [estado, acao, enviando] = useActionState<EstadoFormulario, FormData>(trocarTurno, {});
  const router = useRouter();

  // onFechar e arrow inline do pai; em ref para o efeito rodar so quando o
  // resultado da troca muda
  const fechar = useRef(onFechar);
  useEffect(() => {
    fechar.current = onFechar;
  });

  useEffect(() => {
    if (estado.ok) {
      fechar.current();
      router.refresh();
    }
  }, [estado.ok, router]);

  return (
    <Modal aberto={aberto} titulo="Troca de turno" onFechar={onFechar} largura="max-w-sm">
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
          <Botao type="button" variante="secundario" onClick={onFechar}>
            CANCELAR
          </Botao>
          <Botao type="submit" disabled={enviando}>
            {enviando ? "..." : "ASSUMIR TURNO"}
          </Botao>
        </div>
      </form>
    </Modal>
  );
}
