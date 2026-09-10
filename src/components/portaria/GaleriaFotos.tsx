"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/client";
import { registrarFoto, removerFoto } from "@/lib/portaria/fotos";
import { BUCKET_FOTOS } from "@/lib/portaria/constantes";
import { comprimirImagem, identificadorDeArquivo } from "@/lib/portaria/imagem";
import { formatarDataHora } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Confirmacao } from "@/components/ui/Modal";

interface Foto {
  id: number;
  caminho: string;
  criado_em: string;
  usuario_login: string | null;
  bytes: number | null;
  url?: string;
}

/**
 * Fotos de uma encomenda.
 *
 * O arquivo sobe do navegador direto para o Storage; o servidor so registra a
 * linha e audita. Se o registro falhar, o arquivo recem-enviado e apagado -
 * bucket com orfao e lixo que ninguem ve para limpar depois.
 *
 * O bucket e privado: cada miniatura usa URL assinada de curta duracao.
 */
export function GaleriaFotos({
  mercadoriaId,
  permitirEnvio = false,
  permitirExcluir = false,
  colunas = "grid-cols-3",
}: {
  mercadoriaId: number;
  permitirEnvio?: boolean;
  permitirExcluir?: boolean;
  colunas?: string;
}) {
  const supabase = supabaseNavegador();
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState<Foto | null>(null);
  const [ampliada, setAmpliada] = useState<Foto | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from("portaria_mercadoria_foto")
      .select("id, caminho, criado_em, usuario_login, bytes")
      .eq("mercadoria_id", mercadoriaId)
      .order("criado_em");

    const lista = (data ?? []) as Foto[];

    // bucket privado: a miniatura so abre com URL assinada
    const assinadas = await Promise.all(
      lista.map(async (f) => {
        const { data: u } = await supabase.storage
          .from(BUCKET_FOTOS)
          .createSignedUrl(f.caminho, 3600);
        return { ...f, url: u?.signedUrl };
      }),
    );

    setFotos(assinadas);
    setCarregando(false);
  }, [supabase, mercadoriaId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const enviar = async (arquivos: FileList | null) => {
    if (!arquivos || arquivos.length === 0) return;
    setErro(null);
    setEnviando(true);

    for (const original of Array.from(arquivos)) {
      try {
        // nunca lanca: no pior caso devolve o arquivo original
        const foto = await comprimirImagem(original);
        const caminho = `mercadorias/${mercadoriaId}/${identificadorDeArquivo()}.${foto.extensao}`;

        const { error: erroEnvio } = await supabase.storage
          .from(BUCKET_FOTOS)
          .upload(caminho, foto.arquivo, { contentType: foto.tipo, upsert: false });

        if (erroEnvio) {
          setErro(
            foto.original
              ? `O envio falhou (${erroEnvio.message}). O formato ${foto.tipo || "desconhecido"} pode nao ser aceito.`
              : `O envio falhou: ${erroEnvio.message}`,
          );
          continue;
        }

        const r = await registrarFoto({
          mercadoriaId,
          caminho,
          bytes: foto.bytes,
          largura: foto.largura,
          altura: foto.altura,
        });
        if (!r.ok) {
          // nao deixa arquivo orfao no bucket
          await supabase.storage.from(BUCKET_FOTOS).remove([caminho]);
          setErro(r.erro ?? "Nao foi possivel registrar a foto.");
        }
      } catch (falha) {
        // mensagem com a causa: "nao foi possivel" sozinho nao ajuda ninguem
        const motivo = falha instanceof Error ? falha.message : String(falha);
        setErro(`Falha ao enviar a foto: ${motivo}`);
      }
    }

    setEnviando(false);
    if (entrada.current) entrada.current.value = "";
    await carregar();
  };

  return (
    <div className="flex flex-col gap-3">
      {erro ? <Aviso tom="erro">{erro}</Aviso> : null}

      {permitirEnvio ? (
        <>
          {/* `capture="environment"` abre a camera traseira direto no celular */}
          <input
            ref={entrada}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            onChange={(e) => void enviar(e.target.files)}
          />
          <Botao
            type="button"
            tamanho="grande"
            disabled={enviando}
            onClick={() => entrada.current?.click()}
          >
            {enviando ? "ENVIANDO..." : "📷 TIRAR FOTO DO PACOTE"}
          </Botao>
        </>
      ) : null}

      {carregando ? (
        <p className="py-4 text-center text-sm text-texto-suave">Carregando...</p>
      ) : fotos.length === 0 ? (
        <p className="py-4 text-center text-sm text-texto-suave">
          Nenhuma foto anexada.
        </p>
      ) : (
        <ul className={`grid gap-2 ${colunas}`}>
          {fotos.map((f) => (
            <li key={f.id} className="relative">
              <button
                type="button"
                onClick={() => setAmpliada(f)}
                className="block w-full overflow-hidden rounded border border-borda"
                title={`${formatarDataHora(f.criado_em)}${f.usuario_login ? ` · ${f.usuario_login}` : ""}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={f.url}
                  alt={`Foto da encomenda ${mercadoriaId}`}
                  className="aspect-square w-full object-cover"
                  loading="lazy"
                />
              </button>
              {permitirExcluir ? (
                <button
                  type="button"
                  onClick={() => setExcluindo(f)}
                  aria-label="Apagar foto"
                  className="absolute right-1 top-1 rounded bg-superficie/90 px-1.5 py-0.5 text-xs font-bold text-erro-texto shadow"
                >
                  ✕
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {/* ampliacao simples: a etiqueta so se le de perto */}
      {ampliada ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4"
          onClick={() => setAmpliada(null)}
          role="button"
          tabIndex={-1}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={ampliada.url}
            alt="Foto ampliada"
            className="max-h-full max-w-full rounded object-contain"
          />
        </div>
      ) : null}

      <Confirmacao
        aberto={excluindo !== null}
        titulo="Apagar foto"
        perigo
        mensagem="A foto e prova do que chegou. Apagar e definitivo e fica registrado na auditoria."
        rotuloConfirmar="APAGAR"
        onCancelar={() => setExcluindo(null)}
        onConfirmar={() => {
          const alvo = excluindo;
          setExcluindo(null);
          if (!alvo) return;
          void (async () => {
            const r = await removerFoto(alvo.id);
            if (!r.ok) setErro(r.erro ?? "Nao foi possivel apagar.");
            await carregar();
          })();
        }}
      />
    </div>
  );
}
