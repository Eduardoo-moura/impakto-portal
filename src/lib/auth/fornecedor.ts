import { redirect } from "next/navigation";
import { supabaseServidor } from "@/lib/supabase/server";
import type {
  RecebimentoFornecedorAcessoRow,
  RecebimentoFornecedorRow,
} from "@/lib/tipos/database";

export interface SessaoFornecedor {
  userId: string;
  acesso: RecebimentoFornecedorAcessoRow;
  fornecedor: RecebimentoFornecedorRow;
}

/**
 * Guarda do portal do fornecedor - o equivalente de `exigirDepartamento` para
 * quem nao e gente da casa. O RLS repete a barreira: o fornecedor so enxerga a
 * propria linha de cadastro e os proprios agendamentos.
 */
export async function exigirFornecedor(): Promise<SessaoFornecedor> {
  const supabase = await supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?tipo=fornecedor");

  const { data: acesso } = await supabase
    .from("recebimento_fornecedor_acesso")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  // usuario interno que caiu aqui volta para o portal dele
  if (!acesso) redirect("/portal");
  if (!acesso.ativo) {
    await supabase.auth.signOut();
    redirect("/login?tipo=fornecedor&erro=inativo");
  }

  const { data: fornecedor } = await supabase
    .from("recebimento_fornecedor")
    .select("*")
    .eq("id", acesso.fornecedor_id)
    .maybeSingle();
  if (!fornecedor) redirect("/login?tipo=fornecedor&erro=inativo");

  return { userId: user.id, acesso, fornecedor };
}
