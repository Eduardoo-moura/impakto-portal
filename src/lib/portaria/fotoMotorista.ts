import { supabaseNavegador } from "@/lib/supabase/client";
import type { OrigemFotoPessoa } from "@/lib/tipos/database";
import { registrarFotoMotorista } from "./fotos";
import { BUCKET_FOTOS } from "./constantes";
import { identificadorDeArquivo, type FotoPreparada } from "./imagem";

/** Foto escolhida na tela e ainda nao enviada. */
export interface FotoEscolhida {
  preparada: FotoPreparada;
  origem: OrigemFotoPessoa;
  /** object URL da miniatura; quem descarta a foto revoga. */
  previa: string;
}

export interface FotoVigente {
  id: number;
  caminho: string;
  criadoEm: string;
  url: string | null;
}

/** Bucket privado: a foto so abre com URL assinada de curta duracao. */
export async function urlDaFoto(caminho: string): Promise<string | null> {
  const { data } = await supabaseNavegador()
    .storage.from(BUCKET_FOTOS)
    .createSignedUrl(caminho, 3600);
  return data?.signedUrl ?? null;
}

/**
 * Foto vigente do cadastro: a mais recente nao retirada da pessoa com este
 * documento.
 *
 * Duas consultas simples em vez de embed: `portaria_acesso` aponta para a
 * pessoa e para a foto, e o PostgREST pode enxergar mais de um caminho entre
 * as duas tabelas.
 */
export async function buscarFotoVigente(documentoNorm: string): Promise<FotoVigente | null> {
  const supabase = supabaseNavegador();

  const { data: pessoa } = await supabase
    .from("portaria_pessoa")
    .select("id")
    .eq("documento_norm", documentoNorm)
    .maybeSingle();
  if (!pessoa) return null;

  // foto retirada do cadastro (0020) continua no historico dos acessos, mas
  // nao vale mais para conferir quem chega
  const { data: foto } = await supabase
    .from("portaria_pessoa_foto")
    .select("id, caminho, criado_em")
    .eq("pessoa_id", pessoa.id)
    .is("retirada_em", null)
    .order("criado_em", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!foto) return null;

  return {
    id: foto.id,
    caminho: foto.caminho,
    criadoEm: foto.criado_em,
    url: await urlDaFoto(foto.caminho),
  };
}

/**
 * Envia a foto e vincula a entrada recem-gravada. Nunca lanca.
 *
 * Arquivo primeiro, linha depois - e se a linha falhar, o arquivo sai do
 * bucket. Mesma regra da GaleriaFotos: orfao no Storage e lixo que ninguem ve.
 */
export async function enviarFotoMotorista(dados: {
  pessoaId: number;
  acessoId: number;
  foto: FotoEscolhida;
}): Promise<{ ok: boolean; erro?: string }> {
  const supabase = supabaseNavegador();
  const { preparada, origem } = dados.foto;
  const caminho = `pessoas/${dados.pessoaId}/${identificadorDeArquivo()}.${preparada.extensao}`;

  try {
    const { error: erroEnvio } = await supabase.storage
      .from(BUCKET_FOTOS)
      .upload(caminho, preparada.arquivo, { contentType: preparada.tipo, upsert: false });

    if (erroEnvio) {
      return {
        ok: false,
        erro: preparada.original
          ? `${erroEnvio.message} (o formato ${preparada.tipo || "desconhecido"} pode nao ser aceito)`
          : erroEnvio.message,
      };
    }

    const r = await registrarFotoMotorista({
      pessoaId: dados.pessoaId,
      acessoId: dados.acessoId,
      caminho,
      origem,
      bytes: preparada.bytes,
      largura: preparada.largura,
      altura: preparada.altura,
    });

    if (!r.ok) {
      await supabase.storage.from(BUCKET_FOTOS).remove([caminho]);
      return { ok: false, erro: r.erro };
    }
    return { ok: true };
  } catch (falha) {
    return { ok: false, erro: falha instanceof Error ? falha.message : String(falha) };
  }
}
