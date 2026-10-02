"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Botao } from "@/components/ui/Botao";
import { Confirmacao } from "@/components/ui/Modal";
import { comprimirImagem } from "@/lib/portaria/imagem";
import { normalizarDocumento } from "@/lib/portaria/mascaras";
import { formatarData } from "@/lib/portaria/datas";
import {
  buscarFotoVigente,
  type FotoEscolhida,
  type FotoVigente,
} from "@/lib/portaria/fotoMotorista";
import { retirarFotoMotorista } from "@/lib/portaria/fotos";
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
 *
 * EXCLUIR FOTO retira a do cadastro na hora, sem esperar a entrada: e uma
 * correcao do cadastro, nao parte desta visita.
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
  const [confirmandoRetirada, setConfirmandoRetirada] = useState(false);
  const [retirando, setRetirando] = useState(false);
  const [erroRetirada, setErroRetirada] = useState<string | null>(null);
  // muda depois de retirar, para buscar de novo a vigente (a anterior pode voltar a valer)
  const [versao, setVersao] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);

  const doc = normalizarDocumento(documento);

  useEffect(() => {
    setVigente(null);
    setErroRetirada(null);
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
  }, [doc, versao]);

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

  const retirar = async () => {
    const alvo = vigente;
    setConfirmandoRetirada(false);
    if (!alvo) return;
    setRetirando(true);
    setErroRetirada(null);
    const r = await retirarFotoMotorista(alvo.id);
    setRetirando(false);
    if (!r.ok) {
      setErroRetirada(r.erro ?? "Nao foi possivel excluir a foto.");
      return;
    }
    setVersao((v) => v + 1);
  };

  const exibida = foto?.previa ?? vigente?.url ?? null;
  const legenda = preparando
    ? "Preparando a foto..."
    : retirando
      ? "Excluindo a foto do cadastro..."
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
        {erroRetirada ? (
          <span className="text-xs font-semibold text-erro-texto">{erroRetirada}</span>
        ) : null}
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
          ) : vigente ? (
            <Botao
              type="button"
              variante="perigo"
              tamanho="pequeno"
              disabled={preparando || retirando}
              onClick={() => setConfirmandoRetirada(true)}
            >
              🗑 EXCLUIR FOTO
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

      {/* Portal pelo mesmo motivo da webcam: os botoes da confirmacao nao tem
          type e, dentro do <form>, gravariam a entrada. */}
      {confirmandoRetirada
        ? createPortal(
            <Confirmacao
              aberto
              titulo="Excluir foto do cadastro"
              perigo
              mensagem="A foto deixa de aparecer nas próximas entradas deste motorista. As entradas já registradas continuam mostrando a foto conferida na época. Fica registrado na auditoria."
              rotuloConfirmar="EXCLUIR"
              onCancelar={() => setConfirmandoRetirada(false)}
              onConfirmar={() => void retirar()}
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
