# Tecnologias do projeto

Levantamento das tecnologias usadas no Portal IMPAKTO e de como elas se relacionam com o
**Roadmap de Estudos .NET** (`roadmap_dotnet.pdf`). O projeto não é .NET: é TypeScript com
Next.js, Supabase e Vercel. Mesmo assim, boa parte dos conceitos do roadmap está presente, só que
implementada com outras ferramentas.

---

## 1. Stack do projeto

### Frontend e aplicação
- **Next.js 15** (App Router): Server Components, Server Actions, Route Handlers e middleware.
- **React 19**.
- **TypeScript** em modo strict.
- **Tailwind CSS 4** (via `@tailwindcss/postcss`), com tokens semânticos de tema em
  `src/app/globals.css` e modo escuro.
- **framer-motion**: animações, como o fundo animado do login.
- **clsx** e **tailwind-merge**: combinação de classes CSS.

### Backend e banco (Supabase)
- **Supabase Auth**: login, sessão e recuperação de senha por e-mail. O login curto (`JOAO`) vira
  e-mail com `NEXT_PUBLIC_DOMINIO_LOGIN`.
- **PostgreSQL**:
  - **RLS** (Row Level Security) em todas as tabelas, que é a barreira real de autorização;
  - **funções PL/pgSQL** para as regras de negócio, chamadas via `rpc`;
  - auditoria append-only em `portaria_auditoria`.
- **Supabase Realtime**: atualização ao vivo com `postgres_changes`.
- **Supabase Storage**: fotos dos motoristas em bucket privado, servidas por URL assinada.
- **@supabase/ssr** e **@supabase/supabase-js**: clientes para servidor, navegador e admin.

### Bibliotecas de funcionalidade
- **@jsquash/webp**: converte fotos para WebP. Serve de fallback no Safari.
- **jsPDF** e **jspdf-autotable**: relatórios em PDF.
- **qrcode**: geração de QR codes.

### Infraestrutura e ferramentas
- **Vercel**: hospedagem na região `gru1` (São Paulo). O deploy é feito pela CLI.
- **Node.js 22+**: os scripts de `scripts/` usam o `node:sqlite` nativo.
- **pg**: aplica as migrations SQL direto no banco.
- **SQLite**: banco do sistema desktop legado (WinForms), de onde os dados foram migrados.

### APIs
- **API REST própria** em `/api/v1`: somente leitura, autenticada por chave (guardada como hash
  SHA-256), com limite de requisições controlado no banco. Documentação em
  [API-REST.md](API-REST.md).
- **API externa de cadastro de motoristas**, consultada só no servidor.

---

## 2. Itens do roadmap usados diretamente

| Seção do roadmap | Item | Onde aparece no projeto |
|---|---|---|
| 2. Web | REST APIs | `src/app/api/v1/[modulo]/[recurso]/route.ts` |
| | Versionamento de APIs | O prefixo `/v1` |
| | Autenticação e Autorização | Supabase Auth, mais guardas em três camadas: middleware, `exigirDepartamento` e RLS |
| | JWT | A sessão do Supabase Auth é um JWT |
| | Rate Limiting | 120 req/min por chave de API, controlado no banco |
| 3. Banco de Dados | PostgreSQL | Banco principal, via Supabase |
| | Modelagem de banco de dados | `supabase/migrations/` |
| | Procedures | Funções PL/pgSQL, como `portaria_registrar_entrada`. Não há `PROCEDURE` nem views. |
| | Índices e otimização de consultas | Índices nas migrations e helpers em policies como `(select has_department(...))`, que evitam o timeout de 8 s |
| | Transações | Regras de negócio atômicas nas funções, e `db:aplicar` envolve cada arquivo em `BEGIN/COMMIT` |
| | SQL avançado | RLS, policies, `SECURITY DEFINER`, regra de "hoje" pelo fuso da portaria |
| 9. Front-end | React: componentes, Hooks, Context API, consumo de APIs | Todo o front, em `src/components/` |
| | TypeScript | Linguagem do projeto inteiro |
| 11. DevOps | Git | Conventional Commits em português e branches de feature |
| | Deploy automatizado | Só em parte: é pela CLI da Vercel, sem pipeline de CI |
| 13. Segurança | Criptografia | Chaves de API guardadas como SHA-256, em `src/lib/api/chave.ts` |
| | Secrets Management | Variáveis de ambiente na Vercel (`npm run vercel:env`), service role só no servidor |
| | Segurança em APIs | Autenticação por chave, colunas em whitelist, chave presa a um módulo, somente `GET` |
| 14. IA | Claude Code, Agentes de IA, Documentação automática | `CLAUDE.md` e desenvolvimento assistido |

---

## 3. Equivalentes: mesmo conceito, outra ferramenta

| Item do roadmap | Equivalente no projeto |
|---|---|
| ASP.NET Core / Web API | Next.js com Route Handlers e Server Actions |
| Migrations (EF Core) | Migrations SQL manuais, mais `APLICAR-TUDO.sql` e `APLICAR-PENDENTES.sql` |
| Repository Pattern | Separação `dados.ts` (leitura) / `acoes.ts` (escrita) em cada módulo de `src/lib/` |
| CQRS (forma leve) | A mesma separação: leituras em Server Components, escritas em Server Actions |
| Event Driven Architecture | Supabase Realtime atualizando as telas ao vivo |
| Resiliência e tolerância a falhas | Falha em operação de apoio (foto, agenda) não desfaz a entrada no portão, e há um polling de 120 s como rede de segurança |
| Logging | `console` no servidor, mais a auditoria append-only no banco |
| Cloud Azure | Vercel e Supabase. O Supabase Storage faz o papel do Azure Storage. |

---

## 4. Itens do roadmap não usados

- **Fundamentos .NET** inteiros: C#, NuGet, Injeção de Dependência, Options Pattern.
- **ORMs**: Entity Framework Core, Dapper.
- **Swagger/OpenAPI**: a documentação da API é manual.
- **CORS**, **OAuth2/OpenID Connect** e **Identity Server**.
- **Microsserviços** e **mensageria**: RabbitMQ, Kafka, MassTransit, Azure Service Bus.
- **Containers**: Docker e Kubernetes.
- **Testes** de qualquer tipo: o projeto não tem suíte de testes nem linter. A validação é feita
  com `npm run typecheck` e `npm run build:verificar`.
- **CI/CD**: GitHub Actions, Azure DevOps Pipelines, SonarQube.
- **Observabilidade**: Serilog, ELK, Grafana, Prometheus, OpenTelemetry, health checks.
- **Front-end**: Angular, React Query e micro frontends.

---

## 5. Resumo

Pelo roadmap de prioridade, o projeto cobre bem **SQL/PostgreSQL, APIs REST, Git, autenticação e
autorização, segurança e React**. As maiores lacunas em relação à stack ".NET Sênior" são o
ecossistema .NET em si, **testes automatizados**, **CI/CD**, **containers**, **mensageria** e
**observabilidade**.
