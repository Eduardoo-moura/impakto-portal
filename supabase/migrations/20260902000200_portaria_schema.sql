-- ============================================================================
-- 0002 - MODULO PORTARIA (esquema)
-- Referencia: PROJETO-WEB.md secao 6 ("Modelo de dados proposto")
--
-- Diferencas conscientes em relacao ao 6.2 do documento:
--   * a tabela `usuario` (com hash PBKDF2) nao existe: a autenticacao e do
--     Supabase Auth e o cadastro vive em public.profiles. Ver docs/DECISOES.md.
--   * tabelas prefixadas com portaria_ para manter os modulos separados dentro
--     do schema public (unico exposto pelo PostgREST por padrao).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Normalizacao. Sao as funcoes que substituem o REPLACE(REPLACE(...)) do SQL
-- do desktop (PROJETO-WEB 4.1) e permitem indice de verdade.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_norm_placa(p_texto text)
returns text language sql immutable parallel safe as $fn$
    select regexp_replace(upper(coalesce(p_texto, '')), '[^A-Z0-9]', '', 'g');
$fn$;

comment on function public.portaria_norm_placa(text) is
    'Equivale a Placa.Normalizar() do Mascaras.cs: so letras e digitos maiusculos.';

create or replace function public.portaria_norm_documento(p_texto text)
returns text language sql immutable parallel safe as $fn$
    select regexp_replace(upper(coalesce(p_texto, '')), '[^A-Z0-9]', '', 'g');
$fn$;

comment on function public.portaria_norm_documento(text) is
    'PROJETO-WEB 4.4: corrige a busca por documento, que no desktop era exata e '
    'nao achava os 846 documentos gravados com pontuacao.';

create or replace function public.portaria_norm_texto(p_texto text)
returns text language sql immutable parallel safe as $fn$
    select upper(btrim(regexp_replace(coalesce(p_texto, ''), '\s+', ' ', 'g')));
$fn$;

-- ---------------------------------------------------------------------------
-- CADASTRO
-- ---------------------------------------------------------------------------
create table if not exists public.portaria_empresa (
    id         bigint generated always as identity primary key,
    nome       text not null,
    nome_norm  text generated always as (public.portaria_norm_texto(nome)) stored,
    cnpj       text,
    criado_em  timestamptz not null default now(),
    constraint uq_portaria_empresa_norm unique (nome_norm)
);

create table if not exists public.portaria_pessoa (
    id             bigint generated always as identity primary key,
    documento      text not null,                -- como foi digitado
    documento_norm text generated always as (public.portaria_norm_documento(documento)) stored,
    tipo_documento text not null default 'OUTRO'
                   check (tipo_documento in ('CPF', 'RG', 'OUTRO')),
    nome           text not null,
    celular        text,
    empresa_id     bigint references public.portaria_empresa(id),
    observacao     text,
    ativo          boolean not null default true,
    criado_em      timestamptz not null default now(),
    atualizado_em  timestamptz not null default now(),
    constraint uq_portaria_pessoa_doc unique (documento_norm)
);

create index if not exists ix_portaria_pessoa_nome on public.portaria_pessoa (nome);

create table if not exists public.portaria_tipo_veiculo (
    id    bigint generated always as identity primary key,
    nome  text not null unique,                  -- FIORINO, TRUCK, 3/4 ...
    ativo boolean not null default true
);

-- de-para da migracao e da digitacao livre ('3/4.', 'FIORINO ' com espaco, ...)
create table if not exists public.portaria_tipo_veiculo_alias (
    alias   text primary key,
    tipo_id bigint not null references public.portaria_tipo_veiculo(id) on delete cascade
);

create table if not exists public.portaria_veiculo (
    id         bigint generated always as identity primary key,
    placa      text not null,                    -- grafia mais recente, aceita 'S/ PLACA'
    placa_norm text generated always as (public.portaria_norm_placa(placa)) stored,
    tipo_id    bigint references public.portaria_tipo_veiculo(id),
    criado_em  timestamptz not null default now()
);

create unique index if not exists uq_portaria_veiculo_placa_norm
    on public.portaria_veiculo (placa_norm);

-- ---------------------------------------------------------------------------
-- MOVIMENTO
-- ---------------------------------------------------------------------------
create table if not exists public.portaria_acesso (
    id         bigint generated always as identity primary key,
    pessoa_id  bigint not null references public.portaria_pessoa(id),
    veiculo_id bigint references public.portaria_veiculo(id),
    empresa_id bigint references public.portaria_empresa(id),

    -- snapshot: o que foi digitado no momento do acesso, imutavel.
    -- PROJETO-WEB 6.3: registro de acesso e documento historico.
    nome_snapshot         text not null,
    documento_snapshot    text not null,
    celular_snapshot      text,
    placa_snapshot        text,
    empresa_snapshot      text,
    tipo_veiculo_snapshot text,

    entrada_em timestamptz,          -- NULL = registro legado sem data
    saida_em   timestamptz,          -- NULL = ainda dentro
    prestador  boolean,              -- NULL preservado: "nao informado" existe
    agregado   boolean,

    usuario_entrada_id    uuid references public.profiles(id),
    usuario_entrada_login text,      -- preserva o login de usuario ja removido
    usuario_saida_id      uuid references public.profiles(id),
    usuario_saida_login   text,

    origem     text not null default 'WEB' check (origem in ('WEB', 'MIGRACAO_DESKTOP')),
    legado_id  bigint,               -- Veiculo.ID original
    criado_em  timestamptz not null default now(),

    constraint ck_portaria_saida_apos_entrada
        check (saida_em is null or entrada_em is null or saida_em >= entrada_em)
);

create index if not exists ix_portaria_acesso_entrada
    on public.portaria_acesso (entrada_em desc);
create index if not exists ix_portaria_acesso_dentro
    on public.portaria_acesso (entrada_em desc) where saida_em is null;
create index if not exists ix_portaria_acesso_pessoa
    on public.portaria_acesso (pessoa_id, entrada_em desc);
create index if not exists ix_portaria_acesso_veiculo
    on public.portaria_acesso (veiculo_id, entrada_em desc);
create unique index if not exists uq_portaria_acesso_legado
    on public.portaria_acesso (legado_id) where legado_id is not null;

-- substitui os 5 pares de colunas CPFAJUDANTE/NOMEAJUDANTE do desktop
create table if not exists public.portaria_acesso_acompanhante (
    id                 bigint generated always as identity primary key,
    acesso_id          bigint not null references public.portaria_acesso(id) on delete cascade,
    pessoa_id          bigint references public.portaria_pessoa(id),
    documento_snapshot text,
    nome_snapshot      text not null,
    ordem              int not null default 1
);

create index if not exists ix_portaria_acompanhante_acesso
    on public.portaria_acesso_acompanhante (acesso_id);

create table if not exists public.portaria_mercadoria (
    id               bigint generated always as identity primary key,
    chegada_em       timestamptz not null default now(),
    destinatario     text not null,                    -- unico obrigatorio
    empresa_id       bigint references public.portaria_empresa(id),
    empresa_snapshot text,
    entregador       text,                             -- quem trouxe
    observacao       text,

    usuario_registro_id    uuid references public.profiles(id),
    usuario_registro_login text,
    recebedor              text,                       -- porteiro que recebeu

    entregue_em            timestamptz,                -- NULL = ainda na portaria
    retirado_por           text,
    usuario_entrega_id     uuid references public.profiles(id),
    usuario_entrega_login  text,
    legado_id              bigint,

    constraint ck_portaria_entrega_coerente
        check ((entregue_em is null and retirado_por is null)
            or (entregue_em is not null and retirado_por is not null))
);

create index if not exists ix_portaria_mercadoria_pendente
    on public.portaria_mercadoria (chegada_em desc) where entregue_em is null;
create index if not exists ix_portaria_mercadoria_chegada
    on public.portaria_mercadoria (chegada_em desc);

-- ---------------------------------------------------------------------------
-- AUDITORIA - append only (PROJETO-WEB 4.7)
-- ---------------------------------------------------------------------------
create table if not exists public.portaria_auditoria (
    id            bigint generated always as identity primary key,
    em            timestamptz not null default now(),
    usuario_id    uuid references public.profiles(id),
    usuario_login text,
    usuario_nome  text,        -- congelado no momento do evento
    tipo          text not null check (tipo in ('ACESSO', 'VEICULO', 'MERCADORIA', 'USUARIO')),
    acao          text not null,
    registro      text,        -- placa, id, login do alvo
    detalhe       text,
    dados         jsonb,
    ip            text,
    maquina       text
);

create index if not exists ix_portaria_auditoria_em
    on public.portaria_auditoria (em desc);
create index if not exists ix_portaria_auditoria_usuario
    on public.portaria_auditoria (usuario_login, em desc);
create index if not exists ix_portaria_auditoria_tipo
    on public.portaria_auditoria (tipo, em desc);

-- ---------------------------------------------------------------------------
-- Realtime: substitui o Timer de 5 s do desktop (PROJETO-WEB 4.5 / 10)
-- ---------------------------------------------------------------------------
do $do$
begin
    begin
        alter publication supabase_realtime add table public.portaria_acesso;
    exception when duplicate_object then null;
    end;
    begin
        alter publication supabase_realtime add table public.portaria_mercadoria;
    exception when duplicate_object then null;
    end;
exception when undefined_object then
    raise notice 'publication supabase_realtime inexistente - ignorado';
end;
$do$;
