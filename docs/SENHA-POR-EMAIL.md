# Redefinicao de senha por e-mail

Como o "Esqueci minha senha" funciona e o que precisa estar configurado no
Supabase e no Zoho para o e-mail sair.

## 1. O caminho do usuario

1. `/login` → link **Esqueci minha senha**.
2. `/login/esqueci-senha`: digita o login (ou o e-mail) e envia.
3. A Server Action `pedirRedefinicaoSenha` resolve o login no e-mail do
   **cadastro** (`profiles.email`) e pede o envio ao Supabase. A resposta na
   tela e sempre a mesma, exista o usuario ou nao.
4. O e-mail traz um link para `/auth/confirmar?token_hash=...&type=recovery`.
5. `/auth/confirmar` confere o token (`verifyOtp`), recusa usuario inativo e
   cria a sessao; manda para `/trocar-senha?origem=recuperacao`.
6. O usuario define a senha (minimo 8 caracteres) e entra.

O link vale **1 hora** e so pode ser usado uma vez. Toda a trilha fica em
`portaria_auditoria` (acao `SENHA - LINK PEDIDO` e depois `SENHA ALTERADA`).

> **Quem nao tem e-mail real nao recebe nada.** Usuario criado so com login fica
> com `login@portaria.impakto.local`, que nao existe em servidor nenhum. Antes
> de anunciar o recurso, preencha o e-mail de cada pessoa em
> **Administracao → Usuarios**. Quem ficar sem e-mail continua dependendo do
> administrador para redefinir a senha.

## 2. Atalhos do projeto

Projeto Supabase `otfdlmmnyzepsttcnbeu`:

- SMTP: <https://supabase.com/dashboard/project/otfdlmmnyzepsttcnbeu/auth/smtp>
- Templates: <https://supabase.com/dashboard/project/otfdlmmnyzepsttcnbeu/auth/templates>
- URLs: <https://supabase.com/dashboard/project/otfdlmmnyzepsttcnbeu/auth/url-configuration>
- Limites: <https://supabase.com/dashboard/project/otfdlmmnyzepsttcnbeu/auth/rate-limits>
- Logs de Auth: <https://supabase.com/dashboard/project/otfdlmmnyzepsttcnbeu/logs/auth-logs>

## 3. Zoho — caixa que vai enviar

O Supabase precisa de uma conta SMTP que autentique. Alias e grupo nao servem:
tem de ser caixa de verdade.

1. **admin.zoho.com → Usuarios → Adicionar** uma caixa dedicada, por exemplo
   `portal@impakto.com.br`. Nao use a caixa pessoal de ninguem.
2. **admin.zoho.com → Dominios → seu dominio → Email Configuration**: confirme
   **SPF** e **DKIM** publicados no DNS. Sem isso o e-mail cai em spam ou volta.
3. Entre no webmail com essa conta uma vez, aceite os termos e defina o nome de
   exibicao (ex.: `Portal IMPAKTO`).
4. **accounts.zoho.com → Seguranca → Senhas de aplicativo** (logado como
   `portal@impakto.com.br`): gere uma senha, nome `Supabase`. Guarde: ela so
   aparece uma vez. E ela que vai no Supabase, nunca a senha de login.
5. Verifique se o plano libera SMTP. No **Mail Lite/Premium** sim; no plano
   gratuito o acesso IMAP/SMTP e limitado ou bloqueado.

Dados do servidor:

| Campo   | Valor                                      |
| ------- | ------------------------------------------ |
| Host    | `smtp.zoho.com` (`smtp.zoho.eu` se a conta for do datacenter europeu) |
| Porta   | `465` com SSL — ou `587` com STARTTLS      |
| Usuario | `portal@impakto.com.br` (endereco completo) |
| Senha   | a senha de aplicativo do passo 4            |

**Volume alto?** O Zoho Mail e caixa de correio, nao servico transacional, e
corta envio em serie. Se o portal passar a mandar muitos e-mails, troque por
**ZeptoMail** (mesmo login Zoho): host `smtp.zeptomail.com`, porta `587`,
usuario `emailapikey`, senha = o token gerado la. O resto da configuracao e
identico.

## 4. Supabase — SMTP, URLs e template

### 4.1 SMTP

**Authentication → Emails → SMTP Settings** → ative *Enable Custom SMTP* e
preencha com a tabela acima. *Sender email* tem de ser o mesmo endereco que
autentica (`portal@impakto.com.br`); o Zoho rejeita remetente diferente.

Sem SMTP proprio o Supabase so envia **2 e-mails por hora**, e apenas para
enderecos da equipe do projeto — serve para testar, nao para producao. Depois de
ligar o SMTP, ajuste o limite em **Authentication → Rate Limits → Email sent**.

### 4.2 URLs autorizadas

**Authentication → URL Configuration**:

- *Site URL*: `https://impakto-portal.vercel.app`
- *Redirect URLs*: adicione
  - `https://impakto-portal.vercel.app/auth/confirmar`
  - `http://localhost:3000/auth/confirmar`
  - `https://*-impakto-portal.vercel.app/auth/confirmar` (previews da Vercel)

O endereco que a aplicacao manda no `redirectTo` sai dos cabecalhos da propria
requisicao (`urlBase()`), entao local, preview e producao funcionam sem variavel
nova — desde que cada um esteja nesta lista.

### 4.3 Template do e-mail

**Authentication → Emails → Templates → Reset Password**. O template de fabrica
usa `{{ .ConfirmationURL }}`, que devolve um `code` do fluxo PKCE: esse code so
vale no navegador que pediu o link, e aqui a pessoa pede no computador da
portaria e abre o e-mail no celular. Troque por `{{ .TokenHash }}`:

Assunto: `Redefinicao de senha — Portal IMPAKTO`

```html
<h2>Redefinir sua senha</h2>
<p>Recebemos um pedido de nova senha para o seu acesso ao Portal IMPAKTO.</p>
<p>
  <a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">
    Definir nova senha
  </a>
</p>
<p>O link vale por 1 hora e pode ser usado uma unica vez.</p>
<p>Se nao foi voce quem pediu, ignore este e-mail: sua senha atual continua valendo.</p>
```

Se preferir nao depender do `redirectTo` enviado pela aplicacao, troque
`{{ .RedirectTo }}` por `{{ .SiteURL }}/auth/confirmar` — ai o link sempre
aponta para producao, inclusive quando o pedido sair de outro ambiente.

## 5. Cadastro — e-mail de cada pessoa

**Administracao → Usuarios → Editar** o usuario, campo **E-mail**, e salvar. O
login nao muda: a pessoa continua digitando `EDUARDO`, e o sistema resolve o
e-mail pelo cadastro. A troca vale tambem para o Supabase Auth, feita pela
mesma tela.

Em 22/09/2026 nenhum dos 5 usuarios tinha e-mail entregavel: quatro em
`@portaria.impakto.local` e o EDUARDO em `@impakto.local` — `.local` e dominio
reservado, nao existe em servidor nenhum.

## 6. Teste

1. Em **Administracao → Usuarios**, ponha um e-mail real no seu proprio usuario.
2. `/login` → **Esqueci minha senha** → informe seu login.
3. O e-mail deve chegar em segundos. Nao chegou: **Supabase → Logs → Auth**
   mostra a recusa do SMTP (autenticacao, porta, remetente divergente).
4. Abra o link **no celular** — e o caso que quebra com o template de fabrica.
5. Defina a senha e confirme a entrada.
6. Abra o mesmo link de novo: tem de cair em `/login` com aviso de link vencido.
7. Confira os dois eventos em **Portaria → Auditoria**.

## 7. Fornecedor

O fornecedor usa o mesmo caminho, com o CNPJ no lugar do login:

1. `/login` → aba **Fornecedor** → **Esqueci minha senha** (`/login/esqueci-senha?tipo=fornecedor`).
2. Informa o CNPJ. A Server Action `pedirRedefinicaoSenhaFornecedor` acha o acesso
   pelo CNPJ e manda o link para o **e-mail de contato** do cadastro (o mesmo que e
   o e-mail de login dele no Auth). Mesmo SMTP, template e `/auth/confirmar`.
3. Depois de definir a senha, ele volta para `/fornecedor`.

Sem e-mail de contato nada sai: o pedido vai para a trilha e quem gera senha nova
e a Impakto, em **Administracao → Fornecedores**. Preencha o e-mail de cada
fornecedor nessa lista (botao **Salvar** ao lado do campo) para liberar o recurso.
