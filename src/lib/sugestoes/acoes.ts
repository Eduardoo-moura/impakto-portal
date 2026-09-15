"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { exigirAdministradorPlataforma, exigirSessao } from "@/lib/auth/sessao";
import type { SituacaoSugestao } from "@/lib/tipos/database";
import {
  SITUACOES_SUGESTAO,
  TEXTO_MAXIMO_SUGESTAO,
  TEXTO_MINIMO_SUGESTAO,
} from "./constantes";

export interface ResultadoSugestao {
  ok: boolean;
  erro?: string;
}

/**
 * Nova sugestao. Autor, situacao e datas nao vem daqui: o gatilho do banco
 * preenche com quem esta logado, e o grant por coluna so deixa gravar
 * modulo, pagina e texto.
 */
export async function criarSugestao(dados: {
  texto: string;
  pagina: string;
}): Promise<ResultadoSugestao> {
  await exigirSessao();

  const texto = (dados.texto ?? "").trim();
  if (texto.length < TEXTO_MINIMO_SUGESTAO) {
    return { ok: false, erro: `Escreva pelo menos ${TEXTO_MINIMO_SUGESTAO} caracteres.` };
  }
  if (texto.length > TEXTO_MAXIMO_SUGESTAO) {
    return { ok: false, erro: `A sugestao passa de ${TEXTO_MAXIMO_SUGESTAO} caracteres.` };
  }

  // So o caminho: a query string pode carregar filtro de relatorio com nome ou
  // documento de alguem, e isso nao tem o que fazer numa sugestao.
  const pagina = (dados.pagina ?? "").split(/[?#]/)[0].slice(0, 300) || "/";
  const segmento = (pagina.split("/")[1] ?? "").toLowerCase();
  const modulo = /^[a-z0-9-]{1,40}$/.test(segmento) ? segmento : "portal";

  const supabase = await supabaseServidor();
  const { error } = await supabase.from("sugestao").insert({ texto, pagina, modulo });
  if (error) return { ok: false, erro: error.message };

  revalidatePath("/admin/sugestoes");
  return { ok: true };
}

/** Situacao e resposta. Exclusivo do administrador da plataforma. */
export async function tratarSugestao(
  id: number,
  dados: { situacao: SituacaoSugestao; resposta: string },
): Promise<ResultadoSugestao> {
  await exigirAdministradorPlataforma();

  if (!SITUACOES_SUGESTAO.some((s) => s.valor === dados.situacao)) {
    return { ok: false, erro: "Situacao invalida." };
  }
  const resposta = (dados.resposta ?? "").trim();
  if (resposta.length > TEXTO_MAXIMO_SUGESTAO) {
    return { ok: false, erro: `A resposta passa de ${TEXTO_MAXIMO_SUGESTAO} caracteres.` };
  }

  const supabase = await supabaseServidor();
  // O `.select` de volta confere o que mudou: update barrado pelo RLS nao da
  // erro, so nao encontra linha (mesma armadilha de removerFoto).
  const { data, error } = await supabase
    .from("sugestao")
    .update({ situacao: dados.situacao, resposta: resposta || null })
    .eq("id", id)
    .select("id");

  if (error) return { ok: false, erro: error.message };
  if (!data || data.length === 0) {
    return { ok: false, erro: "A alteracao foi negada pelo banco." };
  }

  revalidatePath("/admin/sugestoes");
  return { ok: true };
}

/**
 * Excluir. Quem pode e o banco que decide (0015): o administrador exclui
 * qualquer uma; quem escreveu, so a propria e so enquanto a administracao nao
 * mexeu nela.
 */
export async function excluirSugestao(id: number): Promise<ResultadoSugestao> {
  await exigirSessao();

  const supabase = await supabaseServidor();
  // mesma armadilha do update: DELETE barrado pelo RLS responde sucesso com
  // zero linhas, entao confere o que saiu
  const { data, error } = await supabase.from("sugestao").delete().eq("id", id).select("id");

  if (error) return { ok: false, erro: error.message };
  if (!data || data.length === 0) {
    return {
      ok: false,
      erro: "Nao foi possivel excluir: a administracao ja mexeu nesta sugestao.",
    };
  }

  revalidatePath("/admin/sugestoes");
  return { ok: true };
}
