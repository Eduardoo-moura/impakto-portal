import { supabaseServidor } from "@/lib/supabase/server";
import type { SugestaoRow } from "@/lib/tipos/database";

/**
 * Leituras de sugestao para telas de servidor. Nao sao Server Actions de
 * proposito: nada aqui precisa ser chamado do navegador. Quem ve o que e o RLS
 * da 0014 - o admin da plataforma ve todas; os demais, so as proprias.
 */

export async function contarSugestoesNovas(): Promise<number> {
  const supabase = await supabaseServidor();
  const { count } = await supabase
    .from("sugestao")
    .select("id", { count: "exact", head: true })
    .eq("situacao", "NOVA");
  // sem a 0014 aplicada a consulta falha: o contador some, a tela continua
  return count ?? 0;
}

export async function listarSugestoes(): Promise<{
  sugestoes: SugestaoRow[];
  nomesModulo: Record<string, string>;
}> {
  const supabase = await supabaseServidor();
  const [{ data: sugestoes }, { data: departamentos }] = await Promise.all([
    supabase.from("sugestao").select("*").order("criado_em", { ascending: false }).limit(500),
    supabase.from("departments").select("slug, name"),
  ]);

  // `modulo` e o primeiro trecho da URL; o que for setor ganha o nome dele
  const nomesModulo: Record<string, string> = { portal: "Portal", admin: "Administracao" };
  for (const d of departamentos ?? []) nomesModulo[d.slug] = d.name;

  return { sugestoes: (sugestoes ?? []) as SugestaoRow[], nomesModulo };
}
