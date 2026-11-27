"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { supabaseNavegador } from "@/lib/supabase/client";
import { Botao } from "@/components/ui/Botao";
import { Modal } from "@/components/ui/Modal";
import { GaleriaFotos } from "./GaleriaFotos";

/**
 * Ponte entre o balcao e o celular.
 *
 * O cadastro e feito no computador, mas a foto quem tira e o telefone. Em vez
 * de obrigar o porteiro a achar a encomenda na lista pelo celular, o balcao
 * mostra um QR que abre exatamente a pagina de foto DAQUELA encomenda.
 *
 * O QR some assim que a primeira foto chega: cumprida a funcao, ele vira
 * ruido. Quem precisar de outra foto pede o QR de volta no botao.
 *
 * O QR nao e credencial: e so um endereco. O celular precisa estar logado - se
 * nao estiver, cai no login e volta para ca (o `proximo` do middleware). Assim
 * a auditoria continua sabendo QUEM anexou a foto.
 */
export function QrFoto({
  mercadoriaId,
  destinatario,
  aberto,
  onFechar,
}: {
  mercadoriaId: number;
  destinatario: string;
  aberto: boolean;
  onFechar: () => void;
}) {
  const supabase = supabaseNavegador();
  const [qr, setQr] = useState<string | null>(null);
  const [endereco, setEndereco] = useState("");
  const [recebidas, setRecebidas] = useState<number | null>(null);
  const [copiado, setCopiado] = useState(false);
  /** Pedido explicito de mais uma foto, depois de ja existir alguma. */
  const [querOutra, setQuerOutra] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    setQuerOutra(false);
    const url = `${window.location.origin}/portaria/mercadorias/${mercadoriaId}/foto`;
    setEndereco(url);
    void QRCode.toDataURL(url, { width: 320, margin: 1, errorCorrectionLevel: "M" }).then(setQr);
  }, [aberto, mercadoriaId]);

  // o balcao acende sozinho quando o celular termina de enviar
  useEffect(() => {
    if (!aberto) return;

    const contar = async () => {
      const { count } = await supabase
        .from("portaria_mercadoria_foto")
        .select("id", { count: "exact", head: true })
        .eq("mercadoria_id", mercadoriaId);
      setRecebidas(count ?? 0);
    };
    void contar();

    const canal = supabase
      .channel(`foto-${mercadoriaId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "portaria_mercadoria_foto",
          filter: `mercadoria_id=eq.${mercadoriaId}`,
        },
        () => void contar(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(canal);
    };
  }, [aberto, mercadoriaId, supabase]);

  const temFoto = (recebidas ?? 0) > 0;
  const mostrarQr = !temFoto || querOutra;

  return (
    <Modal
      aberto={aberto}
      titulo={`Foto do pacote — ${destinatario}`}
      // a foto precisa de espaco para a etiqueta ser conferida; o QR nao
      largura={mostrarQr ? "max-w-md" : "max-w-2xl"}
      onFechar={onFechar}
      rodape={
        <Botao variante={temFoto ? "primario" : "secundario"} onClick={onFechar}>
          {temFoto ? "CONCLUIR" : "FECHAR"}
        </Botao>
      }
    >
      <div className="flex flex-col items-center gap-3 text-center">
        {mostrarQr ? (
          <>
            <p className="text-sm text-texto-2">
              Aponte a câmera do celular para o código. A página de foto desta encomenda abre
              direto.
            </p>

            <div className="rounded-lg border border-borda bg-white p-3">
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt="QR para abrir a foto no celular" className="h-56 w-56" />
              ) : (
                <div className="h-56 w-56 animate-pulse rounded bg-superficie-3" />
              )}
            </div>

            <div className="flex w-full items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded border border-borda bg-superficie-2 px-2 py-1.5 text-left text-xs">
                {endereco}
              </code>
              <Botao
                tamanho="pequeno"
                variante="secundario"
                onClick={() => {
                  void navigator.clipboard.writeText(endereco).then(() => {
                    setCopiado(true);
                    setTimeout(() => setCopiado(false), 2000);
                  });
                }}
              >
                {copiado ? "COPIADO" : "COPIAR"}
              </Botao>
            </div>

            <p className="w-full rounded bg-superficie-2 px-3 py-2 text-sm font-semibold text-texto-suave">
              {recebidas === null ? "Verificando..." : "Aguardando a foto do celular..."}
            </p>

            {querOutra ? (
              <Botao variante="secundario" tamanho="pequeno" onClick={() => setQuerOutra(false)}>
                VOLTAR ÀS FOTOS
              </Botao>
            ) : null}
          </>
        ) : (
          <>
            <p className="w-full rounded bg-ok-tenue px-3 py-2 text-sm font-semibold text-ok-texto">
              {recebidas} foto(s) anexada(s) a esta encomenda.
            </p>

            <div className="w-full text-left">
              {/* remover e de qualquer porteiro, e vai para a auditoria */}
              <GaleriaFotos
                mercadoriaId={mercadoriaId}
                permitirExcluir
                colunas={recebidas === 1 ? "mx-auto w-full max-w-md grid-cols-1" : "grid-cols-2"}
              />
            </div>

            <Botao variante="secundario" onClick={() => setQuerOutra(true)}>
              ANEXAR OUTRA FOTO
            </Botao>
          </>
        )}

        {mostrarQr ? (
          <p className="text-xs text-texto-suave">
            O celular precisa estar logado no sistema. Da primeira vez ele pede o login e depois
            volta para esta página sozinho.
          </p>
        ) : (
          <p className="text-xs text-texto-suave">
            Toque na miniatura para ampliar. O <strong>✕</strong> apaga a foto — a exclusão fica
            registrada na auditoria.
          </p>
        )}
      </div>
    </Modal>
  );
}
