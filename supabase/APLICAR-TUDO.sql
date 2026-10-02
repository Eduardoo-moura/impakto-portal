-- ############################################################################
-- IMPAKTO - PORTAL DO SISTEMA
-- Script unico de aplicacao manual no SQL Editor. Idempotente.
--
-- ORDEM:
--   1) 20260902000100_core.sql
--   2) 20260902000200_portaria_schema.sql
--   3) 20260902000300_portaria_functions.sql
--   4) 20260902000400_portaria_rls.sql
--   5) 20260902000500_seed.sql
--   6) 20260902000600_api_chaves.sql
--   7) 20260903000700_agendamento.sql
--   8) 20260903000800_mercadoria_fotos.sql
--   9) 20260903000900_foto_remocao.sql
--   10) 20260903001000_corrige_gatilho_agendamento.sql
--   11) 20260904001100_agendamento_entrada_direta.sql
--   12) 20260904001200_saida_com_horario.sql
--   13) 20260914001300_motorista_foto.sql
--   14) 20260915001400_sugestoes.sql
--   15) 20260915001500_sugestao_exclusao.sql
--   16) 20260916001600_resumo_dentro_hoje.sql
--   17) 20260916001700_excluir_acesso.sql
--   18) 20260916001800_mercadoria_recebido_por.sql
--   19) 20260916001900_rls_desempenho.sql
--   20) 20261002002000_retirar_foto_motorista.sql
-- ############################################################################



-- ==================== ARQUIVO 1/20: 20260902000100_core.sql ====================

-- ============================================================================
-- 0001 - NUCLEO: departamentos, perfis, vinculo usuario x departamento
-- Referencia: PROMPT_MIGRACAO_VERCEL_SUPABASE.md secoes 3, 4, 5, 6 e 12
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- departments
-- ---------------------------------------------------------------------------
create table if not exists public.departments (
    id          uuid primary key default gen_random_uuid(),
    slug        text not null unique,           -- usado na rota: /portaria, /rh ...
    name        text not null,
    description text,
    icone       text,                           -- nome do icone exibido no card
    ordem       int  not null default 0,
    active      boolean not null default true,
    created_at  timestamptz not null default now()
);

comment on table public.departments is
    'Modulos do portal. O slug e a pasta da rota em src/app.';

-- ---------------------------------------------------------------------------
-- profiles - espelho de auth.users
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
    id                   uuid primary key references auth.users(id) on delete cascade,
    full_name            text,
    email                text,
    login                text unique,           -- login curto herdado do desktop
    is_platform_admin    boolean not null default false,
    must_change_password boolean not null default false,
    active               boolean not null default true,
    last_login_at        timestamptz,
    created_at           timestamptz not null default now(),
    updated_at           timestamptz not null default now()
);

comment on column public.profiles.login is
    'Login curto do desktop. O e-mail do Auth e o login somado ao dominio configurado.';
comment on column public.profiles.must_change_password is
    'PROJETO-WEB 4.9: credencial inicial nunca chega a producao sem troca.';

create index if not exists ix_profiles_login on public.profiles (login);

-- ---------------------------------------------------------------------------
-- user_departments
-- ---------------------------------------------------------------------------
create table if not exists public.user_departments (
    id            uuid primary key default gen_random_uuid(),
    user_id       uuid not null references public.profiles(id) on delete cascade,
    department_id uuid not null references public.departments(id) on delete cascade,
    -- admin    = nivel 1 do desktop (cadastro de usuarios + auditoria)
    -- operador = nivel 2 do desktop (operacao)
    role          text not null default 'operador' check (role in ('admin', 'operador')),
    created_at    timestamptz not null default now(),
    constraint uq_user_department unique (user_id, department_id)
);

create index if not exists ix_user_departments_user on public.user_departments (user_id);

-- ---------------------------------------------------------------------------
-- Criacao automatica do perfil (secao 5 do prompt)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
    insert into public.profiles (id, full_name, email, login, must_change_password)
    values (
        new.id,
        coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'nome'),
        new.email,
        upper(coalesce(new.raw_user_meta_data ->> 'login', split_part(new.email, '@', 1))),
        coalesce((new.raw_user_meta_data ->> 'must_change_password')::boolean, false)
    )
    on conflict (id) do update
        set email     = excluded.email,
            full_name = coalesce(excluded.full_name, public.profiles.full_name);
    return new;
end;
$fn$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $fn$
begin
    new.updated_at = now();
    return new;
end;
$fn$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
    before update on public.profiles
    for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Helpers de autorizacao.
-- SECURITY DEFINER de proposito: sao chamados de dentro das policies e nao
-- podem disparar recursao de RLS ao ler profiles / user_departments.
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.active and p.is_platform_admin
    );
$fn$;

create or replace function public.has_department(p_slug text)
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select public.is_platform_admin()
        or exists (
            select 1
            from public.user_departments ud
            join public.departments d on d.id = ud.department_id
            join public.profiles p     on p.id = ud.user_id
            where ud.user_id = auth.uid()
              and p.active
              and d.active
              and d.slug = p_slug
        );
$fn$;

create or replace function public.is_department_admin(p_slug text)
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select public.is_platform_admin()
        or exists (
            select 1
            from public.user_departments ud
            join public.departments d on d.id = ud.department_id
            join public.profiles p     on p.id = ud.user_id
            where ud.user_id = auth.uid()
              and p.active
              and d.active
              and d.slug = p_slug
              and ud.role = 'admin'
        );
$fn$;

-- ---------------------------------------------------------------------------
-- RLS (secao 6 do prompt) - o front NUNCA e a unica barreira
-- ---------------------------------------------------------------------------
alter table public.departments      enable row level security;
alter table public.profiles         enable row level security;
alter table public.user_departments enable row level security;

drop policy if exists departments_select on public.departments;
create policy departments_select on public.departments
    for select to authenticated
    using (active or public.is_platform_admin());

drop policy if exists departments_admin on public.departments;
create policy departments_admin on public.departments
    for all to authenticated
    using (public.is_platform_admin()) with check (public.is_platform_admin());

-- O usuario le o proprio perfil. O admin do departamento le os perfis para
-- montar o filtro "por porteiro" dos relatorios e a tela de usuarios.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
    for select to authenticated
    using (
        id = auth.uid()
        or public.is_platform_admin()
        or public.is_department_admin('portaria')
    );

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
    for update to authenticated
    using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_admin on public.profiles;
create policy profiles_admin on public.profiles
    for all to authenticated
    using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists user_departments_select_own on public.user_departments;
create policy user_departments_select_own on public.user_departments
    for select to authenticated
    using (
        user_id = auth.uid()
        or public.is_platform_admin()
        or public.is_department_admin('portaria')
    );

drop policy if exists user_departments_admin on public.user_departments;
create policy user_departments_admin on public.user_departments
    for all to authenticated
    using (public.is_platform_admin()) with check (public.is_platform_admin());


-- ==================== ARQUIVO 2/20: 20260902000200_portaria_schema.sql ====================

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


-- ==================== ARQUIVO 3/20: 20260902000300_portaria_functions.sql ====================

-- ============================================================================
-- 0003 - MODULO PORTARIA (regras de negocio no banco)
--
-- As operacoes que tocam mais de uma tabela vivem aqui, e nao no front, por
-- tres motivos: atomicidade, auditoria garantida e validacao que o cliente nao
-- pode pular (PROJETO-WEB secao 8, "Regras de validacao no servidor").
-- Todas SECURITY INVOKER: o RLS do usuario continua valendo dentro delas.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- CPF: modulo 11 nos dois digitos verificadores, rejeita digitos repetidos.
-- Porta direta de Mascaras.cs / Documento.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_cpf_valido(p_doc text)
returns boolean language plpgsql immutable as $fn$
declare
    v_num text := regexp_replace(coalesce(p_doc, ''), '[^0-9]', '', 'g');
    v_soma int;
    v_dig int;
    i int;
begin
    if length(v_num) <> 11 then
        return false;
    end if;
    if v_num ~ '^(.)\1{10}$' then
        return false;   -- 00000000000, 11111111111, ...
    end if;

    v_soma := 0;
    for i in 1..9 loop
        v_soma := v_soma + substr(v_num, i, 1)::int * (11 - i);
    end loop;
    v_dig := 11 - (v_soma % 11);
    if v_dig >= 10 then v_dig := 0; end if;
    if v_dig <> substr(v_num, 10, 1)::int then
        return false;
    end if;

    v_soma := 0;
    for i in 1..10 loop
        v_soma := v_soma + substr(v_num, i, 1)::int * (12 - i);
    end loop;
    v_dig := 11 - (v_soma % 11);
    if v_dig >= 10 then v_dig := 0; end if;

    return v_dig = substr(v_num, 11, 1)::int;
end;
$fn$;

create or replace function public.portaria_tipo_documento(p_doc text)
returns text language sql immutable as $fn$
    select case
        when public.portaria_cpf_valido(p_doc) then 'CPF'
        when length(regexp_replace(coalesce(p_doc, ''), '[^0-9]', '', 'g')) <= 10
             and public.portaria_norm_documento(p_doc) <> '' then 'RG'
        else 'OUTRO'
    end;
$fn$;

-- ---------------------------------------------------------------------------
-- Auditoria. Nunca derruba a operacao de negocio (PROJETO-WEB 4.7).
-- ---------------------------------------------------------------------------
create or replace function public.portaria_log(
    p_tipo     text,
    p_acao     text,
    p_registro text default null,
    p_detalhe  text default null,
    p_dados    jsonb default null
) returns void language plpgsql as $fn$
declare
    v_login text;
    v_nome  text;
begin
    begin
        select p.login, coalesce(p.full_name, p.login)
          into v_login, v_nome
          from public.profiles p
         where p.id = auth.uid();

        insert into public.portaria_auditoria
            (usuario_id, usuario_login, usuario_nome, tipo, acao, registro, detalhe, dados)
        values
            (auth.uid(), v_login, v_nome, p_tipo, p_acao, p_registro, p_detalhe, p_dados);
    exception when others then
        -- auditoria que derruba a operacao vira incentivo para desliga-la
        raise notice 'falha ao gravar auditoria: %', sqlerrm;
    end;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Upserts de cadastro
-- ---------------------------------------------------------------------------
create or replace function public.portaria_upsert_empresa(p_nome text)
returns bigint language plpgsql as $fn$
declare
    v_id bigint;
begin
    if public.portaria_norm_texto(p_nome) = '' then
        return null;
    end if;
    insert into public.portaria_empresa as e (nome)
    values (btrim(p_nome))
    on conflict (nome_norm) do update set nome = e.nome   -- no-op: so devolve o id
    returning e.id into v_id;
    return v_id;
end;
$fn$;

create or replace function public.portaria_upsert_tipo_veiculo(p_nome text)
returns bigint language plpgsql as $fn$
declare
    v_alias text := public.portaria_norm_texto(p_nome);
    v_id bigint;
begin
    if v_alias = '' then
        return null;
    end if;

    -- 1) de-para (resolve '3/4.', 'FIORINO ' com espaco, etc.)
    select tipo_id into v_id from public.portaria_tipo_veiculo_alias where alias = v_alias;
    if v_id is not null then
        return v_id;
    end if;

    -- 2) tipo ja cadastrado
    select id into v_id from public.portaria_tipo_veiculo where nome = v_alias;
    if v_id is not null then
        return v_id;
    end if;

    -- 3) tipo novo digitado pelo porteiro: entra na tabela ja normalizado,
    --    para nao repetir a cauda longa de TIPOVEICULO do desktop.
    insert into public.portaria_tipo_veiculo as t (nome) values (v_alias)
    on conflict (nome) do update set nome = t.nome
    returning t.id into v_id;
    return v_id;
end;
$fn$;

create or replace function public.portaria_upsert_pessoa(
    p_documento  text,
    p_nome       text,
    p_celular    text default null,
    p_empresa_id bigint default null
) returns bigint language plpgsql as $fn$
declare
    v_id bigint;
begin
    if public.portaria_norm_documento(p_documento) = '' then
        return null;
    end if;

    insert into public.portaria_pessoa as pe (documento, nome, celular, empresa_id, tipo_documento)
    values (
        btrim(p_documento),
        coalesce(nullif(btrim(p_nome), ''), '(SEM NOME)'),
        nullif(btrim(coalesce(p_celular, '')), ''),
        p_empresa_id,
        public.portaria_tipo_documento(p_documento)
    )
    on conflict (documento_norm) do update
        set nome          = coalesce(nullif(btrim(excluded.nome), '(SEM NOME)'), pe.nome),
            celular       = coalesce(excluded.celular, pe.celular),
            empresa_id    = coalesce(excluded.empresa_id, pe.empresa_id),
            atualizado_em = now()
    returning pe.id into v_id;

    return v_id;
end;
$fn$;

create or replace function public.portaria_upsert_veiculo(p_placa text, p_tipo_id bigint)
returns bigint language plpgsql as $fn$
declare
    v_id bigint;
begin
    if btrim(coalesce(p_placa, '')) = '' then
        return null;
    end if;

    -- 'S/ PLACA' e outras fora de padrao continuam validas: a portaria precisa
    -- registrar veiculo sem placa (PROJETO-WEB 4.1).
    insert into public.portaria_veiculo as v (placa, tipo_id)
    values (btrim(p_placa), p_tipo_id)
    on conflict (placa_norm) do update
        set placa   = excluded.placa,                       -- mantem a grafia mais recente
            tipo_id = coalesce(excluded.tipo_id, v.tipo_id)
    returning v.id into v_id;

    return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- GRADE DO MOVIMENTO
-- Duas origens somadas (PROJETO-WEB 4.5):
--   1. tudo que entrou hoje;
--   2. tudo sem saida nos ultimos p_dias dias.
-- A data e sempre avaliada no fuso da portaria - o bug de DATE('now') em UTC
-- deixava a grade vazia depois das 21 h, no meio do turno da madrugada.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_grade(
    p_dias int  default 3,
    p_fuso text default 'America/Sao_Paulo'
) returns table (
    id                bigint,
    entrada_em        timestamptz,
    saida_em          timestamptz,
    documento         text,
    nome              text,
    celular           text,
    acompanhantes     text,
    qtd_acompanhantes int,
    placa             text,
    tipo_veiculo      text,
    prestador         boolean,
    agregado          boolean,
    empresa           text,
    usuario_entrada   text,
    pendencia_antiga  boolean
) language sql stable as $fn$
    with hoje as (
        select (now() at time zone p_fuso)::date as d
    )
    select
        a.id,
        a.entrada_em,
        a.saida_em,
        a.documento_snapshot,
        a.nome_snapshot,
        a.celular_snapshot,
        (select string_agg(ac.nome_snapshot, ', ' order by ac.ordem)
           from public.portaria_acesso_acompanhante ac where ac.acesso_id = a.id),
        (select count(*)::int
           from public.portaria_acesso_acompanhante ac where ac.acesso_id = a.id),
        a.placa_snapshot,
        a.tipo_veiculo_snapshot,
        a.prestador,
        a.agregado,
        a.empresa_snapshot,
        a.usuario_entrada_login,
        ((a.entrada_em at time zone p_fuso)::date < hoje.d) as pendencia_antiga
    from public.portaria_acesso a
    cross join hoje
    where a.entrada_em is not null           -- deixa de fora a importacao legada sem data
      and (
            (a.entrada_em at time zone p_fuso)::date = hoje.d
         or (a.saida_em is null
             and (a.entrada_em at time zone p_fuso)::date >= hoje.d - (greatest(p_dias, 1) - 1))
      )
    order by a.entrada_em desc;
$fn$;

-- ---------------------------------------------------------------------------
-- BUSCA / PRE-PREENCHIMENTO - traz a visita mais recente
-- ---------------------------------------------------------------------------
create or replace function public.portaria_ultima_visita(
    p_placa     text default null,
    p_documento text default null
) returns jsonb language plpgsql stable as $fn$
declare
    v_placa text := public.portaria_norm_placa(p_placa);
    v_doc   text := public.portaria_norm_documento(p_documento);
    v_row   public.portaria_acesso%rowtype;
    v_acomp jsonb;
begin
    if v_placa = '' and v_doc = '' then
        return null;
    end if;

    select a.* into v_row
      from public.portaria_acesso a
      left join public.portaria_veiculo v on v.id = a.veiculo_id
      left join public.portaria_pessoa  p on p.id = a.pessoa_id
     where (v_placa <> '' and (v.placa_norm = v_placa
                               or public.portaria_norm_placa(a.placa_snapshot) = v_placa))
        or (v_doc  <> '' and (p.documento_norm = v_doc
                               or public.portaria_norm_documento(a.documento_snapshot) = v_doc))
     order by a.entrada_em desc nulls last, a.id desc
     limit 1;

    if not found then
        return null;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
               'documento', ac.documento_snapshot,
               'nome',      ac.nome_snapshot,
               'ordem',     ac.ordem
           ) order by ac.ordem), '[]'::jsonb)
      into v_acomp
      from public.portaria_acesso_acompanhante ac
     where ac.acesso_id = v_row.id;

    return jsonb_build_object(
        'acesso_id',     v_row.id,
        'documento',     v_row.documento_snapshot,
        'nome',          v_row.nome_snapshot,
        'celular',       v_row.celular_snapshot,
        'placa',         v_row.placa_snapshot,
        'tipo_veiculo',  v_row.tipo_veiculo_snapshot,
        'empresa',       v_row.empresa_snapshot,
        'prestador',     v_row.prestador,
        'agregado',      v_row.agregado,
        'entrada_em',    v_row.entrada_em,
        'acompanhantes', v_acomp
    );
end;
$fn$;

create or replace function public.portaria_historico(
    p_placa     text default null,
    p_documento text default null,
    p_limite    int  default 50
) returns table (
    id           bigint,
    entrada_em   timestamptz,
    saida_em     timestamptz,
    nome         text,
    documento    text,
    placa        text,
    tipo_veiculo text,
    empresa      text
) language sql stable as $fn$
    select a.id, a.entrada_em, a.saida_em, a.nome_snapshot, a.documento_snapshot,
           a.placa_snapshot, a.tipo_veiculo_snapshot, a.empresa_snapshot
      from public.portaria_acesso a
      left join public.portaria_veiculo v on v.id = a.veiculo_id
      left join public.portaria_pessoa  p on p.id = a.pessoa_id
     where (public.portaria_norm_placa(p_placa) <> ''
            and (v.placa_norm = public.portaria_norm_placa(p_placa)
                 or public.portaria_norm_placa(a.placa_snapshot) = public.portaria_norm_placa(p_placa)))
        or (public.portaria_norm_documento(p_documento) <> ''
            and (p.documento_norm = public.portaria_norm_documento(p_documento)
                 or public.portaria_norm_documento(a.documento_snapshot) = public.portaria_norm_documento(p_documento)))
     order by a.entrada_em desc nulls last, a.id desc
     limit greatest(coalesce(p_limite, 50), 1);
$fn$;

-- ---------------------------------------------------------------------------
-- REGISTRAR ENTRADA
-- ---------------------------------------------------------------------------
create or replace function public.portaria_registrar_entrada(p_dados jsonb)
returns bigint language plpgsql as $fn$
declare
    v_nome      text := public.portaria_norm_texto(p_dados ->> 'nome');
    v_doc       text := btrim(upper(coalesce(p_dados ->> 'documento', '')));
    v_celular   text := btrim(coalesce(p_dados ->> 'celular', ''));
    v_placa     text := btrim(upper(coalesce(p_dados ->> 'placa', '')));
    v_tipo      text := public.portaria_norm_texto(p_dados ->> 'tipo_veiculo');
    v_empresa   text := public.portaria_norm_texto(p_dados ->> 'empresa');
    v_empresa_id bigint;
    v_tipo_id    bigint;
    v_pessoa_id  bigint;
    v_veiculo_id bigint;
    v_acesso_id  bigint;
    v_login      text;
    v_item       jsonb;
    v_ordem      int := 0;
    v_qtd        int := 0;
begin
    -- obrigatorios (Frm_Veiculo.btn_Salvar, passos 1 e 2)
    if v_nome = '' then
        raise exception 'NOME e obrigatorio' using errcode = 'check_violation';
    end if;
    if public.portaria_norm_documento(v_doc) = '' then
        raise exception 'RG/CPF e obrigatorio' using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    v_empresa_id := public.portaria_upsert_empresa(v_empresa);
    v_tipo_id    := public.portaria_upsert_tipo_veiculo(v_tipo);
    v_pessoa_id  := public.portaria_upsert_pessoa(v_doc, v_nome, v_celular, v_empresa_id);
    v_veiculo_id := public.portaria_upsert_veiculo(v_placa, v_tipo_id);

    insert into public.portaria_acesso (
        pessoa_id, veiculo_id, empresa_id,
        nome_snapshot, documento_snapshot, celular_snapshot,
        placa_snapshot, empresa_snapshot, tipo_veiculo_snapshot,
        entrada_em, saida_em, prestador, agregado,
        usuario_entrada_id, usuario_entrada_login, origem
    ) values (
        v_pessoa_id, v_veiculo_id, v_empresa_id,
        v_nome, v_doc, nullif(v_celular, ''),
        nullif(v_placa, ''), nullif(v_empresa, ''), nullif(v_tipo, ''),
        now(), null,
        case when p_dados ->> 'prestador' is null then null
             else (p_dados ->> 'prestador')::boolean end,
        case when p_dados ->> 'agregado' is null then null
             else (p_dados ->> 'agregado')::boolean end,
        auth.uid(), v_login, 'WEB'
    ) returning id into v_acesso_id;

    -- acompanhantes: colecao sem limite fixo, compactada sem buracos
    for v_item in select * from jsonb_array_elements(coalesce(p_dados -> 'acompanhantes', '[]'::jsonb))
    loop
        if public.portaria_norm_texto(v_item ->> 'nome') <> ''
           or public.portaria_norm_documento(v_item ->> 'documento') <> '' then
            v_ordem := v_ordem + 1;
            insert into public.portaria_acesso_acompanhante
                (acesso_id, pessoa_id, documento_snapshot, nome_snapshot, ordem)
            values (
                v_acesso_id,
                public.portaria_upsert_pessoa(v_item ->> 'documento', v_item ->> 'nome'),
                nullif(btrim(upper(coalesce(v_item ->> 'documento', ''))), ''),
                public.portaria_norm_texto(v_item ->> 'nome'),
                v_ordem
            );
        end if;
    end loop;
    v_qtd := v_ordem;

    perform public.portaria_log(
        'VEICULO', 'ENTRADA REGISTRADA',
        coalesce(nullif(v_placa, ''), '(sem placa)'),
        v_nome || case when v_qtd > 0 then ' (+' || v_qtd || ' ajudante(s))' else '' end,
        jsonb_build_object('acesso_id', v_acesso_id, 'documento', v_doc, 'empresa', v_empresa)
    );

    return v_acesso_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- REGISTRAR SAIDA
-- Retorna { ok, conflito, saida_anterior }. O desktop deixava sobrescrever sem
-- perguntar; aqui a sobrescrita exige p_forcar (PROJETO-WEB 4.5).
-- ---------------------------------------------------------------------------
create or replace function public.portaria_registrar_saida(
    p_acesso_id bigint,
    p_forcar    boolean default false
) returns jsonb language plpgsql as $fn$
declare
    v_row   public.portaria_acesso%rowtype;
    v_login text;
    v_agora timestamptz := now();
begin
    select * into v_row from public.portaria_acesso where id = p_acesso_id for update;
    if not found then
        raise exception 'Registro de acesso % nao encontrado', p_acesso_id
            using errcode = 'no_data_found';
    end if;

    if v_row.saida_em is not null and not coalesce(p_forcar, false) then
        return jsonb_build_object('ok', false, 'conflito', true,
                                  'saida_anterior', v_row.saida_em);
    end if;

    if v_row.entrada_em is not null and v_agora < v_row.entrada_em then
        raise exception 'A saida nao pode ser anterior a entrada'
            using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_acesso
       set saida_em            = v_agora,
           usuario_saida_id    = auth.uid(),
           usuario_saida_login = v_login
     where id = p_acesso_id;

    perform public.portaria_log(
        'VEICULO',
        case when v_row.saida_em is null then 'SAIDA REGISTRADA' else 'SAIDA SOBRESCRITA' end,
        coalesce(nullif(v_row.placa_snapshot, ''), '(sem placa)'),
        v_row.nome_snapshot
            || case when v_row.saida_em is not null
                    then ' | saida anterior: ' || to_char(v_row.saida_em, 'DD/MM/YYYY HH24:MI:SS')
                    else '' end,
        jsonb_build_object('acesso_id', p_acesso_id, 'saida_anterior', v_row.saida_em)
    );

    return jsonb_build_object('ok', true, 'conflito', false,
                              'saida_anterior', v_row.saida_em, 'saida_em', v_agora);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- MERCADORIAS
-- ---------------------------------------------------------------------------
create or replace function public.portaria_mercadoria_registrar(p_dados jsonb)
returns bigint language plpgsql as $fn$
declare
    v_dest    text := public.portaria_norm_texto(p_dados ->> 'destinatario');
    v_empresa text := public.portaria_norm_texto(p_dados ->> 'empresa');
    v_id      bigint;
    v_login   text;
    v_nome    text;
begin
    if v_dest = '' then
        raise exception 'DESTINATARIO e obrigatorio' using errcode = 'check_violation';
    end if;

    select p.login, coalesce(p.full_name, p.login) into v_login, v_nome
      from public.profiles p where p.id = auth.uid();

    insert into public.portaria_mercadoria (
        destinatario, empresa_id, empresa_snapshot, entregador, observacao,
        usuario_registro_id, usuario_registro_login, recebedor
    ) values (
        v_dest,
        public.portaria_upsert_empresa(v_empresa),
        nullif(v_empresa, ''),
        nullif(public.portaria_norm_texto(p_dados ->> 'entregador'), ''),
        nullif(btrim(coalesce(p_dados ->> 'observacao', '')), ''),
        auth.uid(), v_login, v_nome
    ) returning id into v_id;

    perform public.portaria_log('MERCADORIA', 'CHEGADA REGISTRADA', v_id::text,
        v_dest || case when v_empresa <> '' then ' | ' || v_empresa else '' end);

    return v_id;
end;
$fn$;

create or replace function public.portaria_mercadoria_entregar(
    p_id           bigint,
    p_retirado_por text
) returns void language plpgsql as $fn$
declare
    v_row   public.portaria_mercadoria%rowtype;
    v_quem  text := public.portaria_norm_texto(p_retirado_por);
    v_login text;
begin
    if v_quem = '' then
        raise exception 'Informe quem esta retirando' using errcode = 'check_violation';
    end if;

    select * into v_row from public.portaria_mercadoria where id = p_id for update;
    if not found then
        raise exception 'Mercadoria % nao encontrada', p_id using errcode = 'no_data_found';
    end if;
    if v_row.entregue_em is not null then
        raise exception 'Esta mercadoria ja foi entregue em %',
            to_char(v_row.entregue_em, 'DD/MM/YYYY HH24:MI') using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_mercadoria
       set entregue_em           = now(),
           retirado_por          = v_quem,
           usuario_entrega_id    = auth.uid(),
           usuario_entrega_login = v_login
     where id = p_id;

    perform public.portaria_log('MERCADORIA', 'ENTREGA CONFIRMADA', p_id::text,
        v_row.destinatario || ' | retirado por ' || v_quem);
end;
$fn$;

create or replace function public.portaria_mercadoria_desfazer_entrega(p_id bigint)
returns void language plpgsql as $fn$
declare
    v_row public.portaria_mercadoria%rowtype;
begin
    select * into v_row from public.portaria_mercadoria where id = p_id for update;
    if not found then
        raise exception 'Mercadoria % nao encontrada', p_id using errcode = 'no_data_found';
    end if;
    if v_row.entregue_em is null then
        raise exception 'Esta mercadoria nao esta entregue' using errcode = 'check_violation';
    end if;

    update public.portaria_mercadoria
       set entregue_em = null, retirado_por = null,
           usuario_entrega_id = null, usuario_entrega_login = null
     where id = p_id;

    -- operacao reversivel, mas rastreada (PROJETO-WEB 4.6)
    perform public.portaria_log('MERCADORIA', 'ENTREGA DESFEITA', p_id::text,
        v_row.destinatario
            || ' | havia sido retirada por ' || coalesce(v_row.retirado_por, '?')
            || ' em ' || to_char(v_row.entregue_em, 'DD/MM/YYYY HH24:MI')
            || ' | liberada por ' || coalesce(v_row.usuario_entrega_login, '?'),
        jsonb_build_object('retirado_por', v_row.retirado_por,
                           'entregue_em', v_row.entregue_em,
                           'usuario_entrega', v_row.usuario_entrega_login));
end;
$fn$;

-- ---------------------------------------------------------------------------
-- RESUMO DO TURNO (mostrado apos a troca de usuario)
-- ---------------------------------------------------------------------------
create or replace function public.portaria_resumo(p_fuso text default 'America/Sao_Paulo')
returns jsonb language sql stable as $fn$
    select jsonb_build_object(
        'entradas_hoje', (
            select count(*) from public.portaria_acesso a
             where (a.entrada_em at time zone p_fuso)::date = (now() at time zone p_fuso)::date),
        'dentro_agora', (
            select count(*) from public.portaria_acesso a
             where a.saida_em is null and a.entrada_em is not null),
        'mercadorias_pendentes', (
            select count(*) from public.portaria_mercadoria m where m.entregue_em is null)
    );
$fn$;


-- ==================== ARQUIVO 4/20: 20260902000400_portaria_rls.sql ====================

-- ============================================================================
-- 0004 - MODULO PORTARIA (RLS e privilegios)
--
-- Regra geral: quem tem o departamento 'portaria' opera; quem e admin do
-- departamento (nivel 1 do desktop) tambem le a auditoria e administra gente.
-- Esconder o botao nao e autorizacao (PROJETO-WEB 4.9): a barreira e aqui.
-- ============================================================================

alter table public.portaria_empresa              enable row level security;
alter table public.portaria_pessoa               enable row level security;
alter table public.portaria_tipo_veiculo         enable row level security;
alter table public.portaria_tipo_veiculo_alias   enable row level security;
alter table public.portaria_veiculo              enable row level security;
alter table public.portaria_acesso               enable row level security;
alter table public.portaria_acesso_acompanhante  enable row level security;
alter table public.portaria_mercadoria           enable row level security;
alter table public.portaria_auditoria            enable row level security;

-- ---------------------------------------------------------------------------
-- Cadastro e movimento: leitura e escrita para o time da portaria.
-- Nao existe policy de DELETE em acesso/mercadoria: registro de portaria e
-- documento historico, se corrige por novo evento, nao por exclusao.
-- ---------------------------------------------------------------------------
do $do$
declare
    t text;
begin
    foreach t in array array[
        'portaria_empresa', 'portaria_pessoa', 'portaria_tipo_veiculo',
        'portaria_tipo_veiculo_alias', 'portaria_veiculo', 'portaria_acesso',
        'portaria_acesso_acompanhante', 'portaria_mercadoria'
    ] loop
        execute format('drop policy if exists %I_select on public.%I', t, t);
        execute format($p$create policy %I_select on public.%I
                            for select to authenticated
                            using (public.has_department('portaria'))$p$, t, t);

        execute format('drop policy if exists %I_insert on public.%I', t, t);
        execute format($p$create policy %I_insert on public.%I
                            for insert to authenticated
                            with check (public.has_department('portaria'))$p$, t, t);

        execute format('drop policy if exists %I_update on public.%I', t, t);
        execute format($p$create policy %I_update on public.%I
                            for update to authenticated
                            using (public.has_department('portaria'))
                            with check (public.has_department('portaria'))$p$, t, t);
    end loop;
end;
$do$;

-- Manutencao de cadastro (corrigir tipo de veiculo, consolidar empresa) so
-- para o admin do departamento.
drop policy if exists portaria_tipo_veiculo_delete on public.portaria_tipo_veiculo;
create policy portaria_tipo_veiculo_delete on public.portaria_tipo_veiculo
    for delete to authenticated using (public.is_department_admin('portaria'));

drop policy if exists portaria_tipo_veiculo_alias_delete on public.portaria_tipo_veiculo_alias;
create policy portaria_tipo_veiculo_alias_delete on public.portaria_tipo_veiculo_alias
    for delete to authenticated using (public.is_department_admin('portaria'));

-- Acompanhante pode sumir junto com o acesso (cascade) e ser corrigido pelo
-- admin enquanto o acesso esta aberto.
drop policy if exists portaria_acompanhante_delete on public.portaria_acesso_acompanhante;
create policy portaria_acompanhante_delete on public.portaria_acesso_acompanhante
    for delete to authenticated using (public.is_department_admin('portaria'));

-- ---------------------------------------------------------------------------
-- Auditoria: append-only. Todo mundo do departamento grava (via portaria_log),
-- so o nivel 1 le. Sem policy de UPDATE nem DELETE - nem o admin apaga trilha.
-- ---------------------------------------------------------------------------
-- Qualquer autenticado consegue APENDAR (o login e auditado antes de o usuario
-- ter departamento resolvido). Ninguem le sem ser nivel 1, ninguem altera.
drop policy if exists portaria_auditoria_insert on public.portaria_auditoria;
create policy portaria_auditoria_insert on public.portaria_auditoria
    for insert to authenticated
    with check (usuario_id is null or usuario_id = auth.uid());

drop policy if exists portaria_auditoria_select on public.portaria_auditoria;
create policy portaria_auditoria_select on public.portaria_auditoria
    for select to authenticated
    using (public.is_department_admin('portaria'));

-- ---------------------------------------------------------------------------
-- Privilegios de tabela (o RLS so filtra o que o GRANT ja permitiu)
-- ---------------------------------------------------------------------------
grant select, insert, update on
    public.portaria_empresa, public.portaria_pessoa, public.portaria_tipo_veiculo,
    public.portaria_tipo_veiculo_alias, public.portaria_veiculo, public.portaria_acesso,
    public.portaria_acesso_acompanhante, public.portaria_mercadoria
    to authenticated;

grant delete on
    public.portaria_tipo_veiculo, public.portaria_tipo_veiculo_alias,
    public.portaria_acesso_acompanhante
    to authenticated;

grant select, insert on public.portaria_auditoria to authenticated;
grant select on public.departments, public.profiles, public.user_departments to authenticated;
grant update on public.profiles to authenticated;

revoke all on public.portaria_auditoria from anon;
revoke all on public.portaria_acesso   from anon;
revoke all on public.portaria_pessoa   from anon;
revoke all on public.portaria_mercadoria from anon;


-- ==================== ARQUIVO 5/20: 20260902000500_seed.sql ====================

-- ============================================================================
-- 0005 - SEED: departamentos e tipos de veiculo
-- ============================================================================

insert into public.departments (slug, name, description, icone, ordem, active) values
    ('portaria',    'Portaria',    'Controle de acesso de veiculos e pessoas, mercadorias e relatorios', 'portaria',    1, true),
    ('compras',     'Compras',     'Requisicoes, cotacoes e pedidos de compra',                          'compras',     2, true),
    ('rh',          'RH',          'Pessoal, ponto e documentos',                                        'rh',          3, true),
    ('ti',          'TI',          'Chamados, ativos e acessos',                                         'ti',          4, true),
    ('financeiro',  'Financeiro',  'Contas a pagar e a receber',                                         'financeiro',  5, true),
    ('estoque',     'Estoque',     'Entradas, saidas e inventario',                                      'estoque',     6, true),
    ('agendamento', 'Agendamento', 'Agenda de visitas e entregas',                                       'agendamento', 7, true)
on conflict (slug) do update
    set name        = excluded.name,
        description = excluded.description,
        icone       = excluded.icone,
        ordem       = excluded.ordem;

-- ---------------------------------------------------------------------------
-- Tipos de veiculo: os 17 do top-18 da base do desktop (com '3/4' ja
-- consolidando as tres grafias) mais 4 que faltavam para o dia a dia
-- (VAN, MOTO, CARRO, CAMINHONETE, VUC, BITREM).
-- PROJETO-WEB 3.7 mede o problema: '3/4', '3/4.' e a fracao unicode sao o mesmo
-- tipo escrito de tres formas. A revisao final da lista e humana (decisao 6).
-- ---------------------------------------------------------------------------
insert into public.portaria_tipo_veiculo (nome) values
    ('FIORINO'), ('HR'), ('DAILY'), ('TRUCK'), ('DUCATO'), ('DOBLO'),
    ('TOCO'), ('3/4'), ('CARRETA'), ('MASTER'), ('IVECO'), ('SPRINTER'),
    ('KOMBI'), ('SAVEIRO'), ('TRANSIT'), ('VUC'), ('BITREM'), ('MOTO'),
    ('CARRO'), ('VAN'), ('CAMINHONETE')
on conflict (nome) do nothing;

-- de-para. A normalizacao de texto ja resolve espaco sobrando e caixa;
-- estes sao os casos que ela nao pega sozinha.
insert into public.portaria_tipo_veiculo_alias (alias, tipo_id)
select v.alias, t.id
  from (values
        ('3/4.',      '3/4'),
        ('3/4,',      '3/4'),
        (chr(190),    '3/4'),      -- fracao unicode gravada pelo desktop
        ('TRES QUARTOS', '3/4'),
        ('DOBLO CARGO', 'DOBLO'),
        ('FIORINO FURGAO', 'FIORINO'),
        ('MOTOCICLETA', 'MOTO'),
        ('AUTOMOVEL',  'CARRO'),
        ('PASSEIO',    'CARRO')
       ) as v(alias, tipo)
  join public.portaria_tipo_veiculo t on t.nome = v.tipo
on conflict (alias) do nothing;


-- ==================== ARQUIVO 6/20: 20260902000600_api_chaves.sql ====================

-- ============================================================================
-- 0006 - CHAVES DE API
--
-- Permite que um sistema externo (ERP, Power BI, planilha) leia os dados de um
-- modulo por HTTP, sem usuario e sem senha de gente.
--
-- Premissas de seguranca, todas deliberadas:
--   * o token NAO e guardado - so o SHA-256 dele. Perdeu, gera outro.
--   * a chave nasce presa a UM modulo e a UM escopo. Nao existe chave "de tudo".
--   * so administrador da plataforma cria, ve e revoga (decisao do usuario).
--   * a coluna `hash` nao e concedida a `authenticated`: nem o admin a le pela
--     aplicacao. So a rota da API, que roda com service role, a compara.
--   * toda requisicao passa por um limite por minuto, contado no proprio banco.
-- ============================================================================

create table if not exists public.api_chave (
    id                 uuid primary key default gen_random_uuid(),
    nome               text not null,
    department_id      uuid not null references public.departments(id) on delete cascade,

    -- primeiros caracteres do token, so para o administrador reconhecer a chave
    prefixo            text not null,
    hash               text not null unique,      -- sha256 hex do token completo
    escopo             text not null default 'leitura'
                       check (escopo in ('leitura', 'escrita')),

    ativo              boolean not null default true,
    expira_em          timestamptz,

    criado_por         uuid references public.profiles(id),
    criado_por_login   text,
    criado_em          timestamptz not null default now(),

    ultimo_uso_em      timestamptz,
    ultimo_uso_ip      text,
    total_requisicoes  bigint not null default 0,

    -- janela fixa de 1 minuto para o limite de requisicoes
    janela_inicio      timestamptz,
    janela_contador    int not null default 0,

    revogada_em        timestamptz,
    revogada_por_login text
);

comment on column public.api_chave.hash is
    'SHA-256 do token. O token em si aparece uma unica vez, na criacao.';

create index if not exists ix_api_chave_departamento
    on public.api_chave (department_id, criado_em desc);

alter table public.api_chave enable row level security;

drop policy if exists api_chave_admin on public.api_chave;
create policy api_chave_admin on public.api_chave
    for all to authenticated
    using (public.is_platform_admin())
    with check (public.is_platform_admin());

-- Concessao por coluna: `hash` fica de fora de proposito.
grant select (
    id, nome, department_id, prefixo, escopo, ativo, expira_em,
    criado_por, criado_por_login, criado_em, ultimo_uso_em, ultimo_uso_ip,
    total_requisicoes, revogada_em, revogada_por_login
) on public.api_chave to authenticated;
grant insert, update on public.api_chave to authenticated;
revoke all on public.api_chave from anon;

-- ---------------------------------------------------------------------------
-- Autenticacao da chave. Chamada pela rota da API com service role.
-- Faz tudo numa ida so: valida, conta a requisicao e devolve o escopo.
-- ---------------------------------------------------------------------------
create or replace function public.api_chave_autenticar(
    p_hash   text,
    p_ip     text default null,
    p_limite int default 120          -- requisicoes por minuto, por chave
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v         public.api_chave%rowtype;
    v_slug    text;
    v_agora   timestamptz := now();
    v_contador int;
begin
    select * into v from public.api_chave where hash = p_hash for update;

    -- mensagem unica para chave inexistente e revogada: nao ajuda quem tenta
    -- adivinhar token a saber que chegou perto
    if not found or not v.ativo or v.revogada_em is not null then
        return jsonb_build_object('ok', false, 'motivo', 'chave_invalida');
    end if;

    if v.expira_em is not null and v.expira_em < v_agora then
        return jsonb_build_object('ok', false, 'motivo', 'chave_expirada');
    end if;

    if v.janela_inicio is null or v.janela_inicio < v_agora - interval '1 minute' then
        v_contador := 1;
        update public.api_chave
           set janela_inicio = v_agora, janela_contador = 1
         where id = v.id;
    else
        v_contador := v.janela_contador + 1;
        update public.api_chave set janela_contador = v_contador where id = v.id;
    end if;

    update public.api_chave
       set ultimo_uso_em     = v_agora,
           ultimo_uso_ip     = coalesce(p_ip, ultimo_uso_ip),
           total_requisicoes = total_requisicoes + 1
     where id = v.id;

    if v_contador > p_limite then
        return jsonb_build_object('ok', false, 'motivo', 'limite_excedido',
                                  'limite', p_limite);
    end if;

    select d.slug into v_slug
      from public.departments d
     where d.id = v.department_id and d.active;

    if v_slug is null then
        return jsonb_build_object('ok', false, 'motivo', 'modulo_inativo');
    end if;

    return jsonb_build_object(
        'ok', true,
        'chave_id', v.id,
        'nome', v.nome,
        'modulo', v_slug,
        'escopo', v.escopo,
        'restantes', greatest(p_limite - v_contador, 0)
    );
end;
$fn$;

revoke execute on function public.api_chave_autenticar(text, text, int) from anon, authenticated;


-- ==================== ARQUIVO 7/20: 20260903000700_agendamento.sql ====================

-- ============================================================================
-- 0007 - AGENDAMENTO DE VISITAS
--
-- O modulo foi removido do desktop (commit f87a624) e a tabela antiga ficou
-- orfa. PROJETO-WEB 3.5: "se o agendamento voltar, volta com requisito proprio
-- e modelagem nova". E o que este arquivo faz - nada e herdado da tabela velha.
--
-- Fluxo: quem espera a visita agenda (Compras espera um fornecedor, RH espera
-- um candidato); a portaria consulta quem vem hoje e, na chegada, registra a
-- entrada ja pre-preenchida.
-- ============================================================================

create table if not exists public.agendamento (
    id bigint generated always as identity primary key,

    -- quem vem
    visitante_nome      text not null,
    visitante_documento text,
    visitante_documento_norm text
        generated always as (public.portaria_norm_documento(visitante_documento)) stored,
    visitante_telefone  text,
    empresa             text,
    placa               text,
    placa_norm          text
        generated always as (public.portaria_norm_placa(placa)) stored,

    -- quando
    previsto_em         timestamptz not null,
    -- fim da janela; nulo = hora exata, sem tolerancia declarada
    previsto_ate        timestamptz,

    -- quem espera
    anfitriao_id        uuid references public.profiles(id),
    anfitriao_login     text,
    anfitriao_nome      text,      -- congelado, como na auditoria
    department_id       uuid references public.departments(id),

    motivo              text,
    observacao          text,

    situacao            text not null default 'AGENDADO'
        check (situacao in ('AGENDADO', 'CHEGOU', 'CANCELADO', 'NAO_COMPARECEU')),

    -- preenchidos quando a portaria registra a entrada
    acesso_id           bigint references public.portaria_acesso(id),
    chegada_em          timestamptz,
    recebido_por_login  text,

    cancelado_em        timestamptz,
    cancelado_por_login text,
    motivo_cancelamento text,

    criado_por          uuid references public.profiles(id),
    criado_por_login    text,
    criado_em           timestamptz not null default now(),
    atualizado_em       timestamptz not null default now(),

    constraint ck_agendamento_janela
        check (previsto_ate is null or previsto_ate >= previsto_em),
    constraint ck_agendamento_chegada
        check ((situacao <> 'CHEGOU') or (chegada_em is not null))
);

comment on table public.agendamento is
    'Visitas esperadas. Quem agenda e o setor que recebe; quem consulta e a portaria.';

create index if not exists ix_agendamento_previsto
    on public.agendamento (previsto_em);
create index if not exists ix_agendamento_pendente
    on public.agendamento (previsto_em) where situacao = 'AGENDADO';
create index if not exists ix_agendamento_criador
    on public.agendamento (criado_por, previsto_em desc);
create index if not exists ix_agendamento_documento
    on public.agendamento (visitante_documento_norm);
create index if not exists ix_agendamento_placa
    on public.agendamento (placa_norm);

-- Gatilho proprio: `touch_updated_at()` e da tabela profiles, cuja coluna se
-- chama `updated_at`. Aqui a coluna e `atualizado_em`.
create or replace function public.touch_atualizado_em()
returns trigger language plpgsql as $tg$
begin
    new.atualizado_em = now();
    return new;
end;
$tg$;

drop trigger if exists trg_agendamento_atualizado on public.agendamento;
create trigger trg_agendamento_atualizado
    before update on public.agendamento
    for each row execute function public.touch_atualizado_em();

-- ---------------------------------------------------------------------------
-- RLS
--
-- Agendar e ato de quem espera a visita, seja de qual setor for - por isso o
-- INSERT e de qualquer usuario ativo, e nao de um departamento so.
-- Ler tudo e privilegio de quem opera o portao (portaria) e de quem cuida da
-- agenda (agendamento); os demais enxergam apenas o que agendaram.
-- ---------------------------------------------------------------------------
alter table public.agendamento enable row level security;

drop policy if exists agendamento_select on public.agendamento;
create policy agendamento_select on public.agendamento
    for select to authenticated
    using (
        criado_por = auth.uid()
        or anfitriao_id = auth.uid()
        or public.has_department('portaria')
        or public.has_department('agendamento')
    );

drop policy if exists agendamento_insert on public.agendamento;
create policy agendamento_insert on public.agendamento
    for insert to authenticated
    with check (criado_por = auth.uid());

-- Quem agendou corrige o proprio agendamento. A portaria NAO altera dados da
-- visita pela policy: a chegada passa pela funcao abaixo, que so mexe na
-- situacao. Assim ninguem reescreve o que o outro setor combinou.
drop policy if exists agendamento_update on public.agendamento;
create policy agendamento_update on public.agendamento
    for update to authenticated
    using (criado_por = auth.uid() or public.is_department_admin('agendamento'))
    with check (criado_por = auth.uid() or public.is_department_admin('agendamento'));

grant select, insert, update on public.agendamento to authenticated;
revoke all on public.agendamento from anon;

-- ---------------------------------------------------------------------------
-- Agenda que a portaria ve.
-- Traz a janela de p_dias a frente MAIS os atrasados ainda em aberto - quem
-- foi agendado para ontem e nao chegou continua na tela, senao o porteiro
-- recebe a visita sem saber que ela era esperada.
-- ---------------------------------------------------------------------------
create or replace function public.agendamento_agenda(
    p_dias int  default 1,
    p_fuso text default 'America/Sao_Paulo'
) returns table (
    id                  bigint,
    visitante_nome      text,
    visitante_documento text,
    visitante_telefone  text,
    empresa             text,
    placa               text,
    previsto_em         timestamptz,
    previsto_ate        timestamptz,
    anfitriao_nome      text,
    anfitriao_login     text,
    setor               text,
    motivo              text,
    observacao          text,
    situacao            text,
    atrasado            boolean,
    acesso_id           bigint,
    chegada_em          timestamptz
) language sql stable as $fn$
    with hoje as (select (now() at time zone p_fuso)::date as d)
    select
        a.id, a.visitante_nome, a.visitante_documento, a.visitante_telefone,
        a.empresa, a.placa, a.previsto_em, a.previsto_ate,
        a.anfitriao_nome, a.anfitriao_login,
        d.name, a.motivo, a.observacao, a.situacao,
        (a.situacao = 'AGENDADO'
         and (a.previsto_em at time zone p_fuso)::date < hoje.d) as atrasado,
        a.acesso_id, a.chegada_em
    from public.agendamento a
    cross join hoje
    left join public.departments d on d.id = a.department_id
    where
        -- a janela pedida
        ((a.previsto_em at time zone p_fuso)::date
             between hoje.d and hoje.d + greatest(p_dias, 1) - 1)
        -- e o passado que ficou em aberto
        or (a.situacao = 'AGENDADO'
            and (a.previsto_em at time zone p_fuso)::date < hoje.d)
    order by a.previsto_em;
$fn$;

-- ---------------------------------------------------------------------------
-- Chegada. So a portaria executa, e so mexe na situacao - nunca nos dados da
-- visita, que sao do setor que agendou.
-- SECURITY DEFINER porque a policy de UPDATE nao alcanca a portaria.
-- ---------------------------------------------------------------------------
create or replace function public.agendamento_marcar_chegada(
    p_id        bigint,
    p_acesso_id bigint default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v      public.agendamento%rowtype;
    v_login text;
begin
    if not public.has_department('portaria') then
        raise exception 'Somente a portaria registra a chegada'
            using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento % nao encontrado', p_id using errcode = 'no_data_found';
    end if;
    if v.situacao = 'CANCELADO' then
        raise exception 'Este agendamento foi cancelado' using errcode = 'check_violation';
    end if;
    if v.situacao = 'CHEGOU' then
        return jsonb_build_object('ok', false, 'motivo', 'ja_registrado',
                                  'chegada_em', v.chegada_em);
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao           = 'CHEGOU',
           chegada_em         = now(),
           acesso_id          = coalesce(p_acesso_id, acesso_id),
           recebido_por_login = v_login
     where id = p_id;

    perform public.portaria_log(
        'ACESSO', 'VISITA AGENDADA RECEBIDA', v.visitante_nome,
        coalesce(v.empresa, '') ||
        case when v.anfitriao_nome is not null then ' | anfitriao: ' || v.anfitriao_nome else '' end,
        jsonb_build_object('agendamento_id', p_id, 'acesso_id', p_acesso_id));

    return jsonb_build_object('ok', true);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Cancelamento: de quem agendou (a policy de UPDATE ja garante), com motivo.
-- ---------------------------------------------------------------------------
create or replace function public.agendamento_cancelar(
    p_id     bigint,
    p_motivo text default null
) returns void language plpgsql as $fn$
declare
    v_login text;
begin
    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao            = 'CANCELADO',
           cancelado_em        = now(),
           cancelado_por_login = v_login,
           motivo_cancelamento = nullif(btrim(coalesce(p_motivo, '')), '')
     where id = p_id and situacao = 'AGENDADO';

    if not found then
        raise exception 'Agendamento nao encontrado ou ja encerrado'
            using errcode = 'no_data_found';
    end if;
end;
$fn$;

-- push para a portaria: a agenda muda enquanto o turno corre
do $do$
begin
    begin
        alter publication supabase_realtime add table public.agendamento;
    exception when duplicate_object then null;
    end;
exception when undefined_object then
    raise notice 'publication supabase_realtime inexistente - ignorado';
end;
$do$;


-- ==================== ARQUIVO 8/20: 20260903000800_mercadoria_fotos.sql ====================

-- ============================================================================
-- 0008 - FOTO DA MERCADORIA
--
-- PROJETO-WEB 5.2 lista foto como ganho que so a web viabiliza; o prompt de
-- migracao autoriza o Storage "somente se realmente necessario". Aqui e: foto
-- de encomenda e prova do que chegou e do estado em que chegou.
--
-- Colecao, nao coluna: uma encomenda rende a foto do volume, a da etiqueta e,
-- as vezes, a da avaria. Mesmo principio de portaria_acesso_acompanhante.
-- ============================================================================

create table if not exists public.portaria_mercadoria_foto (
    id            bigint generated always as identity primary key,
    mercadoria_id bigint not null
                  references public.portaria_mercadoria(id) on delete cascade,
    -- caminho dentro do bucket: mercadorias/<mercadoria_id>/<uuid>.jpg
    caminho       text not null unique,
    bytes         int,
    largura       int,
    altura        int,
    usuario_id    uuid references public.profiles(id),
    usuario_login text,
    criado_em     timestamptz not null default now()
);

create index if not exists ix_portaria_foto_mercadoria
    on public.portaria_mercadoria_foto (mercadoria_id, criado_em);

alter table public.portaria_mercadoria_foto enable row level security;

drop policy if exists portaria_foto_select on public.portaria_mercadoria_foto;
create policy portaria_foto_select on public.portaria_mercadoria_foto
    for select to authenticated
    using (public.has_department('portaria'));

drop policy if exists portaria_foto_insert on public.portaria_mercadoria_foto;
create policy portaria_foto_insert on public.portaria_mercadoria_foto
    for insert to authenticated
    with check (public.has_department('portaria'));

-- Foto e prova: apagar e privilegio de nivel 1, e fica na auditoria.
-- Nao existe policy de UPDATE - foto nao se edita, se substitui.
drop policy if exists portaria_foto_delete on public.portaria_mercadoria_foto;
create policy portaria_foto_delete on public.portaria_mercadoria_foto
    for delete to authenticated
    using (public.is_department_admin('portaria'));

grant select, insert, delete on public.portaria_mercadoria_foto to authenticated;
revoke all on public.portaria_mercadoria_foto from anon;

-- ---------------------------------------------------------------------------
-- Bucket PRIVADO. Nada de bucket publico: a etiqueta do volume costuma trazer
-- nome e endereco de funcionario, que e dado pessoal (LGPD, PROJETO-WEB 10).
-- O acesso e sempre por URL assinada de curta duracao.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'portaria-fotos', 'portaria-fotos', false,
    10485760,                                   -- 10 MB: o original de iPhone cabe
    -- heic/heif entram porque nem todo navegador decodifica esse formato para
    -- comprimir; nesse caso o original sobe como veio, e melhor aceitar
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do update
    set public             = false,
        file_size_limit    = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "portaria fotos leitura" on storage.objects;
create policy "portaria fotos leitura" on storage.objects
    for select to authenticated
    using (bucket_id = 'portaria-fotos' and public.has_department('portaria'));

drop policy if exists "portaria fotos envio" on storage.objects;
create policy "portaria fotos envio" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'portaria-fotos' and public.has_department('portaria'));

drop policy if exists "portaria fotos exclusao" on storage.objects;
create policy "portaria fotos exclusao" on storage.objects
    for delete to authenticated
    using (bucket_id = 'portaria-fotos' and public.is_department_admin('portaria'));

-- Realtime: o computador do balcao acende "1 foto recebida" assim que o
-- celular termina o envio, sem ninguem recarregar nada.
do $do$
begin
    begin
        alter publication supabase_realtime add table public.portaria_mercadoria_foto;
    exception when duplicate_object then null;
    end;
exception when undefined_object then
    raise notice 'publication supabase_realtime inexistente - ignorado';
end;
$do$;


-- ==================== ARQUIVO 9/20: 20260903000900_foto_remocao.sql ====================

-- ============================================================================
-- 0009 - REMOVER FOTO: de nivel 1 para qualquer porteiro, sempre auditado
--
-- Na 0008 eu restringi a exclusao ao nivel 1, com o argumento de que foto e
-- prova. Revendo: o sistema ja tem um precedente melhor para esse tipo de erro.
-- "Desfazer entrega" e operacao de qualquer porteiro e mora na auditoria com o
-- detalhe do que foi apagado (PROJETO-WEB 4.6). Foto errada e o mesmo caso: o
-- porteiro fotografa o volume errado, percebe na hora, e ter de chamar o nivel
-- 1 para corrigir um engano de dez segundos e atrito sem retorno.
--
-- O que preserva a responsabilidade nao e o cadeado, e a trilha: a exclusao
-- grava FOTO REMOVIDA com usuario, mercadoria e caminho do arquivo.
-- ============================================================================

drop policy if exists portaria_foto_delete on public.portaria_mercadoria_foto;
create policy portaria_foto_delete on public.portaria_mercadoria_foto
    for delete to authenticated
    using (public.has_department('portaria'));

drop policy if exists "portaria fotos exclusao" on storage.objects;
create policy "portaria fotos exclusao" on storage.objects
    for delete to authenticated
    using (bucket_id = 'portaria-fotos' and public.has_department('portaria'));


-- ==================== ARQUIVO 10/20: 20260903001000_corrige_gatilho_agendamento.sql ====================

-- ============================================================================
-- 0010 - CORRIGE O GATILHO DE atualizado_em DA AGENDA
--
-- A 0007 reaproveitou `touch_updated_at()`, escrita para `profiles`, onde a
-- coluna se chama `updated_at`. A tabela `agendamento` usa `atualizado_em`, e
-- o gatilho quebrava com:
--
--     record "new" has no field "updated_at"
--
-- Consequencia: TODO update na agenda falhava - a baixa de chegada e o
-- cancelamento inclusive. O erro so aparecia no retorno da funcao, que o front
-- engolia, entao a visita ficava "AGENDADO" para sempre sem ninguem entender.
--
-- Licao registrada: funcao de gatilho generica so serve para tabelas que
-- concordam no nome da coluna. Como o resto do schema e em portugues, a versao
-- em portugues passa a ser a padrao para as tabelas novas.
-- ============================================================================

create or replace function public.touch_atualizado_em()
returns trigger language plpgsql as $fn$
begin
    new.atualizado_em = now();
    return new;
end;
$fn$;

drop trigger if exists trg_agendamento_atualizado on public.agendamento;
create trigger trg_agendamento_atualizado
    before update on public.agendamento
    for each row execute function public.touch_atualizado_em();


-- ==================== ARQUIVO 11/20: 20260904001100_agendamento_entrada_direta.sql ====================

-- ============================================================================
-- 0011 - ENTRADA DIRETA A PARTIR DA AGENDA
--
-- Antes: a agenda levava para a tela de movimento, o porteiro conferia e
-- salvava la. Duas telas para um ato so - e, na pratica, gente clicava em
-- "registrar entrada" achando que tinha terminado.
--
-- Agora a chegada resolve tudo em uma chamada: cria o acesso com os dados que
-- o setor combinou e da baixa na agenda. NUMA TRANSACAO SO - se a baixa
-- falhasse depois do acesso gravado, a visita ficaria eternamente "aguardando"
-- com a pessoa ja dentro da planta.
--
-- SECURITY DEFINER porque precisa mexer no agendamento, cuja policy de UPDATE
-- e do setor que agendou. O primeiro comando confere que quem chama e da
-- portaria - o resto do corpo so roda depois disso.
-- ============================================================================

create or replace function public.agendamento_registrar_entrada(
    p_id           bigint,
    p_placa        text default null,
    p_tipo_veiculo text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v        public.agendamento%rowtype;
    v_acesso bigint;
    v_login  text;
begin
    if not public.has_department('portaria') then
        raise exception 'Somente a portaria registra a entrada'
            using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento % nao encontrado', p_id using errcode = 'no_data_found';
    end if;
    if v.situacao = 'CANCELADO' then
        raise exception 'Esta visita foi cancelada' using errcode = 'check_violation';
    end if;
    if v.situacao = 'CHEGOU' then
        return jsonb_build_object('ok', false, 'motivo', 'ja_registrado',
                                  'chegada_em', v.chegada_em, 'acesso_id', v.acesso_id);
    end if;

    -- O acesso exige documento. Se o agendamento veio sem, quem completa e o
    -- porteiro no formulario - aqui nao ha o que inventar.
    if public.portaria_norm_documento(v.visitante_documento) = '' then
        return jsonb_build_object('ok', false, 'motivo', 'sem_documento');
    end if;

    v_acesso := public.portaria_registrar_entrada(jsonb_build_object(
        'nome',          v.visitante_nome,
        'documento',     v.visitante_documento,
        'celular',       coalesce(v.visitante_telefone, ''),
        'placa',         coalesce(p_placa, ''),
        'tipo_veiculo',  coalesce(p_tipo_veiculo, ''),
        'empresa',       coalesce(v.empresa, ''),
        'prestador',     null,
        'agregado',      null,
        'acompanhantes', '[]'::jsonb
    ));

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao           = 'CHEGOU',
           chegada_em         = now(),
           acesso_id          = v_acesso,
           recebido_por_login = v_login
     where id = p_id;

    perform public.portaria_log(
        'ACESSO', 'VISITA AGENDADA RECEBIDA', v.visitante_nome,
        coalesce(v.empresa, '')
            || case when v.anfitriao_nome is not null
                    then ' | anfitriao: ' || v.anfitriao_nome else '' end,
        jsonb_build_object('agendamento_id', p_id, 'acesso_id', v_acesso));

    return jsonb_build_object('ok', true, 'acesso_id', v_acesso);
end;
$fn$;


-- ==================== ARQUIVO 12/20: 20260904001200_saida_com_horario.sql ====================

-- ============================================================================
-- 0012 - SAIDA COM HORARIO INFORMADO
--
-- A portaria opera 24 h e a energia cai. Quando o computador volta, o veiculo
-- ja saiu ha uma hora - e gravar `now()` inventa um horario que nao aconteceu.
-- Pior: com o horario errado, o calculo de permanencia e qualquer relatorio de
-- periodo passam a mentir.
--
-- Agora a saida aceita um horario informado. Tres travas, porque isto e
-- correcao manual de registro:
--
--   1. nao pode ser depois de agora - ninguem sai no futuro;
--   2. nao pode ser antes da entrada - ja era o CHECK do schema, aqui vira
--      mensagem em vez de erro de banco;
--   3. exige motivo, que vai inteiro para a auditoria como SAIDA AJUSTADA.
--
-- A acao auditada muda conforme o caso: SAIDA REGISTRADA (normal),
-- SAIDA SOBRESCRITA (ja tinha saida) ou SAIDA AJUSTADA (horario informado).
-- Quem ler a trilha depois consegue separar o que foi rotina do que foi
-- conserto.
-- ============================================================================

-- A assinatura muda; sem o drop, o Postgres criaria uma sobrecarga e o
-- PostgREST teria duas candidatas para a mesma chamada.
drop function if exists public.portaria_registrar_saida(bigint, boolean);

create or replace function public.portaria_registrar_saida(
    p_acesso_id bigint,
    p_forcar    boolean     default false,
    -- nulo = agora (fluxo normal do botao SAIDA)
    p_saida_em  timestamptz default null,
    p_motivo    text        default null
) returns jsonb
language plpgsql
as $fn$
declare
    v        public.portaria_acesso%rowtype;
    v_login  text;
    v_agora  timestamptz := now();
    v_saida  timestamptz := coalesce(p_saida_em, now());
    v_ajuste boolean     := p_saida_em is not null;
    v_motivo text        := nullif(btrim(coalesce(p_motivo, '')), '');
begin
    select * into v from public.portaria_acesso where id = p_acesso_id for update;
    if not found then
        raise exception 'Registro de acesso % nao encontrado', p_acesso_id
            using errcode = 'no_data_found';
    end if;

    if v.saida_em is not null and not coalesce(p_forcar, false) then
        return jsonb_build_object('ok', false, 'conflito', true,
                                  'saida_anterior', v.saida_em);
    end if;

    if v_ajuste and v_motivo is null then
        raise exception 'Informe o motivo do ajuste de horario'
            using errcode = 'check_violation';
    end if;

    -- um minuto de folga para relogio do cliente adiantado
    if v_saida > v_agora + interval '1 minute' then
        raise exception 'A saida nao pode ser no futuro'
            using errcode = 'check_violation';
    end if;

    if v.entrada_em is not null and v_saida < v.entrada_em then
        raise exception 'A saida (%) nao pode ser anterior a entrada (%)',
            to_char(v_saida, 'DD/MM/YYYY HH24:MI'),
            to_char(v.entrada_em, 'DD/MM/YYYY HH24:MI')
            using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_acesso
       set saida_em            = v_saida,
           usuario_saida_id    = auth.uid(),
           usuario_saida_login = v_login
     where id = p_acesso_id;

    perform public.portaria_log(
        'VEICULO',
        case
            when v_ajuste            then 'SAIDA AJUSTADA'
            when v.saida_em is null  then 'SAIDA REGISTRADA'
            else                          'SAIDA SOBRESCRITA'
        end,
        coalesce(nullif(v.placa_snapshot, ''), '(sem placa)'),
        v.nome_snapshot
            || case when v_ajuste
                    then ' | horario informado: ' || to_char(v_saida, 'DD/MM/YYYY HH24:MI')
                         || ' (registrado as ' || to_char(v_agora, 'HH24:MI') || ')'
                         || ' | motivo: ' || v_motivo
                    else '' end
            || case when v.saida_em is not null
                    then ' | saida anterior: ' || to_char(v.saida_em, 'DD/MM/YYYY HH24:MI:SS')
                    else '' end,
        jsonb_build_object(
            'acesso_id',      p_acesso_id,
            'saida_anterior', v.saida_em,
            'saida_gravada',  v_saida,
            'ajustada',       v_ajuste,
            'motivo',         v_motivo)
    );

    return jsonb_build_object('ok', true, 'conflito', false,
                              'saida_anterior', v.saida_em, 'saida_em', v_saida);
end;
$fn$;


-- ==================== ARQUIVO 13/20: 20260914001300_motorista_foto.sql ====================

-- ============================================================================
-- 0013 - FOTO DO MOTORISTA
--
-- A portaria confere o rosto de quem entra: foto pela webcam do balcao ou
-- anexada de um arquivo, no proprio formulario de entrada.
--
-- A foto e do CADASTRO da pessoa, nao do acesso. O mesmo motorista volta toda
-- semana; fotografar a cada entrada gastaria ~18 MB/dia de Storage para guardar
-- o mesmo rosto.
--
-- Mas o acesso e documento historico (PROJETO-WEB 6.3). Se a foto nova
-- substituisse a antiga, a entrada do ano passado passaria a mostrar o rosto de
-- hoje. Entao:
--
--   * foto nao se edita nem se apaga - foto nova e linha nova;
--   * a vigente e a mais recente da pessoa;
--   * cada acesso grava `pessoa_foto_id`: a foto que valia quando entrou.
--
-- Opcional: webcam quebrada ou permissao negada nao param o portao.
-- ============================================================================

create table if not exists public.portaria_pessoa_foto (
    id            bigint generated always as identity primary key,
    pessoa_id     bigint not null references public.portaria_pessoa(id),
    -- caminho dentro do bucket: pessoas/<pessoa_id>/<uuid>.webp
    caminho       text not null unique,
    origem        text not null check (origem in ('WEBCAM', 'ARQUIVO')),
    bytes         int,
    largura       int,
    altura        int,
    usuario_id    uuid references public.profiles(id),
    usuario_login text,
    criado_em     timestamptz not null default now()
);

-- "a vigente" e sempre esta consulta: a mais recente da pessoa
create index if not exists ix_portaria_pessoa_foto_vigente
    on public.portaria_pessoa_foto (pessoa_id, criado_em desc, id desc);

alter table public.portaria_pessoa_foto enable row level security;

drop policy if exists portaria_pessoa_foto_select on public.portaria_pessoa_foto;
create policy portaria_pessoa_foto_select on public.portaria_pessoa_foto
    for select to authenticated
    using (public.has_department('portaria'));

drop policy if exists portaria_pessoa_foto_insert on public.portaria_pessoa_foto;
create policy portaria_pessoa_foto_insert on public.portaria_pessoa_foto
    for insert to authenticated
    with check (public.has_department('portaria'));

-- Sem UPDATE e sem DELETE, de proposito. A foto de mercadoria se apaga (0009)
-- porque nada aponta para ela; esta e referenciada pelos acessos, e apagar
-- quebraria o historico. Foto errada se corrige tirando outra.
--
-- O revoke vem ANTES do grant. O Supabase concede tudo a anon e authenticated
-- em tabela nova do schema public (default privileges), e grant so soma: sem o
-- revoke, a unica barreira seria a falta de policy - e TRUNCATE nem passa por
-- RLS.
revoke all on public.portaria_pessoa_foto from anon, authenticated;
grant select, insert on public.portaria_pessoa_foto to authenticated;

-- O arquivo vai para o mesmo bucket privado das mercadorias. As policies de
-- storage.objects da 0008 valem para o bucket inteiro e ja cobrem pessoas/.

-- ---------------------------------------------------------------------------
-- A foto que valia na entrada
-- ---------------------------------------------------------------------------
alter table public.portaria_acesso
    add column if not exists pessoa_foto_id bigint
        references public.portaria_pessoa_foto(id);

comment on column public.portaria_acesso.pessoa_foto_id is
    'Foto do cadastro vigente quando a pessoa entrou. Snapshot, como nome_snapshot.';

-- Gatilho, e nao uma copia inteira de portaria_registrar_entrada nesta
-- migration: vale para qualquer insert em portaria_acesso sem reescrever a
-- funcao de entrada.
create or replace function public.portaria_acesso_vincular_foto()
returns trigger language plpgsql as $fn$
begin
    if new.pessoa_foto_id is null then
        select f.id into new.pessoa_foto_id
          from public.portaria_pessoa_foto f
         where f.pessoa_id = new.pessoa_id
         order by f.criado_em desc, f.id desc
         limit 1;
    end if;
    return new;
end;
$fn$;

drop trigger if exists trg_portaria_acesso_vincular_foto on public.portaria_acesso;
create trigger trg_portaria_acesso_vincular_foto
    before insert on public.portaria_acesso
    for each row execute function public.portaria_acesso_vincular_foto();

-- ---------------------------------------------------------------------------
-- Registrar foto nova. O arquivo ja subiu do navegador direto para o Storage;
-- aqui entram a linha, o vinculo com a entrada e a auditoria - numa transacao.
--
-- SECURITY INVOKER (o padrao): o RLS da portaria vale para o insert e para o
-- update do acesso. Update barrado pelo RLS nao levanta erro, so nao encontra
-- linha - por isso o `if not found`, que desfaz a foto junto.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_pessoa_foto_registrar(
    p_pessoa_id bigint,
    p_caminho   text,
    p_origem    text,
    p_bytes     int    default null,
    p_largura   int    default null,
    p_altura    int    default null,
    p_acesso_id bigint default null
) returns bigint language plpgsql as $fn$
declare
    v_pessoa public.portaria_pessoa%rowtype;
    v_login  text;
    v_foto   bigint;
begin
    select * into v_pessoa from public.portaria_pessoa where id = p_pessoa_id;
    if not found then
        raise exception 'Pessoa % nao encontrada', p_pessoa_id using errcode = 'no_data_found';
    end if;

    -- o caminho e montado pelo cliente: confirma que aponta para esta pessoa
    if coalesce(p_caminho, '') not like 'pessoas/' || p_pessoa_id || '/%' then
        raise exception 'Caminho de arquivo invalido' using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    insert into public.portaria_pessoa_foto
        (pessoa_id, caminho, origem, bytes, largura, altura, usuario_id, usuario_login)
    values
        -- largura/altura 0 = a compressao nao rolou no navegador: desconhecido
        (p_pessoa_id, p_caminho, p_origem, p_bytes,
         nullif(p_largura, 0), nullif(p_altura, 0), auth.uid(), v_login)
    returning id into v_foto;

    if p_acesso_id is not null then
        update public.portaria_acesso
           set pessoa_foto_id = v_foto
         where id = p_acesso_id
           and pessoa_id = p_pessoa_id;
        if not found then
            raise exception 'Entrada % nao e desta pessoa ou nao pode ser alterada', p_acesso_id
                using errcode = 'check_violation';
        end if;
    end if;

    perform public.portaria_log(
        'VEICULO', 'FOTO DO MOTORISTA',
        v_pessoa.documento,
        v_pessoa.nome,
        jsonb_build_object('pessoa_id', p_pessoa_id, 'foto_id', v_foto,
                           'acesso_id', p_acesso_id, 'origem', p_origem,
                           'caminho', p_caminho)
    );

    return v_foto;
end;
$fn$;


-- ==================== ARQUIVO 14/20: 20260915001400_sugestoes.sql ====================

-- ============================================================================
-- 0014 - SUGESTOES DO PESSOAL
--
-- Um botao flutuante em toda tela logada abre um formulario curto: quem usa o
-- sistema no dia a dia diz o que melhoraria. O administrador da plataforma le,
-- muda a situacao e responde; quem sugeriu ve a resposta no mesmo botao.
--
-- Tabela de plataforma, sem prefixo de modulo: a sugestao pode ser sobre
-- qualquer tela. `modulo` guarda de onde ela veio (primeiro trecho da URL).
-- ============================================================================

create table if not exists public.sugestao (
    id                   bigint generated always as identity primary key,
    autor_id             uuid not null references public.profiles(id),
    -- snapshot: a sugestao continua dizendo quem escreveu se o login mudar
    autor_login          text,
    autor_nome           text,
    -- primeiro trecho da URL onde foi aberta: portaria, compras, portal, admin
    modulo               text not null check (modulo ~ '^[a-z0-9-]{1,40}$'),
    pagina               text check (char_length(pagina) <= 300),
    texto                text not null check (char_length(texto) between 10 and 2000),
    situacao             text not null default 'NOVA'
                         check (situacao in ('NOVA', 'EM_ANALISE', 'FEITA', 'RECUSADA')),
    resposta             text check (char_length(resposta) <= 2000),
    respondida_em        timestamptz,
    respondida_por_login text,
    criado_em            timestamptz not null default now(),
    atualizado_em        timestamptz not null default now()
);

create index if not exists ix_sugestao_autor
    on public.sugestao (autor_id, criado_em desc);

create index if not exists ix_sugestao_situacao
    on public.sugestao (situacao, criado_em desc);

-- ---------------------------------------------------------------------------
-- Quem escreveu e o que o autor controla sao decididos AQUI, e nao pelo
-- cliente. Sem isto, um POST direto na API gravaria sugestao em nome de outra
-- pessoa, ou ja nascida FEITA e respondida.
-- ---------------------------------------------------------------------------
create or replace function public.sugestao_antes_gravar()
returns trigger language plpgsql as $fn$
declare
    v_login text;
    v_nome  text;
begin
    select p.login, coalesce(p.full_name, p.login)
      into v_login, v_nome
      from public.profiles p
     where p.id = auth.uid();

    if tg_op = 'INSERT' then
        new.autor_id             := auth.uid();
        new.autor_login          := v_login;
        new.autor_nome           := v_nome;
        new.texto                := btrim(new.texto);
        new.situacao             := 'NOVA';
        new.resposta             := null;
        new.respondida_em        := null;
        new.respondida_por_login := null;
        new.criado_em            := now();
    elsif new.situacao is distinct from old.situacao
       or new.resposta is distinct from old.resposta then
        new.resposta             := nullif(btrim(new.resposta), '');
        new.respondida_em        := now();
        new.respondida_por_login := v_login;
    end if;

    new.atualizado_em := now();
    return new;
end;
$fn$;

drop trigger if exists trg_sugestao_antes_gravar on public.sugestao;
create trigger trg_sugestao_antes_gravar
    before insert or update on public.sugestao
    for each row execute function public.sugestao_antes_gravar();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.sugestao enable row level security;

-- Quem escreveu ve as suas; o administrador da plataforma ve todas.
drop policy if exists sugestao_select on public.sugestao;
create policy sugestao_select on public.sugestao
    for select to authenticated
    using (autor_id = auth.uid() or public.is_platform_admin());

-- Qualquer pessoa ativa sugere - nao depende de departamento.
drop policy if exists sugestao_insert on public.sugestao;
create policy sugestao_insert on public.sugestao
    for insert to authenticated
    with check (
        exists (select 1 from public.profiles p where p.id = auth.uid() and p.active)
    );

-- So o administrador da plataforma trata. O que ele pode mudar e limitado por
-- coluna, nos grants abaixo.
drop policy if exists sugestao_update on public.sugestao;
create policy sugestao_update on public.sugestao
    for update to authenticated
    using (public.is_platform_admin())
    with check (public.is_platform_admin());

-- Sem DELETE: sugestao recusada continua na lista, com a resposta.
--
-- revoke antes dos grants, pelo mesmo motivo da 0013: o Supabase concede tudo
-- a anon e authenticated em tabela nova, e grant so soma. Os grants por coluna
-- fazem o banco recusar mudar texto, autor ou modulo - ate para o admin.
revoke all on public.sugestao from anon, authenticated;
grant select on public.sugestao to authenticated;
grant insert (modulo, pagina, texto) on public.sugestao to authenticated;
grant update (situacao, resposta) on public.sugestao to authenticated;


-- ==================== ARQUIVO 15/20: 20260915001500_sugestao_exclusao.sql ====================

-- ============================================================================
-- 0015 - EXCLUIR SUGESTAO
--
-- A 0014 nao tinha DELETE: sugestao recusada ficava na lista, com a resposta.
-- A operacao pediu exclusao, com duas regras diferentes:
--
--   * o administrador da plataforma exclui qualquer uma - spam, teste,
--     duplicada;
--   * quem escreveu exclui a propria so enquanto ela esta NOVA e ninguem da
--     administracao mexeu nela. `respondida_em` e o que marca "mexeu": uma
--     sugestao que foi para EM_ANALISE e voltou para NOVA ja tem data, e fica.
--     Resposta dada nao some sem rastro pela mao de quem a recebeu.
-- ============================================================================

drop policy if exists sugestao_delete on public.sugestao;
create policy sugestao_delete on public.sugestao
    for delete to authenticated
    using (
        public.is_platform_admin()
        or (autor_id = auth.uid() and situacao = 'NOVA' and respondida_em is null)
    );

grant delete on public.sugestao to authenticated;


-- ==================== ARQUIVO 16/20: 20260916001600_resumo_dentro_hoje.sql ====================

-- ============================================================================
-- 0016 - "DENTRO AGORA" PASSA A CONTAR SO O DIA DE HOJE
--
-- O contador do topo da portaria somava toda entrada sem saida, de qualquer
-- data. Com a migracao do desktop entraram 1.416 acessos antigos que nunca
-- tiveram saida registrada, e o numero deixou de dizer quanta gente esta na
-- planta agora - que e para isso que o porteiro olha.
--
-- Agora conta quem entrou HOJE (no fuso da portaria) e ainda nao saiu. O que
-- ficou aberto de outro dia nao some do sistema: continua na grade, em ambar,
-- como pendencia de dia anterior (DIAS_PENDENCIA_NA_GRADE), e nos relatorios.
--
-- `entradas_hoje` e `mercadorias_pendentes` nao mudam.
-- ============================================================================

create or replace function public.portaria_resumo(p_fuso text default 'America/Sao_Paulo')
returns jsonb language sql stable as $fn$
    select jsonb_build_object(
        'entradas_hoje', (
            select count(*) from public.portaria_acesso a
             where (a.entrada_em at time zone p_fuso)::date = (now() at time zone p_fuso)::date),
        'dentro_agora', (
            select count(*) from public.portaria_acesso a
             where a.saida_em is null
               and a.entrada_em is not null
               and (a.entrada_em at time zone p_fuso)::date = (now() at time zone p_fuso)::date),
        'mercadorias_pendentes', (
            select count(*) from public.portaria_mercadoria m where m.entregue_em is null)
    );
$fn$;


-- ==================== ARQUIVO 17/20: 20260916001700_excluir_acesso.sql ====================

-- ============================================================================
-- 0017 - EXCLUIR REGISTRO DE MOVIMENTO (SO ADMINISTRADOR)
--
-- A 0004 nao tinha DELETE em portaria_acesso: registro de portaria e documento
-- historico e se corrige por novo evento. A operacao pediu exclusao para o que
-- nao e evento nenhum - entrada duplicada, cadastro de teste, pessoa errada -
-- e so na mao do administrador.
--
-- Continua sem policy de DELETE na tabela. A exclusao passa por esta funcao,
-- que e a unica porta, e por isso nao da para apagar sem deixar trilha:
--
--   * exige administrador do departamento portaria (nivel 1) ou da plataforma;
--   * exige motivo;
--   * grava ACESSO EXCLUIDO na auditoria com o registro inteiro em `dados`,
--     ajudantes inclusive - o suficiente para reconstituir o que sumiu;
--   * solta o vinculo da agenda: a visita continua CHEGOU (a pessoa chegou),
--     so deixa de apontar para um acesso que nao existe mais.
--
-- Ajudantes vao junto pelo ON DELETE CASCADE da 0002.
-- ============================================================================

create or replace function public.portaria_excluir_acesso(
    p_acesso_id bigint,
    p_motivo    text
) returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
    v        public.portaria_acesso%rowtype;
    v_ajud   jsonb;
    v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
    if not public.is_department_admin('portaria') then
        raise exception 'Somente o administrador pode excluir registros de movimento'
            using errcode = 'insufficient_privilege';
    end if;

    if v_motivo is null then
        raise exception 'Informe o motivo da exclusao'
            using errcode = 'check_violation';
    end if;

    select * into v from public.portaria_acesso where id = p_acesso_id for update;
    if not found then
        raise exception 'Registro de acesso % nao encontrado', p_acesso_id
            using errcode = 'no_data_found';
    end if;

    select coalesce(jsonb_agg(to_jsonb(ac) order by ac.ordem), '[]'::jsonb)
      into v_ajud
      from public.portaria_acesso_acompanhante ac
     where ac.acesso_id = p_acesso_id;

    update public.agendamento set acesso_id = null where acesso_id = p_acesso_id;

    delete from public.portaria_acesso where id = p_acesso_id;

    perform public.portaria_log(
        'VEICULO',
        'ACESSO EXCLUIDO',
        coalesce(nullif(v.placa_snapshot, ''), '(sem placa)'),
        v.nome_snapshot
            || ' | entrada: ' || coalesce(to_char(v.entrada_em, 'DD/MM/YYYY HH24:MI'), '-')
            || ' | motivo: ' || v_motivo,
        jsonb_build_object(
            'acesso_id',     p_acesso_id,
            'motivo',        v_motivo,
            'acesso',        to_jsonb(v),
            'acompanhantes', v_ajud)
    );
end;
$fn$;

revoke execute on function public.portaria_excluir_acesso(bigint, text) from public, anon;
grant execute on function public.portaria_excluir_acesso(bigint, text) to authenticated;


-- ==================== ARQUIVO 18/20: 20260916001800_mercadoria_recebido_por.sql ====================

-- ============================================================================
-- 0018 - MERCADORIA: "RECEBIDO POR" DIGITADO PELO PORTEIRO
--
-- Ate aqui `recebedor` era preenchido sozinho com o nome do perfil logado. Na
-- guarita o computador fica logado num usuario do turno e quem pega o pacote
-- na mao e outra pessoa - o nome gravado nao dizia quem recebeu. Agora quem
-- recebe digita o proprio nome no campo RECEBIDO POR.
--
-- O login continua gravado a parte em `usuario_registro_login`: o nome digitado
-- diz quem recebeu, o login diz de qual sessao saiu o registro.
--
-- Sem o campo (cliente antigo durante o deploy), cai no nome do perfil, como
-- antes. A obrigatoriedade mora na tela e na acao do servidor.
-- ============================================================================

create or replace function public.portaria_mercadoria_registrar(p_dados jsonb)
returns bigint language plpgsql as $fn$
declare
    v_dest      text := public.portaria_norm_texto(p_dados ->> 'destinatario');
    v_empresa   text := public.portaria_norm_texto(p_dados ->> 'empresa');
    v_recebedor text := public.portaria_norm_texto(p_dados ->> 'recebedor');
    v_id        bigint;
    v_login     text;
    v_nome      text;
begin
    if v_dest = '' then
        raise exception 'DESTINATARIO e obrigatorio' using errcode = 'check_violation';
    end if;

    select p.login, coalesce(p.full_name, p.login) into v_login, v_nome
      from public.profiles p where p.id = auth.uid();

    insert into public.portaria_mercadoria (
        destinatario, empresa_id, empresa_snapshot, entregador, observacao,
        usuario_registro_id, usuario_registro_login, recebedor
    ) values (
        v_dest,
        public.portaria_upsert_empresa(v_empresa),
        nullif(v_empresa, ''),
        nullif(public.portaria_norm_texto(p_dados ->> 'entregador'), ''),
        nullif(btrim(coalesce(p_dados ->> 'observacao', '')), ''),
        auth.uid(), v_login,
        coalesce(nullif(v_recebedor, ''), v_nome)
    ) returning id into v_id;

    perform public.portaria_log('MERCADORIA', 'CHEGADA REGISTRADA', v_id::text,
        v_dest || case when v_empresa <> '' then ' | ' || v_empresa else '' end
               || ' | recebido por: ' || coalesce(nullif(v_recebedor, ''), v_nome, '-'));

    return v_id;
end;
$fn$;


-- ==================== ARQUIVO 19/20: 20260916001900_rls_desempenho.sql ====================

-- ============================================================================
-- 0019 - RLS: AVALIAR A PERMISSAO UMA VEZ POR CONSULTA, NAO UMA VEZ POR LINHA
--
-- Sintoma: busca por CPF/placa nao preenchia nada e a grade falhava em
-- producao com "canceling statement due to statement timeout" (57014).
--
-- Causa: as policies chamavam `has_department('portaria')` direto. A funcao e
-- SECURITY DEFINER, o planejador nao consegue embuti-la, e ela roda de novo
-- para CADA linha lida. Com os 26 mil acessos migrados do desktop, a busca da
-- ultima visita levava 8,4 s como usuario logado (0,1 s sem RLS) - e o papel
-- `authenticated` do Supabase corta a consulta em 8 s. A busca "nao achava"
-- porque o banco desistia antes de responder.
--
-- Correcao recomendada pelo Supabase: `(select has_department('portaria'))`.
-- Como subconsulta sem dependencia da linha, vira um InitPlan - calculada uma
-- vez e reaproveitada. A REGRA NAO MUDA: mesmas funcoes, mesmos argumentos; so
-- muda quantas vezes sao chamadas. Vale tambem para is_department_admin,
-- is_platform_admin e auth.uid().
--
-- Reescreve as policies existentes em vez de repeti-las uma a uma: assim a
-- 0004, a 0007, a 0014 etc. continuam sendo a fonte da regra, e esta migracao
-- continua certa se alguma delas mudar. Idempotente - o que ja esta embrulhado
-- em SELECT nao e embrulhado de novo.
-- ============================================================================

do $do$
declare
    p        record;
    v_using  text;
    v_check  text;
    v_sql    text;
begin
    for p in
        select schemaname, tablename, policyname, qual, with_check
          from pg_policies
         where schemaname in ('public', 'storage')
    loop
        v_using := p.qual;
        v_check := p.with_check;

        -- has_department('x'::text) / is_department_admin('x'::text)
        v_using := regexp_replace(v_using,
            '(?<!SELECT )(?<!SELECT public\.)(public\.)?(has_department|is_department_admin)\(''([a-z_]+)''::text\)',
            '(select public.\2(''\3''::text))', 'g');
        v_check := regexp_replace(v_check,
            '(?<!SELECT )(?<!SELECT public\.)(public\.)?(has_department|is_department_admin)\(''([a-z_]+)''::text\)',
            '(select public.\2(''\3''::text))', 'g');

        -- is_platform_admin()
        v_using := regexp_replace(v_using,
            '(?<!SELECT )(?<!SELECT public\.)(public\.)?is_platform_admin\(\)',
            '(select public.is_platform_admin())', 'g');
        v_check := regexp_replace(v_check,
            '(?<!SELECT )(?<!SELECT public\.)(public\.)?is_platform_admin\(\)',
            '(select public.is_platform_admin())', 'g');

        -- auth.uid()
        v_using := regexp_replace(v_using, '(?<!SELECT )auth\.uid\(\)', '(select auth.uid())', 'g');
        v_check := regexp_replace(v_check, '(?<!SELECT )auth\.uid\(\)', '(select auth.uid())', 'g');

        if v_using is not distinct from p.qual and v_check is not distinct from p.with_check then
            continue;
        end if;

        v_sql := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
        if v_using is not null then
            v_sql := v_sql || format(' using (%s)', v_using);
        end if;
        if v_check is not null then
            v_sql := v_sql || format(' with check (%s)', v_check);
        end if;

        begin
            execute v_sql;
        exception when insufficient_privilege then
            -- storage.objects pertence ao supabase_storage_admin em alguns
            -- projetos. Fica como esta: nao e o caminho lento (poucas fotos).
            raise notice 'policy % em %.% mantida (sem privilegio para alterar)',
                p.policyname, p.schemaname, p.tablename;
        end;
    end loop;
end;
$do$;


-- ==================== ARQUIVO 20/20: 20261002002000_retirar_foto_motorista.sql ====================

-- ============================================================================
-- 0020 - RETIRAR A FOTO DO CADASTRO DO MOTORISTA
--
-- A 0013 deixou a foto sem UPDATE nem DELETE: foto errada se corrigia tirando
-- outra. A operacao pediu para RETIRAR a foto do cadastro - foto de outra
-- pessoa, foto ruim sem webcam a mao para substituir, motorista que pediu.
--
-- Retirar nao e apagar. Os acessos antigos apontam para a foto por
-- `pessoa_foto_id`, e o acesso e documento historico (PROJETO-WEB 6.3): a
-- entrada do mes passado continua mostrando o rosto que foi conferido no
-- portao. Entao:
--
--   * a foto ganha `retirada_em`, e a linha e o arquivo ficam;
--   * a vigente passa a ser a mais recente NAO retirada - se havia uma
--     anterior, ela volta a valer; retirar de novo tira tambem essa;
--   * entrada nova nao se vincula a foto retirada (gatilho reescrito abaixo).
--
-- Continua sem policy de UPDATE na tabela. A retirada passa por esta funcao,
-- que e a unica porta e sempre audita. Qualquer porteiro pode, como apagar foto
-- de mercadoria (0009) e como tirar foto nova, que ja substitui a vigente:
-- quem responde pelo ato e a trilha.
-- ============================================================================

alter table public.portaria_pessoa_foto
    add column if not exists retirada_em         timestamptz,
    add column if not exists retirada_por_id     uuid references public.profiles(id),
    add column if not exists retirada_por_login  text;

comment on column public.portaria_pessoa_foto.retirada_em is
    'Foto retirada do cadastro: deixa de ser a vigente, mas os acessos que ja apontam para ela continuam mostrando-a.';

-- "a vigente" agora so olha as nao retiradas
drop index if exists public.ix_portaria_pessoa_foto_vigente;
create index if not exists ix_portaria_pessoa_foto_vigente
    on public.portaria_pessoa_foto (pessoa_id, criado_em desc, id desc)
    where retirada_em is null;

-- ---------------------------------------------------------------------------
-- Entrada nova aponta para a vigente: a mais recente nao retirada
-- ---------------------------------------------------------------------------
create or replace function public.portaria_acesso_vincular_foto()
returns trigger language plpgsql as $fn$
begin
    if new.pessoa_foto_id is null then
        select f.id into new.pessoa_foto_id
          from public.portaria_pessoa_foto f
         where f.pessoa_id = new.pessoa_id
           and f.retirada_em is null
         order by f.criado_em desc, f.id desc
         limit 1;
    end if;
    return new;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Retirar. SECURITY DEFINER porque a tabela nao tem UPDATE para ninguem; a
-- checagem de departamento e feita aqui dentro.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_pessoa_foto_retirar(
    p_foto_id bigint
) returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
    v_foto   public.portaria_pessoa_foto%rowtype;
    v_pessoa public.portaria_pessoa%rowtype;
    v_login  text;
begin
    if not public.has_department('portaria') then
        raise exception 'Sem acesso a portaria'
            using errcode = 'insufficient_privilege';
    end if;

    select * into v_foto from public.portaria_pessoa_foto where id = p_foto_id for update;
    if not found then
        raise exception 'Foto % nao encontrada', p_foto_id using errcode = 'no_data_found';
    end if;
    if v_foto.retirada_em is not null then
        raise exception 'Esta foto ja foi retirada do cadastro' using errcode = 'check_violation';
    end if;

    select * into v_pessoa from public.portaria_pessoa where id = v_foto.pessoa_id;
    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_pessoa_foto
       set retirada_em        = now(),
           retirada_por_id    = auth.uid(),
           retirada_por_login = v_login
     where id = p_foto_id;

    perform public.portaria_log(
        'VEICULO', 'FOTO DO MOTORISTA RETIRADA',
        v_pessoa.documento,
        v_pessoa.nome,
        jsonb_build_object('pessoa_id', v_foto.pessoa_id, 'foto_id', p_foto_id,
                           'caminho', v_foto.caminho, 'criada_em', v_foto.criado_em,
                           'criada_por', v_foto.usuario_login)
    );
end;
$fn$;

revoke execute on function public.portaria_pessoa_foto_retirar(bigint) from public, anon;
grant execute on function public.portaria_pessoa_foto_retirar(bigint) to authenticated;
