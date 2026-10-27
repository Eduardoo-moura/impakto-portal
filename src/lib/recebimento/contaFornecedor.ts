// Conta do fornecedor no Supabase Auth. Somente servidor (service role).
import { supabaseAdmin } from "@/lib/supabase/server";
import { DOMINIO_FORNECEDOR, emailDoFornecedor } from "./constantes";

/** O e-mail sintetico do CNPJ nao existe em servidor de correio nenhum. */
export function emailSintetico(email: string | null | undefined): boolean {
  return !email || email.toLowerCase().endsWith(`@${DOMINIO_FORNECEDOR}`);
}

/**
 * E-mail de login de um CNPJ. O fornecedor sempre digita o CNPJ; o e-mail do
 * Auth pode ser o de contato (quando ha) ou o sintetico. Sem acesso ou sem a
 * service key, devolve o sintetico - a senha errada cai na mensagem generica
 * de sempre, sem revelar se o CNPJ existe.
 */
export async function emailDeLoginPorCnpj(cnpj: string): Promise<string> {
  try {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const admin = supabaseAdmin();
      const { data: acesso } = await admin
        .from("recebimento_fornecedor_acesso")
        .select("user_id")
        .eq("cnpj", cnpj)
        .maybeSingle();
      if (acesso) {
        const { data } = await admin.auth.admin.getUserById(acesso.user_id);
        if (data.user?.email) return data.user.email.toLowerCase();
      }
    }
  } catch {
    // cai no sintetico
  }
  return emailDoFornecedor(cnpj);
}

/**
 * Com e-mail de contato, ele vira o e-mail do Auth: e o que permite o
 * "esqueci minha senha" chegar ao fornecedor pelo mesmo SMTP dos usuarios.
 * Sem e-mail, ou com um e-mail que ja e de outra conta do portal, fica o
 * sintetico. Devolve um aviso quando o e-mail pedido nao pode ser usado.
 */
export async function sincronizarEmailDeLogin(
  userId: string,
  cnpj: string,
  emailContato: string | null | undefined,
): Promise<string | undefined> {
  const admin = supabaseAdmin();
  const contato = (emailContato ?? "").trim().toLowerCase();
  const alvo = contato || emailDoFornecedor(cnpj);

  const { data } = await admin.auth.admin.getUserById(userId);
  if (data.user?.email?.toLowerCase() === alvo) return undefined;

  // email_confirm: a troca vale na hora, sem e-mail de confirmacao
  const { error } = await admin.auth.admin.updateUserById(userId, { email: alvo, email_confirm: true });
  if (!error) return undefined;

  console.warn("[fornecedor] e-mail de login nao aplicado", error.message);
  if (contato && !emailSintetico(data.user?.email)) {
    await admin.auth.admin.updateUserById(userId, {
      email: emailDoFornecedor(cnpj),
      email_confirm: true,
    });
  }
  return contato
    ? `O e-mail ${contato} já é usado por outra conta do portal. O fornecedor entra normalmente pelo CNPJ, mas não vai conseguir recuperar a senha sozinho.`
    : undefined;
}
