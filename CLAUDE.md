# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Portal corporativo IMPAKTO: login central, portal que mostra só os departamentos autorizados, o
módulo **Portaria** completo (migração de um sistema desktop WinForms/SQLite) e o módulo
**Recebimento** (doca e portal do fornecedor), além do **Agendamento** (o painel administrativo
do protótipo, sem o Kanban e sem usuários: visitantes, controle de portaria, relatórios,
fornecedores e configurações). Next.js 15 (App
Router) · React 19 · TypeScript strict · Tailwind 4 · Supabase (Auth, Postgres, RLS, Realtime,
Storage) · Vercel (região `gru1`). Código, identificadores, commits e docs são em português.

## Comandos

```bash
npm run dev               # http://localhost:3000
npm run typecheck         # tsc --noEmit — a verificação padrão
npm run build:verificar   # build em .next-build; use este se o dev estiver rodando
npm run build             # build normal em .next (NÃO rode com o dev ligado)
npm run db:aplicar -- supabase/migrations/<arquivo>.sql   # aplica SQL via pg, cada arquivo em BEGIN/COMMIT
npm run vercel:env        # mostra o plano de envio de env vars à Vercel; --aplicar envia
npm run migrar:sqlite     # migração do SQLite legado; ensaio com rollback, --commit grava
```

- Não há suíte de testes nem linter configurado: valide com `typecheck` e `build:verificar`.
- `next build` e `next dev` dividem a pasta `.next`; rodar os dois juntos corrompe os manifests do
  dev ("Could not find the module ... in the React Client Manifest"). `build:verificar` usa
  `NEXT_DIST_DIR=.next-build` e restaura `next-env.d.ts` ao fim.
- Scripts em `scripts/` leem `.env.local` (`SUPABASE_DB_URL` = session pooler, porta 5432).
- Requer Node 22+ (`migrar-sqlite.mjs` usa `node:sqlite`).

## Arquitetura

### Autorização em três camadas
1. **`src/middleware.ts`** — só renova a sessão e manda quem não tem usuário para `/login`. Rotas
   públicas: `/login`, `/auth`, `/api/v1` (a API se autentica por chave, não por cookie) e
   `/acompanhar` (acompanhamento da entrega pelo protocolo).
2. **Guardas em `src/lib/auth/sessao.ts`** — `exigirSessao`, `exigirDepartamento(slug)` (devolve
   `ehAdmin`) e `exigirAdministradorPlataforma`. Chamadas no `layout.tsx` de cada módulo **e** de
   novo no início de cada Server Action.
3. **RLS no banco** — a barreira real. Toda tabela tem RLS; o front nunca é a única barreira.

Modelo de permissão: `departments` + `user_departments.role` (`admin` = "nível 1", `operador` =
"nível 2") + `profiles.is_platform_admin` (vê todos os módulos, administra usuários em
`/admin/usuarios` — a única tela de cadastro de pessoas; fornecedores ficam na aba ao lado,
`/admin/fornecedores`). O login curto (`JOAO`) vira e-mail com
`NEXT_PUBLIC_DOMINIO_LOGIN`; o nome completo também entra, se for único.

**Fornecedor** é outro tipo de sessão: usuário do Auth **sem** `profiles`, ligado por
`recebimento_fornecedor_acesso`, que entra pela aba Fornecedor do login com o CNPJ (e-mail
de contato do cadastro, ou sintético `<cnpj>@fornecedor.<dominio>` sem ele; o "esqueci minha
senha" dele vai para esse e-mail). `exigirSessao` o devolve a `/fornecedor`; a área dele usa
`exigirFornecedor` (`src/lib/auth/fornecedor.ts`). Ver `docs/DECISOES.md` §20.

### Clientes Supabase (`src/lib/supabase/`)
- `supabaseServidor()` — Server Components, Route Handlers e Server Actions; anon key + cookies,
  sempre sob RLS.
- `supabaseAdmin()` — service role, ignora RLS. Só no servidor e só depois de validar o chamador
  (Admin API de usuários, gravar `LOGIN RECUSADO`, rota `/api/v1`). Nunca em componente cliente.
- `supabaseNavegador()` — singleton por aba (evita canais de Realtime duplicados).

### Padrão de leitura e escrita por módulo (`src/lib/<modulo>/`)
- `dados.ts` — leituras, somente servidor, usadas por Server Components.
- `acoes.ts` — `"use server"`; é o caminho de escrita. Revalida a entrada, chama a função do banco
  e devolve `Resultado<T>` (`{ ok, erro?, conflito?, dados? }`). `conflito` sinaliza que a tela
  deve pedir confirmação e chamar de novo.
- Regras de negócio que tocam várias tabelas são **funções PL/pgSQL** (`portaria_registrar_entrada`,
  `portaria_registrar_saida`, `portaria_grade`, mercadorias, agendamento, `recebimento_*`) chamadas via `rpc`:
  atomicidade, auditoria garantida e a regra de "hoje" avaliada no fuso da portaria.
- `src/app/*/page.tsx` é fino: carrega dados e entrega a uma `Tela*` em `src/components/<modulo>/`.
- Atualização ao vivo: `postgres_changes` em `portaria_acesso`/`portaria_mercadoria`/
  `recebimento_agendamento`, com `setInterval` de 120 s só como rede de segurança.
- Recebimento: as tabelas `recebimento_agendamento`/`recebimento_evento` não têm policy de escrita;
  criar, mover, cancelar e expirar passam só por `recebimento_criar`/`_mover`/`_cancelar`/`_expirar`
  (vaga na doca com trava por data, transição por perfil, trilha). O check-in (Agendado → Pátio)
  exige o setor Portaria além do Recebimento; o módulo Portaria em si não tem tela de recebimento,
  mas a entrada no Movimento faz o check-in sozinha quando a placa bate com uma entrega do dia
  (gatilho em `portaria_acesso`, migration 0028, `docs/DECISOES.md` §24); concluir o cartão dá a
  saída dessa entrada na portaria (gatilho em `recebimento_agendamento`, 0029, §25).

### Banco (`supabase/`)
- `migrations/*.sql` é a fonte, numeradas em sequência (`AAAAMMDD00NNNN_nome.sql`). Uma migration
  nova também exige:
  - acrescentá-la a **`APLICAR-TUDO.sql`** (concatenação idempotente de todas, mantida à mão, com o
    índice no cabeçalho);
  - colocá-la em **`APLICAR-PENDENTES.sql`** até ser aplicada em produção (depois ele volta a
    "SEM PENDENCIAS");
  - atualizar **`src/lib/tipos/database.ts`**, que é escrito à mão.
- Migrations corrigem as anteriores reescrevendo objetos (ex.: a 0019 reescreve policies), sem
  editar o arquivo antigo.
- Em policies, chame helpers como `(select has_department('portaria'))` — o `select` vira InitPlan.
  Sem ele a função `SECURITY DEFINER` roda por linha e as consultas estouram o timeout de 8 s.
- `portaria_auditoria` é append-only (sem policy de UPDATE/DELETE); toda ação relevante audita.
- Acessos guardam `*_snapshot` e `usuario_*_login`: são documento histórico e não devem refletir
  dados atuais. A foto do motorista segue a mesma lógica: `portaria_pessoa_foto` sem
  UPDATE/DELETE, e o acesso aponta para a foto vigente na entrada (`pessoa_foto_id`).

### API REST (`src/app/api/v1/[modulo]/[recurso]/route.ts`)
Somente leitura (`GET`; o resto responde 405), autenticada por `X-API-Key`/Bearer
(`impakto_sk_...`), guardada só como SHA-256, presa a um módulo, limitada a 120 req/min no banco.
`src/lib/api/catalogo.ts` é a lista fechada de recursos: a rota só atende o que está lá e a tela
de admin documenta a partir dele. Colunas expostas são whitelists fixas na rota. Documentação
para quem consome a API: `docs/API-REST.md`.

### Integração externa
`src/lib/motoristas/` consulta a API de cadastro de motoristas (`MOTORISTAS_API_URL`/`_KEY`, só no
servidor). O parecer (`status`, `situacao`, `rotuloStatus`) é removido **no servidor** para quem
não é admin. Sem as variáveis, o módulo segue funcionando sem a consulta.

## Convenções que não são óbvias

- **Comportamentos herdados do desktop são intencionais**: tudo em maiúsculas, Enter busca pelo
  campo em foco, máscara de placa com beep, âmbar `#FFF2CC` = pendência de dia anterior, verde `#C6EFCE` = mercadoria entregue. Antes de
  "corrigir" algo assim, confira `docs/DECISOES.md`.
- **Datas sempre no fuso da portaria** (`NEXT_PUBLIC_FUSO_PORTARIA`, `America/Sao_Paulo`) via
  `src/lib/portaria/datas.ts` — nunca `new Date()` em UTC para decidir "hoje".
- **Operação de apoio não derruba a do portão**: falha ao subir foto ou dar baixa na agenda não
  desfaz a entrada; é logada e mostrada na tela.
- **Tema**: componentes usam só tokens semânticos (`superficie`, `borda`, `texto`, `marca-tenue`…)
  de `src/app/globals.css`; o bloco `.dark` só troca valores. Não use cores fixas em componentes.
- **Fotos** são gravadas em WebP (fallback `@jsquash/webp` no Safari, JPEG se o WASM falhar), em
  bucket privado, servidas por URL assinada de curta duração.
- Comentários no código são em português **sem acentos** e explicam o porquê; o texto de
  interface leva acentuação normal.
- Commits: Conventional Commits em português (`feat(portaria): ...`, `perf(db): ...`), corpo
  explicando o motivo.
- `docs/DECISOES.md` registra cada decisão que diverge dos documentos de referência; ao tomar uma
  decisão de produto equivalente, acrescente uma seção lá. Partes do README estão desatualizadas
  (ex.: contagem de migrations, `/portaria/usuarios`, que não existe mais, e o CPF que "só avisa":
  hoje a entrada exige CPF válido do motorista, em `src/lib/portaria/acoes.ts`).

## Deploy

O deploy de produção (`impakto-portal.vercel.app`) é feito pela CLI da Vercel (`vercel deploy
--prod`) **a partir do working tree**, não por push no Git; `.vercelignore` controla o upload.
Produção pode conter arquivos que não estão no commit atual. Não rode deploy de produção sem
autorização explícita.
