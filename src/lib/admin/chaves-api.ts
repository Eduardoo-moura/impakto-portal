"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/server";
import { exigirAdministradorPlataforma } from "@/lib/auth/sessao";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import { gerarToken } from "@/lib/api/chave";
import { moduloExpoeApi } from "@/lib/api/catalogo";

export interface ChaveApi {
  id: string;
  nome: string;
  prefixo: string;
  escopo: "leitura" | "escrita";
  ativo: boolean;
  expiraEm: string | null;
  criadoEm: string;
  criadoPorLogin: string | null;
  ultimoUsoEm: string | null;
  totalRequisicoes: number;
  revogadaEm: string | null;
}

export interface ResultadoChave {
  ok: boolean;
  erro?: string;
  /** Aparece UMA unica vez, logo apos a criacao. Nao ha como recuperar depois. */
  token?: string;
}

export async function listarChaves(moduloSlug: string): Promise<ChaveApi[]> {
  await exigirAdministradorPlataforma();
  const admin = supabaseAdmin();

  const { data: dep } = await admin
    .from("departments")
    .select("id")
    .eq("slug", moduloSlug)
    .maybeSingle();
  if (!dep) return [];

  const { data } = await admin
    .from("api_chave")
    .select(
      // string literal unica de proposito: concatenada, o PostgREST perde a tipagem
      "id, nome, prefixo, escopo, ativo, expira_em, criado_em, criado_por_login, ultimo_uso_em, total_requisicoes, revogada_em",
    )
    .eq("department_id", dep.id)
    .order("criado_em", { ascending: false });

  return (data ?? []).map((c) => ({
    id: c.id,
    nome: c.nome,
    prefixo: c.prefixo,
    escopo: c.escopo,
    ativo: c.ativo,
    expiraEm: c.expira_em,
    criadoEm: c.criado_em,
    criadoPorLogin: c.criado_por_login,
    ultimoUsoEm: c.ultimo_uso_em,
    totalRequisicoes: Number(c.total_requisicoes ?? 0),
    revogadaEm: c.revogada_em,
  })) as ChaveApi[];
}

export async function criarChave(dados: {
  moduloSlug: string;
  nome: string;
  /** Dias ate expirar; 0 = sem validade. */
  validadeDias: number;
}): Promise<ResultadoChave> {
  const sessao = await exigirAdministradorPlataforma();

  const nome = dados.nome.trim();
  if (!nome) return { ok: false, erro: "De um nome a chave (ex.: ERP-FISCAL)." };

  if (!moduloExpoeApi(dados.moduloSlug)) {
    return {
      ok: false,
      erro: "Este modulo ainda nao expoe dados por API. A chave nao teria o que ler.",
    };
  }

  const admin = supabaseAdmin();
  const { data: dep } = await admin
    .from("departments")
    .select("id, slug")
    .eq("slug", dados.moduloSlug)
    .maybeSingle();
  if (!dep) return { ok: false, erro: "Modulo nao encontrado." };

  const { token, hash, prefixo } = gerarToken();

  const expiraEm =
    dados.validadeDias > 0
      ? new Date(Date.now() + dados.validadeDias * 86_400_000).toISOString()
      : null;

  const { error } = await admin.from("api_chave").insert({
    nome,
    department_id: dep.id,
    prefixo,
    hash,
    escopo: "leitura", // escrita por API ainda nao existe
    expira_em: expiraEm,
    criado_por: sessao.userId,
    criado_por_login: sessao.perfil?.login ?? null,
  });

  if (error) return { ok: false, erro: error.message };

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: "CHAVE API CRIADA",
    registro: `${dep.slug}:${prefixo}`,
    detalhe: `${nome} | leitura | ${expiraEm ? `expira em ${dados.validadeDias} dias` : "sem validade"}`,
  });

  revalidatePath(`/${dados.moduloSlug}`);
  // o token so existe aqui, nesta resposta
  return { ok: true, token };
}

export async function revogarChave(chaveId: string): Promise<ResultadoChave> {
  const sessao = await exigirAdministradorPlataforma();
  const admin = supabaseAdmin();

  const { data: chave } = await admin
    .from("api_chave")
    .select("id, nome, prefixo, revogada_em, departments(slug)")
    .eq("id", chaveId)
    .maybeSingle();

  if (!chave) return { ok: false, erro: "Chave nao encontrada." };
  if (chave.revogada_em) return { ok: false, erro: "Esta chave ja foi revogada." };

  const { error } = await admin
    .from("api_chave")
    .update({
      ativo: false,
      revogada_em: new Date().toISOString(),
      revogada_por_login: sessao.perfil?.login ?? null,
    })
    .eq("id", chaveId);

  if (error) return { ok: false, erro: error.message };

  const slug = (chave as unknown as { departments: { slug: string } | null }).departments?.slug;

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: "CHAVE API REVOGADA",
    registro: `${slug ?? "?"}:${chave.prefixo}`,
    detalhe: chave.nome,
  });

  if (slug) revalidatePath(`/${slug}`);
  return { ok: true };
}
