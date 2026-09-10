import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "@/lib/tipos/database";

/**
 * Cliente para Server Components, Route Handlers e Server Actions.
 * Le e renova a sessao a partir dos cookies.
 */
export async function supabaseServidor() {
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server Component nao pode escrever cookie. O middleware ja
            // renovou a sessao antes de chegar aqui.
          }
        },
      },
    },
  );
}

/**
 * Cliente com service role. NUNCA importar em componente de cliente.
 * Usado somente para a Admin API (criar/alterar porteiro) depois de o chamador
 * ter sido validado como administrador.
 */
export function supabaseAdmin() {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY nao configurada. Necessaria para administrar usuarios.",
    );
  }
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, chave, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
