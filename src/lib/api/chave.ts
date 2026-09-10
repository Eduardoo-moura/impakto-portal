import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { LIMITE_POR_MINUTO } from "./catalogo";

export const PREFIXO_TOKEN = "impakto_sk_";

export interface ChaveAutenticada {
  chaveId: string;
  nome: string;
  modulo: string;
  escopo: "leitura" | "escrita";
  restantes: number;
}

export interface FalhaAutenticacao {
  motivo: "ausente" | "chave_invalida" | "chave_expirada" | "limite_excedido" | "modulo_inativo";
  limite?: number;
}

/** Token novo. 32 bytes de aleatoriedade - nao ha o que adivinhar. */
export function gerarToken(): { token: string; hash: string; prefixo: string } {
  const token = PREFIXO_TOKEN + randomBytes(24).toString("base64url");
  return { token, hash: hashDoToken(token), prefixo: token.slice(0, PREFIXO_TOKEN.length + 6) };
}

/**
 * SHA-256 puro, sem custo de KDF, de proposito: o token tem 192 bits de
 * entropia e nao e uma senha escolhida por gente - nao ha dicionario a resistir.
 */
export function hashDoToken(token: string): string {
  return createHash("sha256").update(token.trim()).digest("hex");
}

function tokenDaRequisicao(request: NextRequest): string | null {
  const cabecalho = request.headers.get("x-api-key");
  if (cabecalho) return cabecalho.trim();

  const auth = request.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();

  return null;
}

function ipDaRequisicao(request: NextRequest): string | null {
  const encaminhado = request.headers.get("x-forwarded-for");
  return encaminhado?.split(",")[0]?.trim() ?? null;
}

/**
 * Valida a chave, conta a requisicao e devolve o escopo - tudo numa ida ao
 * banco (`api_chave_autenticar`). Roda com service role porque a chave de API
 * nao e um usuario do Auth; quem restringe o alcance e o modulo devolvido aqui,
 * conferido em toda consulta da rota.
 */
export async function autenticarChave(
  request: NextRequest,
): Promise<{ ok: true; chave: ChaveAutenticada } | { ok: false; falha: FalhaAutenticacao }> {
  const token = tokenDaRequisicao(request);
  if (!token) return { ok: false, falha: { motivo: "ausente" } };

  const { data, error } = await supabaseAdmin().rpc("api_chave_autenticar", {
    p_hash: hashDoToken(token),
    p_ip: ipDaRequisicao(request),
    p_limite: LIMITE_POR_MINUTO,
  });

  if (error) {
    console.error("[api] falha ao autenticar chave", error);
    return { ok: false, falha: { motivo: "chave_invalida" } };
  }

  const r = (data ?? {}) as {
    ok?: boolean;
    motivo?: FalhaAutenticacao["motivo"];
    limite?: number;
    chave_id?: string;
    nome?: string;
    modulo?: string;
    escopo?: "leitura" | "escrita";
    restantes?: number;
  };

  if (!r.ok) {
    return { ok: false, falha: { motivo: r.motivo ?? "chave_invalida", limite: r.limite } };
  }

  return {
    ok: true,
    chave: {
      chaveId: r.chave_id!,
      nome: r.nome!,
      modulo: r.modulo!,
      escopo: r.escopo ?? "leitura",
      restantes: r.restantes ?? 0,
    },
  };
}

export const RESPOSTAS_DE_FALHA: Record<
  FalhaAutenticacao["motivo"],
  { status: number; erro: string }
> = {
  ausente: {
    status: 401,
    erro: "Informe a chave no cabecalho X-API-Key ou Authorization: Bearer.",
  },
  chave_invalida: { status: 401, erro: "Chave invalida ou revogada." },
  chave_expirada: { status: 401, erro: "Chave expirada." },
  modulo_inativo: { status: 403, erro: "Modulo inativo." },
  limite_excedido: { status: 429, erro: "Limite de requisicoes por minuto excedido." },
};
