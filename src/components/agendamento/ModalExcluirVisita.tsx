"use client";

import { useEffect, useState, useTransition } from "react";
import { excluirVisita } from "@/lib/agendamento/acoes";
import { formatarHora } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Modal } from "@/components/ui/Modal";

/** O que o modal precisa da visita - serve a agenda da portaria e ao painel. */
export interface VisitaExcluivel {
  id: number;
  visitante_nome: string;
  empresa: string | null;
  acesso_id: number | null;
  chegada_em: string | null;
}

/**
 * Excluir a visita na agenda (0025). Se ela ja entrou, a entrada no Movimento
 * da portaria e excluida junto - por isso o motivo e obrigatorio nesse caso,
 * como na exclusao feita no proprio Movimento.
 */
export function ModalExcluirVisita({
  visita,
  onFechar,
  onExcluida,
}: {
  visita: VisitaExcluivel | null;
  onFechar: () => void;
  onExcluida: (mensagem: string) => void;
}) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const noMovimento = !!visita?.acesso_id;

  useEffect(() => {
    setMotivo("");
    setErro(null);
  }, [visita]);

  const excluir = () => {
    if (!visita) return;
    if (noMovimento && !motivo.trim()) {
      setErro("Informe o motivo: a entrada no Movimento da portaria também será excluída.");
      return;
    }
    iniciar(async () => {
      const r = await excluirVisita(visita.id, motivo);
      if (!r.ok) {
        setErro(r.erro ?? "Não foi possível excluir.");
        return;
      }
      onExcluida(
        noMovimento
          ? `Visita de ${visita.visitante_nome} excluída da agenda e do Movimento da portaria.`
          : `Visita de ${visita.visitante_nome} excluída.`,
      );
    });
  };

  return (
    <Modal
      aberto={visita !== null}
      titulo="Excluir visita"
      onFechar={onFechar}
      largura="max-w-md"
      rodape={
        <>
          <Botao variante="secundario" onClick={onFechar}>
            Voltar
          </Botao>
          <Botao variante="perigo" onClick={excluir} disabled={pendente}>
            {pendente ? "Excluindo..." : "Excluir"}
          </Botao>
        </>
      }
    >
      {visita ? (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-texto-2">
            Excluir a visita de <strong className="text-texto">{visita.visitante_nome}</strong>
            {visita.empresa ? ` (${visita.empresa})` : ""}? Ela sai do calendário de visitantes, do
            Controle de portaria e da agenda da portaria.
          </p>
          {noMovimento ? (
            <>
              <Aviso tom="atencao">
                Esta visita já entrou ({formatarHora(visita.chegada_em)}). A entrada lançada no
                Movimento da portaria também será excluída — é definitivo e fica registrado na
                auditoria.
              </Aviso>
              <Campo
                rotulo="Motivo da exclusão *"
                value={motivo}
                autoFocus
                onChange={(e) => {
                  setMotivo(e.target.value.toUpperCase());
                  setErro(null);
                }}
                placeholder="Ex.: ENTRADA REGISTRADA POR ENGANO"
              />
            </>
          ) : null}
          {erro ? <Aviso tom="erro">{erro}</Aviso> : null}
        </div>
      ) : null}
    </Modal>
  );
}
