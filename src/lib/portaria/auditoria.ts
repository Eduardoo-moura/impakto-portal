// Modulo exclusivo de servidor (importa next/headers via supabaseServidor).
import { supabaseServidor, supabaseAdmin } from "@/lib/supabase/server";
import type { Json, TipoAuditoria } from "@/lib/tipos/database";

export interface EventoAuditoria {
  tipo: TipoAuditoria;
  acao: string;
  registro?: string | null;
  detalhe?: string | null;
  dados?: Json | null;
}

/**
 * Trilha append-only. Nunca lanca para a tela: se a gravacao falhar, a operacao
 * de negocio segue (PROJETO-WEB 4.7). Auditoria que derruba a operacao vira
 * incentivo para desliga-la.
 */
export async function registrarAuditoria(evento: EventoAuditoria): Promise<void> {
  try {
    const supabase = await supabaseServidor();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const { data: perfil } = await supabase
      .from("profiles")
      .select("login, full_name")
      .eq("id", user.id)
      .maybeSingle();

    await supabase.from("portaria_auditoria").insert({
      usuario_id: user.id,
      usuario_login: perfil?.login ?? user.email ?? null,
      // congela o nome de exibicao: a trilha nao muda se o usuario for renomeado
      usuario_nome: perfil?.full_name ?? perfil?.login ?? null,
      tipo: evento.tipo,
      acao: evento.acao,
      registro: evento.registro ?? null,
      detalhe: evento.detalhe ?? null,
      dados: evento.dados ?? null,
    });
  } catch (erro) {
    console.warn("[auditoria] falha ao gravar evento", evento.acao, erro);
  }
}

/**
 * LOGIN RECUSADO acontece antes de existir sessao - equivalente ao
 * `RegistrarComo(login, nome, ...)` do Auditoria.cs. Precisa da service role.
 */
export async function registrarLoginRecusado(login: string, motivo: string): Promise<void> {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
    await supabaseAdmin()
      .from("portaria_auditoria")
      .insert({
        usuario_id: null,
        usuario_login: login.toUpperCase(),
        usuario_nome: null,
        tipo: "ACESSO",
        acao: "LOGIN RECUSADO",
        registro: login.toUpperCase(),
        detalhe: motivo,
      });
  } catch (erro) {
    console.warn("[auditoria] falha ao gravar login recusado", erro);
  }
}
