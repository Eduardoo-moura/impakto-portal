import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServidor } from "@/lib/supabase/server";
import { registrarPedidoDeSenha } from "@/lib/portaria/auditoria";

/**
 * Porta de entrada dos links que chegam por e-mail (hoje so o de redefinicao
 * de senha).
 *
 * O link traz `token_hash`, nao o `code` do fluxo PKCE: o PKCE guarda um
 * verificador em cookie do navegador que PEDIU o link, e o porteiro pede no
 * computador da portaria e abre o e-mail no celular. Com `verifyOtp` o link
 * vale em qualquer aparelho - ele mesmo e a prova.
 *
 * A rota e publica no middleware (`/auth`): quem chega aqui ainda nao tem
 * sessao - e exatamente isso que ela vem resolver.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const tipo = searchParams.get("type") as EmailOtpType | null;

  const paraLogin = (erro: string) => NextResponse.redirect(new URL(`/login?erro=${erro}`, origin));

  if (!tokenHash || !tipo) return paraLogin("link-invalido");

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.auth.verifyOtp({ type: tipo, token_hash: tokenHash });

  // Link expirado (1 hora, por padrao) ou ja usado uma vez.
  if (error || !data.user) return paraLogin("link-expirado");

  // O link cria sessao de verdade. Usuario desligado nao volta a entrar por
  // um e-mail antigo so porque a caixa dele ainda existe.
  const { data: perfil } = await supabase
    .from("profiles")
    .select("active, login")
    .eq("id", data.user.id)
    .maybeSingle();

  if (perfil && !perfil.active) {
    await supabase.auth.signOut();
    return paraLogin("inativo");
  }

  // Fornecedor nao tem perfil: quem diz se ele esta ativo e o acesso.
  if (!perfil) {
    const { data: acesso } = await supabase
      .from("recebimento_fornecedor_acesso")
      .select("ativo")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (acesso && !acesso.ativo) {
      await supabase.auth.signOut();
      return NextResponse.redirect(new URL("/login?tipo=fornecedor&erro=inativo", origin));
    }
  }

  await registrarPedidoDeSenha(
    perfil?.login ?? data.user.email ?? "?",
    "link de redefinicao aberto",
  );

  return NextResponse.redirect(new URL("/trocar-senha?origem=recuperacao", origin));
}
