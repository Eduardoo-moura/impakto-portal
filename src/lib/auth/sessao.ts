import { redirect } from "next/navigation";
import { supabaseServidor } from "@/lib/supabase/server";
import type { DepartmentRow, PapelDepartamento, ProfileRow } from "@/lib/tipos/database";

export interface DepartamentoDoUsuario extends DepartmentRow {
  role: PapelDepartamento;
}

export interface SessaoAtual {
  userId: string;
  email: string | null;
  perfil: ProfileRow | null;
  departamentos: DepartamentoDoUsuario[];
  /**
   * Fornecedor do portal de recebimento: autentica no mesmo Auth, mas nao tem
   * perfil nem departamento. Nunca entra nas telas internas.
   */
  ehFornecedor: boolean;
}

/** Nome exibido na barra: "USUARIO: <nome>" do desktop. */
export function nomeExibicao(sessao: SessaoAtual): string {
  return (
    sessao.perfil?.full_name ||
    sessao.perfil?.login ||
    sessao.email?.split("@")[0] ||
    "USUARIO"
  ).toUpperCase();
}

/** Sessao + perfil + departamentos autorizados. Null se nao houver usuario. */
export async function obterSessao(): Promise<SessaoAtual | null> {
  const supabase = await supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: perfil }, { data: vinculos }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("user_departments")
      .select("role, departments(*)")
      .eq("user_id", user.id),
  ]);

  const departamentos: DepartamentoDoUsuario[] = (vinculos ?? [])
    .map((v) => {
      const dep = (v as unknown as { departments: DepartmentRow | null }).departments;
      return dep ? { ...dep, role: (v as { role: PapelDepartamento }).role } : null;
    })
    .filter((d): d is DepartamentoDoUsuario => d !== null && d.active)
    .sort((a, b) => a.ordem - b.ordem);

  // Administrador da plataforma enxerga todos os modulos ativos.
  if (perfil?.is_platform_admin) {
    const { data: todos } = await supabase
      .from("departments")
      .select("*")
      .eq("active", true)
      .order("ordem");
    for (const dep of todos ?? []) {
      if (!departamentos.some((d) => d.id === dep.id)) {
        departamentos.push({ ...dep, role: "admin" });
      }
    }
    departamentos.sort((a, b) => a.ordem - b.ordem);
  }

  // So quem nao tem perfil pode ser fornecedor - a consulta extra fica fora
  // do caminho de todo usuario interno.
  let ehFornecedor = false;
  if (!perfil) {
    const { data: acesso } = await supabase
      .from("recebimento_fornecedor_acesso")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    ehFornecedor = !!acesso;
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    perfil: perfil ?? null,
    departamentos,
    ehFornecedor,
  };
}

/**
 * Para onde levar o usuario depois do login.
 *
 * Com um unico modulo autorizado, o portal seria uma tela de escolha com uma
 * opcao so - um clique a mais no comeco de cada turno. Nesse caso entra direto.
 * O portal continua alcancavel pela URL e pelo logo da barra.
 */
export function rotaInicial(sessao: SessaoAtual): string {
  if (sessao.ehFornecedor) return "/fornecedor";
  if (sessao.perfil?.is_platform_admin) return "/portal";
  return sessao.departamentos.length === 1
    ? `/${sessao.departamentos[0].slug}`
    : "/portal";
}

export async function exigirSessao(): Promise<SessaoAtual> {
  const sessao = await obterSessao();
  if (!sessao) redirect("/login");
  // Toda tela interna passa por aqui: o fornecedor e devolvido ao portal dele.
  if (sessao.ehFornecedor) redirect("/fornecedor");
  if (sessao.perfil && !sessao.perfil.active) redirect("/login?erro=inativo");
  return sessao;
}

/**
 * Guarda da area de administracao do portal. Separada de `exigirDepartamento`
 * porque administrar gente nao e um departamento: e a plataforma inteira.
 */
export async function exigirAdministradorPlataforma(): Promise<SessaoAtual> {
  const sessao = await exigirSessao();
  if (!sessao.perfil?.is_platform_admin) redirect("/portal?negado=administracao");
  return sessao;
}

export interface AcessoAoModulo {
  sessao: SessaoAtual;
  departamento: DepartamentoDoUsuario;
  /** true = nivel 1 do desktop (cadastro de usuarios e auditoria) */
  ehAdmin: boolean;
}

/**
 * Guarda de modulo. Tentar a URL direta de um departamento nao autorizado
 * resulta em bloqueio (PROMPT secao 7), e o RLS repete a barreira no banco.
 */
export async function exigirDepartamento(slug: string): Promise<AcessoAoModulo> {
  const sessao = await exigirSessao();
  const departamento = sessao.departamentos.find((d) => d.slug === slug);
  if (!departamento) redirect(`/portal?negado=${encodeURIComponent(slug)}`);

  return {
    sessao,
    departamento,
    ehAdmin: departamento.role === "admin" || Boolean(sessao.perfil?.is_platform_admin),
  };
}
