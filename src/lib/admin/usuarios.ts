"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/server";
import { exigirAdministradorPlataforma } from "@/lib/auth/sessao";
import { registrarAuditoria } from "@/lib/portaria/auditoria";
import { DOMINIO_LOGIN, SENHA_MINIMA } from "@/lib/portaria/constantes";
import type { DepartmentRow, PapelDepartamento, ProfileRow } from "@/lib/tipos/database";

export interface VinculoDepartamento {
  departmentId: string;
  role: PapelDepartamento;
}

export interface UsuarioDoPortal {
  id: string;
  login: string | null;
  nome: string | null;
  email: string | null;
  ativo: boolean;
  ehAdminPlataforma: boolean;
  trocarSenha: boolean;
  ultimoLogin: string | null;
  criadoEm: string;
  vinculos: VinculoDepartamento[];
}

export interface Resultado {
  ok: boolean;
  erro?: string;
  aviso?: string;
}

/**
 * Todas as escritas desta tela usam a service role, DEPOIS de confirmar que
 * quem chamou e administrador da plataforma. O RLS sozinho nao bastaria: criar
 * usuario no Auth e operacao da Admin API, que nao passa por policy.
 */

export async function listarDepartamentos(): Promise<DepartmentRow[]> {
  await exigirAdministradorPlataforma();
  const { data } = await supabaseAdmin()
    .from("departments")
    .select("*")
    .order("ordem");
  return data ?? [];
}

export async function listarUsuariosDoPortal(): Promise<UsuarioDoPortal[]> {
  await exigirAdministradorPlataforma();
  const admin = supabaseAdmin();

  const [{ data: perfis }, { data: vinculos }] = await Promise.all([
    admin.from("profiles").select("*").order("login"),
    admin.from("user_departments").select("user_id, department_id, role"),
  ]);

  const porUsuario = new Map<string, VinculoDepartamento[]>();
  for (const v of vinculos ?? []) {
    const lista = porUsuario.get(v.user_id) ?? [];
    lista.push({ departmentId: v.department_id, role: v.role as PapelDepartamento });
    porUsuario.set(v.user_id, lista);
  }

  return (perfis ?? []).map((p) => ({
    id: p.id,
    login: p.login,
    nome: p.full_name,
    email: p.email,
    ativo: p.active,
    ehAdminPlataforma: p.is_platform_admin,
    trocarSenha: p.must_change_password,
    ultimoLogin: p.last_login_at,
    criadoEm: p.created_at,
    vinculos: porUsuario.get(p.id) ?? [],
  }));
}

/** O portal nunca pode ficar sem nenhum administrador de plataforma ativo. */
async function outroAdminDaPlataformaAtivo(idExcluido: string): Promise<boolean> {
  const { count } = await supabaseAdmin()
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("is_platform_admin", true)
    .eq("active", true)
    .neq("id", idExcluido);
  return (count ?? 0) > 0;
}

async function nomesDosDepartamentos(ids: string[]): Promise<string> {
  if (ids.length === 0) return "nenhum";
  const { data } = await supabaseAdmin().from("departments").select("slug").in("id", ids);
  return (data ?? []).map((d) => d.slug.toUpperCase()).join(", ");
}

// ---------------------------------------------------------------------------

export interface DadosNovoUsuario {
  login: string;
  nome: string;
  email?: string;
  senha: string;
  ehAdminPlataforma: boolean;
  vinculos: VinculoDepartamento[];
}

export async function criarUsuarioDoPortal(dados: DadosNovoUsuario): Promise<Resultado> {
  await exigirAdministradorPlataforma();

  const login = dados.login.trim().toUpperCase();
  if (!login) return { ok: false, erro: "Informe o login." };
  if (/\s/.test(login)) return { ok: false, erro: "O login nao pode ter espacos." };
  if (dados.senha.length < SENHA_MINIMA) {
    return { ok: false, erro: `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.` };
  }
  if (dados.vinculos.length === 0 && !dados.ehAdminPlataforma) {
    return {
      ok: false,
      erro: "Escolha pelo menos um setor — sem setor o usuario entra e nao ve nada.",
    };
  }

  const admin = supabaseAdmin();

  const emailInformado = (dados.email ?? "").trim().toLowerCase();
  const email = emailInformado || `${login.toLowerCase()}@${DOMINIO_LOGIN}`;

  const { data: jaExiste } = await admin
    .from("profiles")
    .select("id")
    .eq("login", login)
    .maybeSingle();
  if (jaExiste) return { ok: false, erro: `Ja existe um usuario com o login ${login}.` };

  const { data: criado, error } = await admin.auth.admin.createUser({
    email,
    password: dados.senha,
    email_confirm: true,
    user_metadata: {
      login,
      full_name: dados.nome.trim().toUpperCase(),
      must_change_password: true,
    },
  });

  if (error || !criado.user) {
    return { ok: false, erro: error?.message ?? "Nao foi possivel criar o usuario." };
  }

  // o trigger ja criou o perfil; aqui ajustamos o que so a tela sabe
  await admin
    .from("profiles")
    .update({
      login,
      full_name: dados.nome.trim().toUpperCase() || login,
      is_platform_admin: dados.ehAdminPlataforma,
      must_change_password: true,
      active: true,
    })
    .eq("id", criado.user.id);

  if (dados.vinculos.length > 0) {
    await admin.from("user_departments").insert(
      dados.vinculos.map((v) => ({
        user_id: criado.user!.id,
        department_id: v.departmentId,
        role: v.role,
      })),
    );
  }

  await registrarAuditoria({
    tipo: "USUARIO",
    acao: "USUARIO CRIADO",
    registro: login,
    detalhe:
      `setores: ${await nomesDosDepartamentos(dados.vinculos.map((v) => v.departmentId))}` +
      (dados.ehAdminPlataforma ? " | administrador da plataforma" : ""),
    dados: { email, vinculos: dados.vinculos.length },
  });

  revalidatePath("/admin/usuarios");
  return {
    ok: true,
    aviso: `${login} criado. A senha e trocada no primeiro acesso.`,
  };
}

// ---------------------------------------------------------------------------

export interface DadosAlteracao {
  id: string;
  nome?: string;
  email?: string;
  ativo?: boolean;
  ehAdminPlataforma?: boolean;
  /** Em branco mantem a senha atual (comportamento do desktop). */
  senha?: string;
}

/** Suficiente para pegar erro de digitacao; quem valida de verdade e o Auth. */
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function alterarUsuarioDoPortal(dados: DadosAlteracao): Promise<Resultado> {
  await exigirAdministradorPlataforma();
  const admin = supabaseAdmin();

  const { data: perfil } = await admin
    .from("profiles")
    .select("*")
    .eq("id", dados.id)
    .maybeSingle();
  if (!perfil) return { ok: false, erro: "Usuario nao encontrado." };

  const perdendoPoder =
    (dados.ativo === false || dados.ehAdminPlataforma === false) && perfil.is_platform_admin;
  if (perdendoPoder && !(await outroAdminDaPlataformaAtivo(dados.id))) {
    return {
      ok: false,
      erro: "Este e o unico administrador da plataforma ativo. Promova outro antes.",
    };
  }

  // --- e-mail: muda no Auth primeiro; o perfil so acompanha se aquilo der certo
  const emailNovo = (dados.email ?? "").trim().toLowerCase();
  const emailMudou = !!emailNovo && emailNovo !== (perfil.email ?? "").toLowerCase();

  if (emailNovo && !FORMATO_EMAIL.test(emailNovo)) {
    return { ok: false, erro: "E-mail invalido." };
  }

  if (emailMudou) {
    const { error } = await admin.auth.admin.updateUserById(dados.id, {
      email: emailNovo,
      email_confirm: true, // trocado por administrador: nao fica pendente
    });
    if (error) {
      return {
        ok: false,
        erro: error.message.includes("already")
          ? "Ja existe um usuario com este e-mail."
          : error.message,
      };
    }
  }

  const campos: Partial<ProfileRow> = {};
  if (dados.nome !== undefined) campos.full_name = dados.nome.trim().toUpperCase();
  if (emailMudou) campos.email = emailNovo;
  if (dados.ativo !== undefined) campos.active = dados.ativo;
  if (dados.ehAdminPlataforma !== undefined) campos.is_platform_admin = dados.ehAdminPlataforma;

  if (Object.keys(campos).length > 0) {
    await admin.from("profiles").update(campos).eq("id", dados.id);
  }

  if (emailMudou) {
    await registrarAuditoria({
      tipo: "USUARIO",
      acao: "EMAIL ALTERADO",
      registro: perfil.login,
      detalhe: `${perfil.email ?? "—"} -> ${emailNovo}`,
    });
  }

  if (dados.senha) {
    if (dados.senha.length < SENHA_MINIMA) {
      return { ok: false, erro: `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.` };
    }
    const { error } = await admin.auth.admin.updateUserById(dados.id, { password: dados.senha });
    if (error) return { ok: false, erro: error.message };
    await admin.from("profiles").update({ must_change_password: true }).eq("id", dados.id);
    await registrarAuditoria({
      tipo: "USUARIO",
      acao: "SENHA ALTERADA",
      registro: perfil.login,
    });
  }

  if (dados.ativo !== undefined) {
    await registrarAuditoria({
      tipo: "USUARIO",
      acao: dados.ativo ? "USUARIO ATIVADO" : "USUARIO DESATIVADO",
      registro: perfil.login,
    });
  }
  if (dados.ehAdminPlataforma !== undefined) {
    await registrarAuditoria({
      tipo: "USUARIO",
      acao: "NIVEL ALTERADO",
      registro: perfil.login,
      detalhe: dados.ehAdminPlataforma
        ? "promovido a administrador da plataforma"
        : "deixou de ser administrador da plataforma",
    });
  }
  if (dados.nome !== undefined) {
    await registrarAuditoria({
      tipo: "USUARIO",
      acao: "USUARIO ALTERADO",
      registro: perfil.login,
      detalhe: `nome: ${perfil.full_name ?? "—"} -> ${dados.nome.trim().toUpperCase()}`,
    });
  }

  revalidatePath("/admin/usuarios");
  return { ok: true };
}

// ---------------------------------------------------------------------------

/**
 * Substitui os setores do usuario pelo conjunto informado.
 * Tirar um setor nao apaga nada do que ele registrou: os acessos guardam o
 * login em `usuario_entrada_login` justamente para sobreviver a isso.
 */
export async function definirSetoresDoUsuario(
  userId: string,
  vinculos: VinculoDepartamento[],
): Promise<Resultado> {
  await exigirAdministradorPlataforma();
  const admin = supabaseAdmin();

  const { data: perfil } = await admin
    .from("profiles")
    .select("login, is_platform_admin")
    .eq("id", userId)
    .maybeSingle();
  if (!perfil) return { ok: false, erro: "Usuario nao encontrado." };

  if (vinculos.length === 0 && !perfil.is_platform_admin) {
    return {
      ok: false,
      erro: "Sem nenhum setor o usuario entra e nao ve nada. Inative-o em vez disso.",
    };
  }

  const { data: atuais } = await admin
    .from("user_departments")
    .select("department_id, role")
    .eq("user_id", userId);

  const antes = new Map((atuais ?? []).map((v) => [v.department_id, v.role]));
  const depois = new Map(vinculos.map((v) => [v.departmentId, v.role]));

  const removidos = [...antes.keys()].filter((id) => !depois.has(id));
  if (removidos.length > 0) {
    await admin
      .from("user_departments")
      .delete()
      .eq("user_id", userId)
      .in("department_id", removidos);
  }

  if (vinculos.length > 0) {
    await admin.from("user_departments").upsert(
      vinculos.map((v) => ({
        user_id: userId,
        department_id: v.departmentId,
        role: v.role,
      })),
      { onConflict: "user_id,department_id" },
    );
  }

  const mudouPapel = vinculos.filter((v) => antes.has(v.departmentId) && antes.get(v.departmentId) !== v.role);
  const adicionados = vinculos.filter((v) => !antes.has(v.departmentId));

  if (removidos.length || adicionados.length || mudouPapel.length) {
    await registrarAuditoria({
      tipo: "USUARIO",
      acao: "SETORES ALTERADOS",
      registro: perfil.login,
      detalhe:
        [
          adicionados.length
            ? `+ ${await nomesDosDepartamentos(adicionados.map((v) => v.departmentId))}`
            : null,
          removidos.length ? `- ${await nomesDosDepartamentos(removidos)}` : null,
          mudouPapel.length
            ? `nivel alterado em ${await nomesDosDepartamentos(mudouPapel.map((v) => v.departmentId))}`
            : null,
        ]
          .filter(Boolean)
          .join(" | ") || "sem mudanca",
    });
  }

  revalidatePath("/admin/usuarios");
  revalidatePath("/portal");
  return { ok: true };
}
