"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/tipos/database";

/**
 * Cliente Supabase do navegador. Usa apenas a anon key: toda a autorizacao
 * real acontece no banco, via RLS (PROMPT secao 6).
 */
export function criarClienteNavegador() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}

let singleton: ReturnType<typeof criarClienteNavegador> | null = null;

/** Uma instancia por aba - evita abrir varios canais de realtime. */
export function supabaseNavegador() {
  if (!singleton) singleton = criarClienteNavegador();
  return singleton;
}
