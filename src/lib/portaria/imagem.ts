import { FOTO_LADO_MAXIMO, FOTO_QUALIDADE } from "./constantes";

/**
 * Compressao da foto ANTES de subir.
 *
 * Celular moderno tira foto de 4 a 8 MB. Na rede da guarita isso e uma espera
 * longa e, no plano free do Supabase, 1 GB acaba em duas centenas de fotos.
 * Reduzida para 1600 px no maior lado e gravada em WebP 0.8, fica com algumas
 * centenas de KB - o suficiente para ler etiqueta, enxergar avaria e conferir
 * rosto. WebP porque, na mesma qualidade visual, ocupa menos que JPEG.
 *
 * Safari (Mac e iPhone) nunca codificou WebP no canvas: pede-se WebP e ele
 * devolve PNG, calado, sem erro. Por isso o tipo do blob e conferido, e nesse
 * caso a codificacao cai para o libwebp em WebAssembly (@jsquash/webp),
 * carregado so quando precisa - Chrome, Edge e Firefox nunca baixam o WASM.
 *
 * NUNCA lanca. Se o navegador nao souber decodificar a imagem - HEIC de iPhone
 * antigo, formato exotico, `createImageBitmap` ausente - devolve o arquivo
 * original. Foto grande e melhor que foto nenhuma; falhar aqui seria perder o
 * registro do que chegou por causa de um detalhe de formato.
 */
export interface FotoPreparada {
  arquivo: Blob;
  tipo: string;
  extensao: string;
  largura: number;
  altura: number;
  bytes: number;
  /** true quando a compressao nao rolou e o original subiu como veio. */
  original: boolean;
}

const EXTENSOES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

function extensaoDe(tipo: string, nome: string): string {
  if (EXTENSOES[tipo]) return EXTENSOES[tipo];
  const doNome = nome.split(".").pop()?.toLowerCase();
  return doNome && doNome.length <= 5 ? doNome : "bin";
}

function blobDoCanvas(
  tela: HTMLCanvasElement,
  tipo: string,
  qualidade: number,
): Promise<Blob | null> {
  return new Promise((resolve) => tela.toBlob(resolve, tipo, qualidade));
}

/** libwebp em WebAssembly, para o navegador que nao codifica WebP sozinho. */
async function webpPorWasm(pixels: ImageData, qualidade: number): Promise<Blob | null> {
  try {
    const { encode } = await import("@jsquash/webp");
    const bytes = await encode(pixels, { quality: Math.round(qualidade * 100) });
    return new Blob([bytes], { type: "image/webp" });
  } catch {
    return null;
  }
}

export async function comprimirImagem(
  origem: File,
  ladoMaximo = FOTO_LADO_MAXIMO,
  qualidade = FOTO_QUALIDADE,
): Promise<FotoPreparada> {
  const semTratamento = (): FotoPreparada => ({
    arquivo: origem,
    tipo: origem.type || "image/jpeg",
    extensao: extensaoDe(origem.type, origem.name),
    largura: 0,
    altura: 0,
    bytes: origem.size,
    original: true,
  });

  if (typeof createImageBitmap !== "function") return semTratamento();

  let bitmap: ImageBitmap;
  try {
    // `imageOrientation` respeita o EXIF: sem isso, foto tirada em pe chega
    // deitada. Navegador que nao conheca a opcao simplesmente a ignora.
    bitmap = await createImageBitmap(origem, { imageOrientation: "from-image" });
  } catch {
    return semTratamento();
  }

  try {
    const escala = Math.min(1, ladoMaximo / Math.max(bitmap.width, bitmap.height));
    const largura = Math.max(1, Math.round(bitmap.width * escala));
    const altura = Math.max(1, Math.round(bitmap.height * escala));

    const tela = document.createElement("canvas");
    tela.width = largura;
    tela.height = altura;

    const ctx = tela.getContext("2d");
    if (!ctx) return semTratamento();

    ctx.drawImage(bitmap, 0, 0, largura, altura);

    const nativo = await blobDoCanvas(tela, "image/webp", qualidade);
    // conferir o TIPO, nao so a existencia: o Safari entrega PNG no lugar
    const arquivo =
      nativo?.type === "image/webp"
        ? nativo
        : await webpPorWasm(ctx.getImageData(0, 0, largura, altura), qualidade);

    if (arquivo) {
      return {
        arquivo,
        tipo: "image/webp",
        extensao: "webp",
        largura,
        altura,
        bytes: arquivo.size,
        original: false,
      };
    }

    // O WASM nao carregou (rede caiu no meio, navegador sem WebAssembly). JPEG
    // reduzido ainda e muito melhor que o original de 5 MB na rede da guarita.
    const jpeg = await blobDoCanvas(tela, "image/jpeg", qualidade);
    if (!jpeg) return semTratamento();

    return {
      arquivo: jpeg,
      tipo: "image/jpeg",
      extensao: "jpg",
      largura,
      altura,
      bytes: jpeg.size,
      original: false,
    };
  } catch {
    return semTratamento();
  } finally {
    bitmap.close();
  }
}

/**
 * Identificador do arquivo.
 *
 * `crypto.randomUUID()` so existe em contexto seguro (HTTPS ou localhost) -
 * pelo IP da rede local, que e exatamente como o celular alcanca o sistema em
 * teste, ele e `undefined` e derruba o envio. `getRandomValues` funciona em
 * qualquer contexto, entao montamos o UUID v4 a mao a partir dele.
 */
export function identificadorDeArquivo(): string {
  const c = globalThis.crypto;

  if (typeof c?.randomUUID === "function") return c.randomUUID();

  if (typeof c?.getRandomValues === "function") {
    const b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; // versao 4
    b[8] = (b[8] & 0x3f) | 0x80; // variante
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
