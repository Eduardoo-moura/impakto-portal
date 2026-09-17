"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Botao } from "@/components/ui/Botao";
import { Aviso } from "@/components/ui/Aviso";

/** A mensagem diz o que fazer, nao so que falhou. */
function mensagemDaCamera(erro: unknown): string {
  const nome = (erro as { name?: string } | null)?.name ?? "";
  switch (nome) {
    case "NotAllowedError":
    case "SecurityError":
      return "O navegador bloqueou a camera. Libere a permissao no cadeado da barra de endereco e tente de novo, ou use ANEXAR.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Nenhuma webcam encontrada neste computador. Use ANEXAR.";
    case "NotReadableError":
    case "AbortError":
      return "A webcam esta em uso por outro programa. Feche-o e tente de novo, ou use ANEXAR.";
    default:
      return `Nao foi possivel abrir a webcam: ${erro instanceof Error ? erro.message : String(erro)}`;
  }
}

/**
 * Janela de captura pela webcam do balcao.
 *
 * Montada so enquanto aberta: a camera liga na montagem e desliga na
 * desmontagem, sem estado para esquecer ligado. Luz da webcam acesa depois de
 * fechar a janela assusta o motorista e prende o dispositivo.
 *
 * `getUserMedia` so existe em contexto seguro (HTTPS ou localhost). Pelo IP da
 * rede local ele nao existe - por isso ANEXAR fica sempre ao lado.
 *
 * O quadro congela para conferencia antes de valer: rosto cortado ou foto
 * tremida se descobre aqui, e nao na proxima visita.
 */
export function CapturaWebcam({
  onFechar,
  onCapturar,
}: {
  onFechar: () => void;
  onCapturar: (arquivo: File) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const botaoCapturar = useRef<HTMLButtonElement>(null);
  const botaoUsar = useRef<HTMLButtonElement>(null);
  const [pronta, setPronta] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [quadro, setQuadro] = useState<{ arquivo: File; url: string } | null>(null);

  useEffect(() => {
    const elemento = video.current;
    let fluxo: MediaStream | null = null;
    let desmontado = false;

    const ligar = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErro("A webcam so funciona com o sistema aberto em HTTPS ou em localhost. Use ANEXAR.");
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        // fechou enquanto o navegador pedia permissao: devolve a camera na hora
        if (desmontado) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        fluxo = s;
        if (elemento) {
          elemento.srcObject = s;
          await elemento.play().catch(() => undefined);
        }
        setPronta(true);
      } catch (e) {
        if (!desmontado) setErro(mensagemDaCamera(e));
      }
    };
    void ligar();

    return () => {
      desmontado = true;
      fluxo?.getTracks().forEach((t) => t.stop());
      if (elemento) elemento.srcObject = null;
    };
  }, []);

  // o porteiro nao usa mouse: Enter captura, e depois Enter confirma
  useEffect(() => {
    if (quadro) botaoUsar.current?.focus();
    else if (pronta) botaoCapturar.current?.focus();
  }, [pronta, quadro]);

  useEffect(() => {
    if (!quadro) return;
    const url = quadro.url;
    return () => URL.revokeObjectURL(url);
  }, [quadro]);

  const capturar = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;

    const tela = document.createElement("canvas");
    tela.width = v.videoWidth;
    tela.height = v.videoHeight;
    const ctx = tela.getContext("2d");
    if (!ctx) {
      setErro("O navegador nao conseguiu capturar o quadro. Use ANEXAR.");
      return;
    }
    ctx.drawImage(v, 0, 0);
    // PNG, sem perda: a unica compressao com perda e a do envio, em WebP
    // (imagem.ts). Capturar em JPEG e recomprimir degradaria a foto duas vezes.
    tela.toBlob((blob) => {
      if (!blob) {
        setErro("O navegador nao conseguiu capturar o quadro. Use ANEXAR.");
        return;
      }
      const arquivo = new File([blob], "webcam.png", { type: "image/png" });
      setQuadro({ arquivo, url: URL.createObjectURL(blob) });
    }, "image/png");
  };

  return (
    <Modal
      aberto
      titulo="Foto do motorista"
      onFechar={onFechar}
      largura="max-w-2xl"
      rodape={
        quadro ? (
          <>
            <Botao
              type="button"
              variante="secundario"
              onClick={() => {
                setQuadro(null);
                void video.current?.play().catch(() => undefined);
              }}
            >
              TIRAR OUTRA
            </Botao>
            <Botao
              ref={botaoUsar}
              type="button"
              onClick={() => {
                onCapturar(quadro.arquivo);
                onFechar();
              }}
            >
              USAR FOTO
            </Botao>
          </>
        ) : (
          <>
            <Botao type="button" variante="secundario" onClick={onFechar}>
              CANCELAR
            </Botao>
            <Botao ref={botaoCapturar} type="button" disabled={!pronta} onClick={capturar}>
              📷 CAPTURAR
            </Botao>
          </>
        )
      }
    >
      {erro ? (
        <Aviso tom="erro" className="mb-3">
          {erro}
        </Aviso>
      ) : null}

      <div className="relative overflow-hidden rounded-md border border-borda bg-slate-900">
        {/* o video fica montado mesmo com o quadro na tela: TIRAR OUTRA volta
            para a imagem ao vivo sem pedir a camera de novo */}
        <video
          ref={video}
          muted
          playsInline
          className={`aspect-video w-full object-contain ${quadro ? "hidden" : ""}`}
        />
        {quadro ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={quadro.url} alt="Quadro capturado" className="aspect-video w-full object-contain" />
        ) : null}
        {!pronta && !erro ? (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">
            Ligando a webcam...
          </p>
        ) : null}
      </div>

      <p className="mt-2 text-xs text-texto-suave">
        {quadro
          ? "Confira se o rosto esta inteiro e nitido."
          : "Enquadre o rosto do motorista e tecle Enter para capturar."}
      </p>
    </Modal>
  );
}
