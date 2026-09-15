"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Botao } from "@/components/ui/Botao";
import { comprimirImagem } from "@/lib/portaria/imagem";
import { normalizarDocumento } from "@/lib/portaria/mascaras";
import { formatarData } from "@/lib/portaria/datas";
import {
  buscarFotoVigente,
  type FotoEscolhida,
  type FotoVigente,
} from "@/lib/portaria/fotoMotorista";
import { CapturaWebcam } from "./CapturaWebcam";

/** Documento curto demais nao identifica ninguem; nao vale a consulta. */
const MINIMO_PARA_BUSCAR = 5;
/** Espera a digitacao assentar antes de consultar. */
const ESPERA_DIGITACAO_MS = 400;

/**
 * Foto do motorista no formulario de entrada.
 *
 * A do cadastro aparece assim que o documento e reconhecido - e para isso que
 * ela existe: o porteiro confere o rosto antes de liberar. Foto nova (webcam
 * ou arquivo) fica so na tela ate SALVAR ENTRADA; quem envia e vincula e a
 * TelaMovimento, depois que a entrada existe.
 */
export function FotoMotorista({
  documento,
  foto,
  onAlterar,
}: {
  documento: string;
  foto: FotoEscolhida | null;
  onAlterar: (foto: FotoEscolhida | null) => void;
}) {
  const [vigente, setVigente] = useState<FotoVigente | null>(null);
  const [webcam, setWebcam] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const [ampliada, setAmpliada] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  const doc = normalizarDocumento(documento);

  useEffect(() => {
    setVigente(null);
    if (doc.length < MINIMO_PARA_BUSCAR) return;

    let valido = true;
    const espera = window.setTimeout(() => {
      buscarFotoVigente(doc)
        .then((f) => {
          if (valido) setVigente(f);
        })
        // a foto do cadastro e conferencia, nao requisito: falha fica calada
        .catch(() => undefined);
    }, ESPERA_DIGITACAO_MS);

    return () => {
      valido = false;
      window.clearTimeout(espera);
    };
  }, [doc]);

  // a miniatura da foto nova e um object URL: libera ao trocar ou descartar
  useEffect(() => {
    if (!foto) return;
    const url = foto.previa;
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  const escolher = async (arquivo: File, origem: FotoEscolhida["origem"]) => {
    setPreparando(true);
    // nunca lanca: no pior caso devolve o arquivo original
    const preparada = await comprimirImagem(arquivo);
    setPreparando(false);
    onAlterar({ preparada, origem, previa: URL.createObjectURL(preparada.arquivo) });
  };

  const exibida = foto?.previa ?? vigente?.url ?? null;
  const legenda = preparando
    ? "Preparando a foto..."
    : foto
      ? `Nova foto (${foto.origem === "WEBCAM" ? "webcam" : "arquivo"}) - sera salva com a entrada`
      : vigente
        ? `Foto do cadastro · ${formatarData(vigente.criadoEm)}`
        : "Sem foto no cadastro";

  return (
    <div className="flex items-center gap-3 sm:col-span-2">
      <button
        type="button"
        onClick={() => setAmpliada(true)}
        disabled={!exibida}
        title={exibida ? "Ampliar" : undefined}
        className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-borda bg-superficie-3 text-[10px] font-bold uppercase tracking-widest text-texto-suave"
      >
        {exibida ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={exibida} alt="Foto do motorista" className="h-full w-full object-cover" />
        ) : (
          "Sem foto"
        )}
      </button>

      <div className="flex min-w-0 flex-col gap-2">
        <span
          className={`text-xs ${foto && !preparando ? "font-semibold text-ok-texto" : "text-texto-suave"}`}
        >
          {legenda}
        </span>
        <div className="flex flex-wrap gap-2">
          <Botao
            type="button"
            variante="secundario"
            tamanho="pequeno"
            disabled={preparando}
            onClick={() => setWebcam(true)}
          >
            📷 WEBCAM
          </Botao>
          <Botao
            type="button"
            variante="secundario"
            tamanho="pequeno"
            disabled={preparando}
            onClick={() => entrada.current?.click()}
          >
            📎 ANEXAR
          </Botao>
          {foto ? (
            <Botao type="button" variante="fantasma" tamanho="pequeno" onClick={() => onAlterar(null)}>
              DESCARTAR
            </Botao>
          ) : null}
        </div>
      </div>

      {/* sem `capture`: no computador abre o seletor de arquivos, nao a camera */}
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          e.target.value = "";
          if (arquivo) void escolher(arquivo, "ARQUIVO");
        }}
      />

      {/* Portal para fora do <form>: la dentro, qualquer botao da janela sem
          type seria submit, e fechar a camera gravaria a entrada. */}
      {webcam
        ? createPortal(
            <CapturaWebcam
              onFechar={() => setWebcam(false)}
              onCapturar={(arquivo) => void escolher(arquivo, "WEBCAM")}
            />,
            document.body,
          )
        : null}

      {ampliada && exibida ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4"
          onClick={() => setAmpliada(false)}
          role="button"
          tabIndex={-1}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={exibida} alt="Foto ampliada" className="max-h-full max-w-full rounded object-contain" />
        </div>
      ) : null}
    </div>
  );
}
