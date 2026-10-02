"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { registrarAuditoria } from "./auditoria";
import { BUCKET_FOTOS } from "./constantes";
import type { OrigemFotoPessoa } from "@/lib/tipos/database";

export interface ResultadoFoto {
  ok: boolean;
  erro?: string;
}

/**
 * O arquivo em si vai do NAVEGADOR direto para o Storage - nao passa pelo
 * servidor do Next. Assim escapa do limite de corpo da Vercel e economiza uma
 * viagem numa rede de guarita que costuma ser fraca.
 *
 * Esta acao registra a linha e audita. Se ela falhar, o cliente apaga o arquivo
 * que acabou de subir, para nao deixar orfao no bucket.
 */
export async function registrarFoto(dados: {
  mercadoriaId: number;
  caminho: string;
  bytes?: number;
  largura?: number;
  altura?: number;
}): Promise<ResultadoFoto> {
  await exigirDepartamento("portaria");

  // o caminho e montado pelo cliente; aqui confirmamos que ele aponta para a
  // mercadoria que diz apontar
  if (!dados.caminho.startsWith(`mercadorias/${dados.mercadoriaId}/`)) {
    return { ok: false, erro: "Caminho de arquivo invalido." };
  }

  const supabase = await supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: perfil }, { data: mercadoria }] = await Promise.all([
    supabase.from("profiles").select("login").eq("id", user!.id).maybeSingle(),
    supabase
      .from("portaria_mercadoria")
      .select("destinatario")
      .eq("id", dados.mercadoriaId)
      .maybeSingle(),
  ]);

  if (!mercadoria) return { ok: false, erro: "Mercadoria nao encontrada." };

  const { error } = await supabase.from("portaria_mercadoria_foto").insert({
    mercadoria_id: dados.mercadoriaId,
    caminho: dados.caminho,
    bytes: dados.bytes ?? null,
    largura: dados.largura ?? null,
    altura: dados.altura ?? null,
    usuario_id: user!.id,
    usuario_login: perfil?.login ?? null,
  });

  if (error) return { ok: false, erro: error.message };

  await registrarAuditoria({
    tipo: "MERCADORIA",
    acao: "FOTO ANEXADA",
    registro: String(dados.mercadoriaId),
    detalhe: mercadoria.destinatario,
    dados: { caminho: dados.caminho, bytes: dados.bytes ?? null },
  });

  revalidatePath("/portaria/mercadorias");
  return { ok: true };
}

/**
 * Apagar foto e de qualquer porteiro, e sempre auditado.
 *
 * Mesmo tratamento de "desfazer entrega" (PROJETO-WEB 4.6): operacao comum,
 * reversivel do ponto de vista do fluxo, mas rastreada. Exigir nivel 1 para
 * corrigir um engano de dez segundos seria atrito sem retorno - quem responde
 * pelo ato e a trilha, nao o cadeado.
 */
export async function removerFoto(fotoId: number): Promise<ResultadoFoto> {
  await exigirDepartamento("portaria");

  const supabase = await supabaseServidor();

  const { data: foto } = await supabase
    .from("portaria_mercadoria_foto")
    .select("id, caminho, mercadoria_id")
    .eq("id", fotoId)
    .maybeSingle();
  if (!foto) return { ok: false, erro: "Foto nao encontrada." };

  // A LINHA PRIMEIRO, e conferindo o que saiu.
  //
  // O RLS nao levanta erro quando barra um DELETE: ele simplesmente nao encontra
  // linha, e o PostgREST responde sucesso com zero registros. Sem o `.select()`
  // abaixo, uma exclusao negada passava por bem-sucedida e ainda gravava
  // "FOTO REMOVIDA" na auditoria - trilha mentindo, que e pior que trilha
  // faltando. Aconteceu de verdade: quatro registros falsos antes da correcao
  // da policy.
  const { data: apagadas, error } = await supabase
    .from("portaria_mercadoria_foto")
    .delete()
    .eq("id", fotoId)
    .select("id");

  if (error) return { ok: false, erro: error.message };
  if (!apagadas || apagadas.length === 0) {
    return {
      ok: false,
      erro: "A exclusao foi negada pelo banco. Confirme se voce tem acesso a portaria.",
    };
  }

  // O arquivo depois: se ele falhar agora, sobra um orfao no bucket - lixo que
  // ninguem ve. Na ordem inversa sobraria uma linha apontando para arquivo
  // inexistente, que vira miniatura quebrada na tela de todo mundo.
  const { error: erroArquivo } = await supabase.storage
    .from(BUCKET_FOTOS)
    .remove([foto.caminho]);
  if (erroArquivo) {
    console.warn("[fotos] linha removida, arquivo permaneceu:", foto.caminho, erroArquivo);
  }

  await registrarAuditoria({
    tipo: "MERCADORIA",
    acao: "FOTO REMOVIDA",
    registro: String(foto.mercadoria_id),
    detalhe: foto.caminho,
  });

  revalidatePath("/portaria/mercadorias");
  return { ok: true };
}

/**
 * Foto do motorista. O arquivo ja subiu do navegador para `pessoas/<id>/`,
 * como na foto de mercadoria; aqui so se registra.
 *
 * A linha, o vinculo com a entrada e a auditoria sao da funcao do banco, numa
 * transacao so: se o vinculo for negado, a foto tambem nao fica.
 */
export async function registrarFotoMotorista(dados: {
  pessoaId: number;
  acessoId?: number | null;
  caminho: string;
  origem: OrigemFotoPessoa;
  bytes?: number;
  largura?: number;
  altura?: number;
}): Promise<ResultadoFoto> {
  await exigirDepartamento("portaria");

  if (!dados.caminho.startsWith(`pessoas/${dados.pessoaId}/`)) {
    return { ok: false, erro: "Caminho de arquivo invalido." };
  }
  if (dados.origem !== "WEBCAM" && dados.origem !== "ARQUIVO") {
    return { ok: false, erro: "Origem da foto invalida." };
  }

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("portaria_pessoa_foto_registrar", {
    p_pessoa_id: dados.pessoaId,
    p_caminho: dados.caminho,
    p_origem: dados.origem,
    p_bytes: dados.bytes ?? null,
    p_largura: dados.largura ?? null,
    p_altura: dados.altura ?? null,
    p_acesso_id: dados.acessoId ?? null,
  });

  if (error) return { ok: false, erro: error.message };
  return { ok: true };
}

/**
 * Retira a foto do cadastro do motorista. Nao apaga: os acessos que ja apontam
 * para ela sao documento historico e continuam mostrando o rosto conferido na
 * entrada. Ela so deixa de ser a vigente - a anterior, se houver, volta a valer.
 *
 * A funcao do banco e a unica porta (a tabela nao tem UPDATE) e audita.
 */
export async function retirarFotoMotorista(fotoId: number): Promise<ResultadoFoto> {
  await exigirDepartamento("portaria");

  if (!Number.isInteger(fotoId) || fotoId <= 0) {
    return { ok: false, erro: "Foto invalida." };
  }

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("portaria_pessoa_foto_retirar", { p_foto_id: fotoId });

  if (error) return { ok: false, erro: error.message };
  return { ok: true };
}
