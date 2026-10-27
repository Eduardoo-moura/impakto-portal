"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabaseAdmin, supabaseServidor } from "@/lib/supabase/server";
import {
  registrarAuditoria,
  registrarLoginRecusado,
  registrarPedidoDeSenha,
} from "@/lib/portaria/auditoria";
import { urlBase } from "@/lib/api/url";
import { DOMINIO_LOGIN, SENHA_MINIMA } from "@/lib/portaria/constantes";
import { somenteDigitos } from "@/lib/portaria/mascaras";
import {
  emailDeLoginPorCnpj,
  emailSintetico,
  sincronizarEmailDeLogin,
} from "@/lib/recebimento/contaFornecedor";
import { documentoFornecedorValido } from "@/lib/recebimento/documento";

export interface EstadoFormulario {
  erro?: string;
  ok?: string;
}

/**
 * O porteiro digita so o login (JOAO); o Supabase Auth exige e-mail.
 * Ver docs/DECISOES.md item 2.
 *
 * A resolucao e por CADASTRO, nao por formula. Montar `login@dominio` as cegas
 * quebraria todo usuario cujo e-mail o administrador tenha trocado por um
 * endereco corporativo de verdade: ele digitaria o login de sempre e o sistema
 * procuraria um e-mail que nao existe mais. O dominio padrao continua como
 * ultimo recurso, para quem ainda nao tem perfil ou quando falta a service key.
 *
 * Aceita tambem o NOME completo do cadastro, desde que ele seja unico: dois
 * "JOAO DA SILVA" nao podem virar uma tentativa de senha na conta errada.
 * Login nao tem espaco, entao com espaco o nome e procurado primeiro.
 *
 * Nao e exportada: sozinha ela seria um endpoint que confirma se um login
 * existe. A mensagem de erro do login continua unica e generica.
 */
async function emailDoIdentificador(identificador: string): Promise<string> {
  const bruto = identificador.trim().replace(/\s+/g, " ");
  if (bruto.includes("@")) return bruto.toLowerCase();

  try {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const admin = supabaseAdmin();

      const porLogin = async () => {
        if (/\s/.test(bruto)) return null;
        const { data } = await admin
          .from("profiles")
          .select("email")
          .eq("login", bruto.toUpperCase())
          .maybeSingle();
        return data?.email ?? null;
      };

      const porNome = async () => {
        // ilike sem curinga: compara sem caixa, e o que o usuario digitou
        // nao pode virar padrao de busca
        const literal = bruto.replace(/[\\%_]/g, (c) => `\\${c}`);
        const { data } = await admin
          .from("profiles")
          .select("email")
          .ilike("full_name", literal)
          .eq("active", true)
          .limit(2);
        return data?.length === 1 ? data[0].email : null;
      };

      const email = /\s/.test(bruto)
        ? ((await porNome()) ?? (await porLogin()))
        : ((await porLogin()) ?? (await porNome()));
      if (email) return email.toLowerCase();
    }
  } catch {
    // sem cadastro alcancavel, cai no dominio padrao
  }

  return `${bruto.toLowerCase()}@${DOMINIO_LOGIN}`;
}

/**
 * Destino do login. Usa o MESMO cliente que acabou de autenticar, em vez de
 * reler a sessao do cookie: dentro da propria acao o cookie recem-gravado
 * ainda nao e leitura confiavel.
 *
 * Com um unico modulo autorizado, entra direto nele - o portal seria uma tela
 * de escolha com uma opcao so, um clique a mais no comeco de cada turno.
 */
async function destinoDoLogin(
  supabase: Awaited<ReturnType<typeof supabaseServidor>>,
  userId: string,
  ehAdminPlataforma: boolean,
): Promise<string> {
  // administrador da plataforma enxerga todos os modulos: sempre pelo portal
  if (ehAdminPlataforma) return "/portal";

  const { data } = await supabase
    .from("user_departments")
    .select("departments(slug, active)")
    .eq("user_id", userId);

  const ativos = (data ?? [])
    .map(
      (v) =>
        (v as unknown as { departments: { slug: string; active: boolean } | null }).departments,
    )
    .filter((d): d is { slug: string; active: boolean } => !!d && d.active);

  return ativos.length === 1 ? `/${ativos[0].slug}` : "/portal";
}

export async function entrar(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const identificador = String(formData.get("identificador") ?? "").trim();
  const senha = String(formData.get("senha") ?? "");
  const proximo = String(formData.get("proximo") ?? "") || "/portal";

  if (!identificador || !senha) {
    return { erro: "Informe usuario e senha." };
  }

  const supabase = await supabaseServidor();
  const email = await emailDoIdentificador(identificador);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });

  if (error || !data.user) {
    // Mensagem unica: nao revela qual campo errou (PROJETO-WEB 4.9).
    await registrarLoginRecusado(identificador, error?.message ?? "credenciais invalidas");
    return { erro: "Usuario ou senha invalidos." };
  }

  const { data: perfil } = await supabase
    .from("profiles")
    .select("active, must_change_password, full_name, login, is_platform_admin")
    .eq("id", data.user.id)
    .maybeSingle();

  if (perfil && !perfil.active) {
    await supabase.auth.signOut();
    await registrarLoginRecusado(identificador, "usuario inativo");
    return { erro: "Usuario ou senha invalidos." };
  }

  await supabase
    .from("profiles")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", data.user.id);

  await registrarAuditoria({
    tipo: "ACESSO",
    acao: "LOGIN",
    registro: perfil?.login ?? identificador.toUpperCase(),
  });

  // "/portal" e so o padrao do formulario; um destino pedido de verdade
  // (link profundo que caiu no login) tem prioridade.
  const destino =
    proximo !== "/portal"
      ? proximo
      : await destinoDoLogin(supabase, data.user.id, !!perfil?.is_platform_admin);

  revalidatePath("/", "layout");
  redirect(perfil?.must_change_password ? "/trocar-senha" : destino);
}

/**
 * Login do fornecedor: CNPJ do cadastro + senha gerada pela administracao.
 *
 * O e-mail do Auth e derivado do CNPJ (ver DOMINIO_FORNECEDOR), entao um
 * usuario interno nunca entra por esta porta, nem o fornecedor pela outra.
 * Mesma regra da porta de dentro: mensagem unica, recusa na trilha.
 */
export async function entrarFornecedor(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const cnpj = somenteDigitos(String(formData.get("cnpj") ?? ""));
  const senha = String(formData.get("senha") ?? "");

  if (!cnpj || !senha) return { erro: "Preencha o CNPJ e a senha para continuar." };
  if (!documentoFornecedorValido(cnpj)) return { erro: "CNPJ inválido. Confira os números." };

  const supabase = await supabaseServidor();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: await emailDeLoginPorCnpj(cnpj),
    password: senha,
  });

  if (error || !data.user) {
    await registrarLoginRecusado(`FORNECEDOR ${cnpj}`, error?.message ?? "credenciais invalidas");
    return { erro: "CNPJ ou senha inválidos." };
  }

  const { data: acesso } = await supabase
    .from("recebimento_fornecedor_acesso")
    .select("ativo, trocar_senha")
    .eq("user_id", data.user.id)
    .maybeSingle();

  if (!acesso?.ativo) {
    await supabase.auth.signOut();
    await registrarLoginRecusado(`FORNECEDOR ${cnpj}`, "acesso de fornecedor inativo");
    return { erro: "CNPJ ou senha inválidos." };
  }

  // so o servidor escreve na tabela de acesso (nao ha policy de UPDATE)
  try {
    await supabaseAdmin()
      .from("recebimento_fornecedor_acesso")
      .update({ ultimo_acesso_em: new Date().toISOString() })
      .eq("user_id", data.user.id);
  } catch (erro) {
    console.warn("[fornecedor] falha ao gravar ultimo acesso", erro);
  }

  await registrarAuditoria({ tipo: "ACESSO", acao: "LOGIN FORNECEDOR", registro: cnpj });

  revalidatePath("/", "layout");
  redirect(acesso.trocar_senha ? "/trocar-senha" : "/fornecedor");
}

/**
 * Resposta unica do "esqueci minha senha". Nunca diz se o login existe nem se
 * ha e-mail cadastrado: a tela seria, de graca, uma lista de usuarios validos.
 */
const AVISO_REDEFINICAO =
  "Se este usuario tiver e-mail cadastrado, o link de redefinicao chega em alguns minutos. " +
  "Confira tambem a caixa de spam. Sem e-mail no cadastro, quem redefine e o administrador.";

/**
 * Envia o link de redefinicao para o e-mail do CADASTRO - o usuario nao escolhe
 * o destino, senao bastaria conhecer um login para desviar a conta de alguem.
 *
 * Quem ainda usa e-mail interno (`login@DOMINIO_LOGIN`) nao recebe nada: aquele
 * endereco nao existe em servidor nenhum. O pedido vai para a trilha assim
 * mesmo, para o administrador ver quem precisa de e-mail de verdade no perfil.
 */
export async function pedirRedefinicaoSenha(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const identificador = String(formData.get("identificador") ?? "").trim();
  if (!identificador) return { erro: "Informe seu usuario ou e-mail." };

  const email = await emailDoIdentificador(identificador);

  if (email.endsWith(`@${DOMINIO_LOGIN}`)) {
    await registrarPedidoDeSenha(identificador, "sem e-mail real no cadastro: nada enviado");
    return { ok: AVISO_REDEFINICAO };
  }

  const supabase = await supabaseServidor();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    // A rota confere o token e cria a sessao curta que permite trocar a senha.
    redirectTo: `${await urlBase()}/auth/confirmar`,
  });

  // O erro (e-mail inexistente, limite de envio do provedor) fica no log e na
  // trilha; para a tela a resposta e sempre a mesma.
  if (error) console.warn("[senha] falha ao enviar link de redefinicao", error.message);

  await registrarPedidoDeSenha(
    identificador,
    error ? `falha no envio: ${error.message}` : "link enviado para o e-mail do cadastro",
  );

  return { ok: AVISO_REDEFINICAO };
}

const AVISO_REDEFINICAO_FORNECEDOR =
  "Se este CNPJ tiver acesso com e-mail cadastrado, o link de redefinição chega em alguns minutos. " +
  "Confira também a caixa de spam. Sem e-mail no cadastro, peça uma nova senha ao Recebimento da Impakto.";

/**
 * "Esqueci minha senha" do fornecedor: ele informa o CNPJ e o link vai para o
 * e-mail de contato do cadastro - nunca para um endereco digitado na hora.
 * Mesmo SMTP, mesmo template e mesma rota (/auth/confirmar) dos usuarios.
 *
 * Resposta unica, exista o CNPJ ou nao. O acesso criado antes de o e-mail
 * virar login (ainda com o sintetico) e acertado aqui, na primeira vez.
 */
export async function pedirRedefinicaoSenhaFornecedor(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const cnpj = somenteDigitos(String(formData.get("cnpj") ?? ""));
  if (!cnpj) return { erro: "Informe o CNPJ." };
  if (!documentoFornecedorValido(cnpj)) return { erro: "CNPJ inválido. Confira os números." };

  const registro = `FORNECEDOR ${cnpj}`;
  try {
    const admin = supabaseAdmin();
    const { data: acesso } = await admin
      .from("recebimento_fornecedor_acesso")
      .select("user_id, ativo, email_contato")
      .eq("cnpj", cnpj)
      .maybeSingle();

    if (!acesso || !acesso.ativo) {
      await registrarPedidoDeSenha(registro, acesso ? "acesso desativado: nada enviado" : "CNPJ sem acesso: nada enviado");
      return { ok: AVISO_REDEFINICAO_FORNECEDOR };
    }

    if (acesso.email_contato) await sincronizarEmailDeLogin(acesso.user_id, cnpj, acesso.email_contato);
    const email = await emailDeLoginPorCnpj(cnpj);

    if (emailSintetico(email)) {
      await registrarPedidoDeSenha(registro, "sem e-mail de contato no cadastro: nada enviado");
      return { ok: AVISO_REDEFINICAO_FORNECEDOR };
    }

    const supabase = await supabaseServidor();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${await urlBase()}/auth/confirmar`,
    });
    if (error) console.warn("[senha] falha ao enviar link ao fornecedor", error.message);

    await registrarPedidoDeSenha(
      registro,
      error ? `falha no envio: ${error.message}` : "link enviado para o e-mail de contato",
    );
  } catch (erro) {
    console.warn("[senha] pedido do fornecedor", erro);
  }

  return { ok: AVISO_REDEFINICAO_FORNECEDOR };
}

export async function sair(): Promise<void> {
  await registrarAuditoria({ tipo: "ACESSO", acao: "SAIDA DO SISTEMA" });
  const supabase = await supabaseServidor();

  // o fornecedor volta para a aba dele no login
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: acesso } = user
    ? await supabase
        .from("recebimento_fornecedor_acesso")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle()
    : { data: null };

  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(acesso ? "/login?tipo=fornecedor" : "/login");
}

/**
 * Troca de turno: o porteiro que assume entra sem fechar o sistema.
 * O rascunho do formulario e preservado no navegador (ver RascunhoEntrada) -
 * o requisito de nao perder o que esta em preenchimento continua valendo (4.9).
 */
export async function trocarTurno(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const identificador = String(formData.get("identificador") ?? "").trim();
  const senha = String(formData.get("senha") ?? "");
  if (!identificador || !senha) return { erro: "Informe usuario e senha." };

  const supabase = await supabaseServidor();

  const {
    data: { user: anterior },
  } = await supabase.auth.getUser();
  let nomeAnterior = "?";
  if (anterior) {
    const { data: p } = await supabase
      .from("profiles")
      .select("full_name, login")
      .eq("id", anterior.id)
      .maybeSingle();
    nomeAnterior = p?.full_name || p?.login || anterior.email || "?";
  }

  const email = await emailDoIdentificador(identificador);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });

  if (error || !data.user) {
    // Cancelar/errar mantem quem ja estava: o sistema nunca fica aberto sem
    // usuario na sessao. O signInWithPassword que falha nao derruba a sessao.
    await registrarLoginRecusado(identificador, "troca de turno recusada");
    return { erro: "Usuario ou senha invalidos. O turno anterior continua ativo." };
  }

  const { data: perfil } = await supabase
    .from("profiles")
    .select("active, must_change_password, full_name, login")
    .eq("id", data.user.id)
    .maybeSingle();

  if (perfil && !perfil.active) {
    await supabase.auth.signOut();
    return { erro: "Usuario inativo." };
  }

  await supabase
    .from("profiles")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", data.user.id);

  await registrarAuditoria({
    tipo: "ACESSO",
    acao: "TROCA DE TURNO",
    registro: perfil?.login ?? identificador.toUpperCase(),
    detalhe: `Assumiu o turno de ${nomeAnterior}`,
  });

  revalidatePath("/", "layout");
  if (perfil?.must_change_password) redirect("/trocar-senha");
  return { ok: `Turno assumido por ${perfil?.full_name || identificador.toUpperCase()}.` };
}

export async function trocarSenha(
  _estado: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const nova = String(formData.get("nova") ?? "");
  const confirmacao = String(formData.get("confirmacao") ?? "");

  if (nova.length < SENHA_MINIMA) {
    return { erro: `A senha precisa de pelo menos ${SENHA_MINIMA} caracteres.` };
  }
  if (nova !== confirmacao) {
    return { erro: "A confirmacao nao confere com a nova senha." };
  }

  const supabase = await supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase.auth.updateUser({ password: nova });
  if (error) return { erro: error.message };

  await supabase.from("profiles").update({ must_change_password: false }).eq("id", user.id);

  await registrarAuditoria({ tipo: "USUARIO", acao: "SENHA ALTERADA", registro: user.email });

  // Fornecedor nao tem perfil: a marca de troca obrigatoria fica no acesso.
  const { data: acesso } = await supabase
    .from("recebimento_fornecedor_acesso")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (acesso) {
    await supabaseAdmin()
      .from("recebimento_fornecedor_acesso")
      .update({ trocar_senha: false })
      .eq("user_id", user.id);
    revalidatePath("/", "layout");
    redirect("/fornecedor");
  }

  const { data: perfil } = await supabase
    .from("profiles")
    .select("is_platform_admin")
    .eq("id", user.id)
    .maybeSingle();

  const destino = await destinoDoLogin(supabase, user.id, !!perfil?.is_platform_admin);

  revalidatePath("/", "layout");
  redirect(destino);
}
