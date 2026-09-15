"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { exigirDepartamento } from "@/lib/auth/sessao";
import { normalizarDocumento, normalizarTexto, placaParaGravar } from "./mascaras";
import { MAX_ACOMPANHANTES } from "./constantes";

export interface Acompanhante {
  documento: string;
  nome: string;
}

export interface DadosEntrada {
  documento: string;
  nome: string;
  celular?: string;
  placa?: string;
  tipoVeiculo?: string;
  empresa?: string;
  prestador?: "SIM" | "NAO" | "";
  agregado?: "SIM" | "NAO" | "";
  acompanhantes?: Acompanhante[];
}

export interface Resultado<T = undefined> {
  ok: boolean;
  erro?: string;
  /** true quando a operacao precisa de confirmacao extra do porteiro */
  conflito?: boolean;
  dados?: T;
}

function simNaoParaBooleano(v: string | undefined): boolean | null {
  if (v === "SIM") return true;
  if (v === "NAO") return false;
  return null; // "nao informado" e um estado real (PROJETO-WEB 6.4)
}

function mensagemDeErro(erro: unknown, padrao: string): string {
  const e = erro as { message?: string; hint?: string } | null;
  return (e?.message || padrao).replace(/^.*?:\s*/, "").trim() || padrao;
}

/**
 * Registrar entrada. Obrigatorios: NOME e RG/CPF - todo o resto e opcional,
 * inclusive a placa (PROJETO-WEB 4.3). A validacao roda aqui e de novo no
 * banco: o cliente nunca e a unica barreira.
 */
export async function registrarEntrada(
  dados: DadosEntrada,
): Promise<Resultado<{ id: number; pessoaId: number | null }>> {
  await exigirDepartamento("portaria");

  const nome = normalizarTexto(dados.nome);
  const documento = (dados.documento ?? "").trim().toUpperCase();

  if (!nome) return { ok: false, erro: "Informe o NOME do motorista." };
  if (!normalizarDocumento(documento)) return { ok: false, erro: "Informe o RG/CPF." };

  const acompanhantes = (dados.acompanhantes ?? [])
    .map((a) => ({
      documento: (a.documento ?? "").trim().toUpperCase(),
      nome: normalizarTexto(a.nome),
    }))
    // compacta sem buracos: quem deixou a aba 2 em branco e digitou na 3 entra
    // como acompanhante 2 (AjudantesPreenchidos do desktop)
    .filter((a) => a.nome || normalizarDocumento(a.documento));

  if (acompanhantes.length > MAX_ACOMPANHANTES) {
    return {
      ok: false,
      erro: `Cada entrada registra no maximo ${MAX_ACOMPANHANTES} ajudantes.`,
    };
  }

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("portaria_registrar_entrada", {
    p_dados: {
      nome,
      documento,
      celular: (dados.celular ?? "").trim(),
      // placa completa vai normalizada; "S/ PLACA" vai como foi digitado
      placa: placaParaGravar(dados.placa),
      tipo_veiculo: normalizarTexto(dados.tipoVeiculo),
      empresa: normalizarTexto(dados.empresa),
      prestador: simNaoParaBooleano(dados.prestador),
      agregado: simNaoParaBooleano(dados.agregado),
      acompanhantes,
    },
  });

  if (error) return { ok: false, erro: mensagemDeErro(error, "Nao foi possivel gravar a entrada.") };

  const id = Number(data);

  // A foto do motorista sobe depois, do navegador, para `pessoas/<pessoa_id>/`.
  // Pessoa nova so ganha id dentro da funcao acima, entao ele volta daqui.
  const { data: acesso } = await supabase
    .from("portaria_acesso")
    .select("pessoa_id")
    .eq("id", id)
    .maybeSingle();

  revalidatePath("/portaria");
  return { ok: true, dados: { id, pessoaId: acesso?.pessoa_id ?? null } };
}

export interface AjusteDeSaida {
  /** ISO. Ausente = agora, o fluxo normal do botao SAIDA. */
  saidaEm?: string;
  /** Obrigatorio quando o horario e informado. */
  motivo?: string;
}

/**
 * Registrar saida. Sem `forcar`, sobrescrever saida existente devolve conflito
 * em vez de gravar calado - o desktop nao impedia (4.5).
 *
 * Com `saidaEm`, grava o horario informado em vez de agora: a energia cai, o
 * computador volta depois e o veiculo ja saiu. O banco recusa horario futuro
 * ou anterior a entrada, e exige o motivo - que vai para a auditoria como
 * SAIDA AJUSTADA, separada da saida de rotina.
 */
export async function registrarSaida(
  acessoId: number,
  forcar = false,
  ajuste: AjusteDeSaida = {},
): Promise<Resultado<{ saidaAnterior: string | null }>> {
  await exigirDepartamento("portaria");

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("portaria_registrar_saida", {
    p_acesso_id: acessoId,
    p_forcar: forcar,
    p_saida_em: ajuste.saidaEm ?? null,
    p_motivo: ajuste.motivo?.trim() || null,
  });

  if (error) return { ok: false, erro: mensagemDeErro(error, "Nao foi possivel registrar a saida.") };

  const r = (data ?? {}) as { ok?: boolean; conflito?: boolean; saida_anterior?: string | null };
  if (r.conflito) {
    return { ok: false, conflito: true, dados: { saidaAnterior: r.saida_anterior ?? null } };
  }

  revalidatePath("/portaria");
  return { ok: true, dados: { saidaAnterior: r.saida_anterior ?? null } };
}

// ---------------------------------------------------------------------------
// MERCADORIAS
// ---------------------------------------------------------------------------

export interface DadosMercadoria {
  destinatario: string;
  empresa?: string;
  entregador?: string;
  observacao?: string;
}

export async function registrarMercadoria(
  dados: DadosMercadoria,
): Promise<Resultado<{ id: number }>> {
  await exigirDepartamento("portaria");

  if (!normalizarTexto(dados.destinatario)) {
    return { ok: false, erro: "Informe o DESTINATARIO." };
  }

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("portaria_mercadoria_registrar", {
    p_dados: {
      destinatario: normalizarTexto(dados.destinatario),
      empresa: normalizarTexto(dados.empresa),
      entregador: normalizarTexto(dados.entregador),
      observacao: (dados.observacao ?? "").trim(),
    },
  });

  if (error) return { ok: false, erro: mensagemDeErro(error, "Nao foi possivel registrar.") };

  revalidatePath("/portaria");
  revalidatePath("/portaria/mercadorias");
  return { ok: true, dados: { id: Number(data) } };
}

export async function entregarMercadoria(id: number, retiradoPor: string): Promise<Resultado> {
  await exigirDepartamento("portaria");

  if (!normalizarTexto(retiradoPor)) {
    return { ok: false, erro: "Informe o nome de quem esta retirando." };
  }

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("portaria_mercadoria_entregar", {
    p_id: id,
    p_retirado_por: normalizarTexto(retiradoPor),
  });

  if (error) return { ok: false, erro: mensagemDeErro(error, "Nao foi possivel dar baixa.") };

  revalidatePath("/portaria");
  revalidatePath("/portaria/mercadorias");
  return { ok: true };
}

/** Reversivel, mas rastreada: a auditoria guarda o que foi apagado (4.6). */
export async function desfazerEntregaMercadoria(id: number): Promise<Resultado> {
  await exigirDepartamento("portaria");

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("portaria_mercadoria_desfazer_entrega", { p_id: id });

  if (error) return { ok: false, erro: mensagemDeErro(error, "Nao foi possivel desfazer.") };

  revalidatePath("/portaria");
  revalidatePath("/portaria/mercadorias");
  return { ok: true };
}
