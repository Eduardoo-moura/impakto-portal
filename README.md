# IMPAKTO — Portal do Sistema

Portal corporativo web: um login central, um portal que mostra **só** os departamentos que o
usuário pode acessar, e o módulo **Portaria** implementado por inteiro — migração do sistema
WinForms/SQLite descrito em `PROJETO-WEB.md` e `TELA-CADASTRO-VEICULO.md`.

**Stack:** Next.js 15 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Auth + PostgreSQL +
RLS + Realtime) · Vercel.

---

## 1. Subir o banco no Supabase

### Opção A — CLI (recomendada)

```bash
npm i -D supabase
npx supabase login                        # abre o browser, cola o token
npx supabase link --project-ref SEU_REF   # o ref está na URL do projeto
npx supabase db push                      # aplica supabase/migrations/*.sql em ordem
```

### Opção B — SQL Editor (manual)

Atalho: **`supabase/APLICAR-TUDO.sql`** é a concatenação de todos os arquivos na ordem certa —
abra, `Ctrl+A`, `Ctrl+C`, cole no SQL Editor e execute uma vez só.

Ou cole os arquivos separadamente, **nesta ordem**:

| # | Arquivo | O que cria |
|---|---|---|
| 1 | `supabase/migrations/20260902000100_core.sql` | `departments`, `profiles`, `user_departments`, trigger de perfil, helpers de autorização, RLS do núcleo |
| 2 | `supabase/migrations/20260902000200_portaria_schema.sql` | tabelas do módulo Portaria, índices, publicação de Realtime |
| 3 | `supabase/migrations/20260902000300_portaria_functions.sql` | validação de CPF, auditoria, grade do dia, entrada, saída, mercadorias |
| 4 | `supabase/migrations/20260902000400_portaria_rls.sql` | policies e GRANTs do módulo |
| 5 | `supabase/migrations/20260902000500_seed.sql` | 7 departamentos + tipos de veículo consolidados |
| 6 | `supabase/migrations/20260902000600_api_chaves.sql` | chaves de API para sistemas externos, com limite por minuto |
| 7 | `supabase/migrations/20260903000700_agendamento.sql` | agendamento de visitas: quem espera agenda, a portaria confere |

### Opção C — psql

```bash
for f in supabase/migrations/*.sql; do psql "$SUPABASE_DB_URL" -f "$f"; done
```

### Primeiro administrador

O cadastro público está **desligado**: ninguém se auto-registra.

1. **Authentication → Users → Add user**, e-mail `admin@portaria.impakto.local`, senha forte,
   marcando *Auto Confirm User*.
2. Rode `supabase/bootstrap-admin.sql` no SQL Editor.

A partir daí todos os usuários são criados em `/admin/usuarios` — com os setores escolhidos na
mesma tela — sem tocar no painel do Supabase.

---

## 2. Rodar localmente

```bash
npm install
cp .env.example .env.local     # preencha URL, anon key e service role key
npm run dev                    # http://localhost:3000
```

Variáveis (todas em `.env.example`):

| Variável | Para quê |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | acesso do navegador e do servidor, sempre sob RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **só servidor** — criar/alterar porteiro e gravar `LOGIN RECUSADO` |
| `NEXT_PUBLIC_DOMINIO_LOGIN` | completa o login curto (`JOAO` → `joao@dominio`) |
| `NEXT_PUBLIC_FUSO_PORTARIA` | fuso em que "hoje" é avaliado (`America/Sao_Paulo`) |

`SUPABASE_SERVICE_ROLE_KEY` **nunca** leva prefixo `NEXT_PUBLIC_`. Ela ignora o RLS.

---

## 3. Deploy na Vercel

```bash
git init && git add . && git commit -m "feat: portal central + modulo Portaria"
git remote add origin git@github.com:SUA_ORG/impakto-portal.git
git push -u origin main
```

Importe o repositório na Vercel, cadastre as quatro variáveis em **Settings → Environment
Variables** e o deploy automático passa a rodar a cada push.

---

## 4. Migrar os dados do SQLite

O `ControleAcesso.db` é a **fonte legada**. Roteiro completo em `PROJETO-WEB.md` §7.

```bash
mkdir dados-legado
copy "...\bin\Debug\ControleAcesso.db" dados-legado\    # SEMPRE uma cópia

SQLITE_PATH=./dados-legado/ControleAcesso.db \
SUPABASE_DB_URL='postgresql://postgres.xxxx:senha@...pooler.supabase.com:5432/postgres' \
node scripts/migrar-sqlite.mjs            # ENSAIO: roda tudo e dá rollback

node scripts/migrar-sqlite.mjs --commit   # grava de verdade
```

O script:

- roda **dentro de uma transação** e só faz `COMMIT` com `--commit`;
- interpreta `DataHora` (`yyyy-MM-dd`) e `SAIDA` (`dd/MM/yyyy` — formato diferente!) no fuso da
  portaria, nunca em UTC;
- colapsa `GCT 6604` e `GCT6604` no mesmo veículo, e documentos com pontuação na mesma pessoa;
- **não** migra `CONTROLE` nem `AGENDAMENTO`;
- reprova o processo se as conferências não baterem, e escreve `pendencias-migracao.json`
  (CPFs com DV inválido, placas fora de padrão, saída anterior à entrada, ...);
- gera `usuarios-para-recriar.csv` — as senhas **não** migram (ver `docs/DECISOES.md` §1).

Requer Node 22+ (usa `node:sqlite`, sem dependência nativa).

---

## 5. Administração de usuários e setores

`/admin/usuarios` — visível só para quem é **administrador da plataforma**
(`profiles.is_platform_admin`). É onde se cria a pessoa e, na mesma tela, se marca **em quais
setores ela entra e com que nível em cada um**:

- **Nível 2 (operação)** — usa o módulo.
- **Nível 1 (total)** — no setor marcado, também vê a auditoria e o cadastro de usuários dele.
- **Administrador da plataforma** — enxerga todos os setores e administra usuários. Caixa
  separada, com aviso, porque é o poder que não deveria ser distribuído por hábito.

Setor não marcado não aparece no portal, e a URL direta é bloqueada na rota **e** no banco
(RLS). Tirar um setor de alguém não apaga o que ela registrou: os acessos guardam o login no
momento da gravação (`usuario_entrada_login`), como no desktop.

O sistema recusa deixar a plataforma sem nenhum administrador ativo, e recusa criar usuário sem
setor nenhum. Toda criação, alteração de nível, troca de setor, ativação e senha vai para a
trilha de auditoria.

Esta é a **única** tela de cadastro de gente no sistema. O módulo Portaria não tem mais cadastro
de usuários próprio: administrar pessoas é decisão de plataforma, não de setor, e ter dois
lugares para a mesma coisa é convite para os dois discordarem.

---

## 6. O que o módulo Portaria faz

Os 13 casos de uso da fase 1 (`PROJETO-WEB.md` §5.1):

| Tela | O que tem |
|---|---|
| `/portaria` | Registrar entrada (nome e RG/CPF obrigatórios, resto opcional **inclusive a placa**), busca por placa e por documento — ambas normalizadas — com pré-preenchimento da última visita, histórico do veículo/pessoa, grade do movimento (hoje + pendências de 3 dias, pendência antiga em âmbar), saída com confirmação, painel de mercadorias na portaria |
| `/portaria/mercadorias` | Chegada, retirada com o nome de quem retirou, desfazer entrega (auditada), lista dos últimos 7 dias com entregues em verde |
| `/portaria/agendamento` | **Agenda do portão**: quem é esperado hoje, agendado por outros setores. Atrasados em âmbar. `REGISTRAR ENTRADA` abre a entrada pré-preenchida e dá baixa na agenda ao salvar |
| `/portaria/relatorios` | Acessos e mercadorias: período, checklist de colunas, "somente sem saída", filtro por porteiro com `(REMOVIDO)` e `(SEM USUARIO REGISTRADO)` → PDF (paisagem automática acima de 6 colunas) ou CSV |
| `/portaria/auditoria` | Nível 1: trilha por período, tipo e usuário |
| *barra superior* | **TROCAR USUARIO** — troca de turno sem fechar o sistema; o que estiver digitado não se perde |

Comportamentos do desktop preservados de propósito: tudo em maiúsculas; **Enter** busca pelo
campo em foco (documento → por documento, placa → por placa); máscara de placa recusa a tecla
inválida **com beep**; conferência de CPF **avisa, nunca impede** (campo rosa + confirmação
"Gravar assim mesmo?" com **Não** como padrão); âmbar `#FFF2CC` = pendência de dia anterior,
verde `#C6EFCE` = mercadoria entregue.

### Tema claro / escuro

O seletor fica na barra superior e também na tela de login, com três estados: **Claro**,
**Escuro** e **Auto** (segue o aparelho — útil no tablet da guarita, que escurece sozinho à
noite). A escolha é guardada no navegador e aplicada por um script no `<head>` antes da primeira
pintura, para a tela não piscar branca no turno da madrugada.

Nenhum componente conhece o tema: as cores passam por tokens semânticos
(`superficie`, `borda`, `texto`, `marca-tenue`, …) definidos em `src/app/globals.css`, e o bloco
`.dark` só troca o valor. As cores com significado operacional continuam significando o mesmo no
escuro — a pendência segue âmbar e a mercadoria entregue segue verde, com fundo e texto
invertidos para a linha não virar um facho de luz no meio da grade.

---

## 7. Agendamento de visitas

O módulo `AGENDAMENTO` foi removido do desktop e a tabela antiga ficou órfã. O `PROJETO-WEB.md`
§3.5 diz que, se voltasse, voltaria "com requisito próprio e modelagem nova" — é o que está aqui.
Nada foi herdado da tabela velha.

**Quem espera agenda** (`/agendamento`): nome do visitante, CPF, telefone, empresa, data e hora
previstas, motivo e um recado para a portaria. **Placa não se agenda** — quem anota é o porteiro,
vendo o veículo que de fato chegou.

**A portaria confere** (`/portaria/agendamento`): a agenda do dia, com os atrasados de dias
anteriores ainda em aberto destacados em âmbar — quem foi esperado ontem e não chegou continua
na tela, senão o porteiro recebe a visita sem saber que ela era esperada.

Na chegada, dois caminhos:

- **REGISTRAR ENTRADA** — abre a tela de entrada já preenchida com nome, CPF, telefone e
  empresa; a placa fica em branco para o porteiro anotar. Ao salvar, o acesso é criado **e** a
  agenda recebe baixa, com os dois registros amarrados (`agendamento.acesso_id`).
- **SÓ CHEGADA** — dá baixa sem criar acesso, para quem foi atendido na recepção e não entrou.

Duas regras que o banco garante, não a tela:

- **A portaria não edita a visita**, só registra a chegada. Corrigir o que foi combinado é de
  quem agendou. A função de chegada é `SECURITY DEFINER` e mexe apenas na situação.
- **Quem agendou vê o seu**; portaria e agendamento veem tudo. É a policy de `SELECT`.

O horário é sempre o **da portaria**: quem agenda de outro fuso ainda está marcando uma visita
que acontece no portão.

## 8. API REST para sistemas externos

Cada módulo tem, na barra superior, um botão **API REST** — visível **só para o administrador
da plataforma** (`is_platform_admin`). Por ele se gera e revoga as chaves que um ERP, um Power
BI ou uma planilha usam para ler os dados daquele módulo.

```bash
curl -H "X-API-Key: impakto_sk_..."   "https://seu-app/api/v1/portaria/acessos?de=2026-09-01&dentro=true"
```

Endpoints da Portaria (`/api/v1/portaria/…`): `acessos`, `mercadorias`, `resumo`.
Os demais módulos ainda não expõem dados — a tela diz isso e não deixa gerar uma chave que não
teria o que ler.

Decisões de segurança, todas deliberadas:

- **O token não é guardado**, só o SHA-256 dele. Ele aparece **uma única vez**, na criação.
  Perdeu, revoga e gera outro.
- **A chave nasce presa a um módulo e a leitura.** Não existe chave "de tudo", e escrita por API
  não está implementada (`POST` responde 405).
- **A coluna `hash` não é concedida a `authenticated`** — nem o administrador a lê pela
  aplicação. Só a rota, que roda com service role, a compara.
- **Limite de 120 requisições por minuto por chave**, contado no próprio banco em janela fixa,
  numa única ida junto com a validação. Estouro devolve `429` com `Retry-After`.
- **Recurso fora do catálogo não existe.** `src/lib/api/catalogo.ts` é a lista fechada; nenhum
  nome de tabela vem da URL.
- **Criação e revogação vão para a auditoria**, com nome, módulo e prefixo da chave.
- Validade opcional (30/90/365 dias ou sem prazo) e revogação imediata e definitiva.

## 9. Estrutura

```
src/
  app/
    login/  portal/  trocar-senha/
    admin/usuarios/      criar usuario e escolher os setores (admin da plataforma)
    portaria/            movimento, mercadorias, relatorios, usuarios, auditoria
    compras/ rh/ ti/ financeiro/ estoque/ agendamento/   esqueletos já protegidos
    api/relatorios/      geração de PDF/CSV no servidor
    api/v1/              API REST para sistemas externos, por chave
    agendamento/         agendar visita e acompanhar as suas
  components/
    ui/                  Botao, Campo, Cartao, Modal, Aviso
    admin/               tela de usuarios e seletor de setores
    portaria/            telas e grades do módulo
  lib/
    admin/               usuários, vínculo com setores e chaves de API
    agendamento/         ações e leituras da agenda de visitas
    api/                 catálogo de endpoints, autenticação por chave
    auth/                sessão, guardas de rota, ações de login/turno/senha
    portaria/            máscaras (placa/CPF), datas com fuso, ações, leituras, PDF
    supabase/            clientes de navegador, servidor e service role
    tipos/               tipagem do banco
supabase/migrations/     5 migrations + bootstrap do admin
scripts/migrar-sqlite.mjs
docs/DECISOES.md         decisões, divergências entre os .md e lacunas em aberto
```

---

## 10. Segurança

- **RLS em todas as tabelas.** O front nunca é a única barreira: rota protegida, layout
  revalidando o departamento **e** policy no banco. URL direta de módulo não autorizado é
  bloqueada nos três níveis.
- **Auditoria append-only.** Sem policy de `UPDATE`/`DELETE`; leitura só para nível 1.
- **Whitelist de colunas** nos relatórios, fixa no servidor — nenhum nome de coluna vem do
  request.
- **Senha mínima de 8 caracteres** (o desktop aceitava 4) e troca obrigatória no primeiro acesso.

Antes de rodar em produção, leia `docs/DECISOES.md` — em especial as lacunas de LGPD, backup e
retenção.

---

## 11. Comandos

```bash
npm run dev         # desenvolvimento
npm run build       # build de produção
npm run typecheck   # tsc --noEmit
npm run migrar:sqlite
```
