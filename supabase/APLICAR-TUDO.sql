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
--   21) 20261023002100_recebimento.sql
--   22) 20261023002200_agendamento_entrega.sql
--   23) 20261023002300_agendamento_painel.sql
--   24) 20261023002400_visita_entrada_movimento.sql
--   25) 20261023002500_excluir_visita.sql
--   26) 20261027002600_excluir_acesso_cancela_visita.sql
--   27) 20261028002700_fornecedores_filtros.sql
--   28) 20261030002800_recebimento_checkin_portaria.sql
--   29) 20261030002900_recebimento_conclui_saida_portaria.sql
--   30) 20261104003000_recebimento_limite_veiculo_portal.sql
--   31) 20261104003100_recebimento_restantes_portal.sql
--   32) 20261104003200_recebimento_excluir_tipo_veiculo.sql
-- ############################################################################



-- ==================== ARQUIVO 1/32: 20260902000100_core.sql ====================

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


-- ==================== ARQUIVO 2/32: 20260902000200_portaria_schema.sql ====================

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


-- ==================== ARQUIVO 3/32: 20260902000300_portaria_functions.sql ====================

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


-- ==================== ARQUIVO 4/32: 20260902000400_portaria_rls.sql ====================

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


-- ==================== ARQUIVO 5/32: 20260902000500_seed.sql ====================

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


-- ==================== ARQUIVO 6/32: 20260902000600_api_chaves.sql ====================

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


-- ==================== ARQUIVO 7/32: 20260903000700_agendamento.sql ====================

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


-- ==================== ARQUIVO 8/32: 20260903000800_mercadoria_fotos.sql ====================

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


-- ==================== ARQUIVO 9/32: 20260903000900_foto_remocao.sql ====================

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


-- ==================== ARQUIVO 10/32: 20260903001000_corrige_gatilho_agendamento.sql ====================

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


-- ==================== ARQUIVO 11/32: 20260904001100_agendamento_entrada_direta.sql ====================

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


-- ==================== ARQUIVO 12/32: 20260904001200_saida_com_horario.sql ====================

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


-- ==================== ARQUIVO 13/32: 20260914001300_motorista_foto.sql ====================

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


-- ==================== ARQUIVO 14/32: 20260915001400_sugestoes.sql ====================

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


-- ==================== ARQUIVO 15/32: 20260915001500_sugestao_exclusao.sql ====================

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


-- ==================== ARQUIVO 16/32: 20260916001600_resumo_dentro_hoje.sql ====================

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


-- ==================== ARQUIVO 17/32: 20260916001700_excluir_acesso.sql ====================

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


-- ==================== ARQUIVO 18/32: 20260916001800_mercadoria_recebido_por.sql ====================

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


-- ==================== ARQUIVO 19/32: 20260916001900_rls_desempenho.sql ====================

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


-- ==================== ARQUIVO 20/32: 20261002002000_retirar_foto_motorista.sql ====================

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


-- ==================== ARQUIVO 21/32: 20261023002100_recebimento.sql ====================

-- ============================================================================
-- 0021 - RECEBIMENTO DE MERCADORIAS (modulo Recebimento)
--
-- Referencia: ESPECIFICACAO-MIGRACAO.md - prototipo HTML que guardava tudo no
-- localStorage. Daqui vem o que tem valor (regras, dados, fluxos, textos); a
-- implementacao foi descartada. Decisoes que divergem do prototipo estao em
-- docs/DECISOES.md secao 20.
--
-- Modulo proprio (/recebimento), separado do Agendamento de visitas.
--
-- Fluxo: o fornecedor agenda pelo portal e recebe um protocolo; a portaria faz
-- o check-in; o recebimento conduz a descarga ate a conclusao; qualquer pessoa
-- com o protocolo acompanha sem login.
--
-- Escrita SO por funcao: nenhuma policy de INSERT/UPDATE/DELETE nas tabelas de
-- agendamento e evento. Vaga na doca, protocolo, transicao permitida por perfil
-- e trilha precisam acontecer juntos, na mesma transacao.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Configuracao - uma linha so (D-27: deixa de ser por navegador)
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_config (
    id                     smallint primary key default 1 check (id = 1),
    horario_abertura       time not null default '08:00',
    horario_fechamento     time not null default '18:00',
    -- isodow: 1 = segunda ... 7 = domingo
    dias_uteis             smallint[] not null default '{1,2,3,4,5}',
    -- hora sem slot (almoco). Nulo = sem pausa.
    pausa_inicio           time default '12:00',
    pausa_fim              time default '13:00',
    vagas_doca             int not null default 12 check (vagas_doca > 0),
    antecedencia_horas     int not null default 24 check (antecedencia_horas >= 0),
    -- D-03: o prototipo cancelava 1 s depois do horario
    tolerancia_atraso_min  int not null default 30 check (tolerancia_atraso_min >= 0),
    limite_volumes_reforco int not null default 500 check (limite_volumes_reforco > 0),
    ajudantes_reforco      int not null default 3 check (ajudantes_reforco >= 0),
    atualizado_em          timestamptz not null default now(),
    atualizado_por_login   text,
    constraint ck_recebimento_config_horario
        check (horario_abertura < horario_fechamento),
    constraint ck_recebimento_config_pausa
        check (pausa_inicio is null or pausa_fim is null or pausa_inicio < pausa_fim)
);

insert into public.recebimento_config (id) values (1) on conflict (id) do nothing;

drop trigger if exists trg_recebimento_config_atualizado on public.recebimento_config;
create trigger trg_recebimento_config_atualizado
    before update on public.recebimento_config
    for each row execute function public.touch_atualizado_em();

-- ---------------------------------------------------------------------------
-- Tipos de veiculo: duracao da descarga e ajudantes base (D-26)
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_tipo_veiculo (
    id          smallint generated always as identity primary key,
    nome        text not null unique,
    duracao_min int  not null check (duracao_min > 0),
    ajudantes   int  not null check (ajudantes >= 0),
    ativo       boolean not null default true,
    ordem       int not null default 0
);

insert into public.recebimento_tipo_veiculo (nome, duracao_min, ajudantes, ordem) values
    ('CARRETA', 180, 3, 1),
    ('TOCO', 90, 2, 2),
    ('IVECO / VAN', 60, 1, 3)
on conflict (nome) do nothing;

-- ---------------------------------------------------------------------------
-- Datas sem recebimento: feriado, inventario, manutencao (D-17 / EV-2)
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_bloqueio (
    data             date primary key,
    motivo           text not null,
    criado_por_login text,
    criado_em        timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Fornecedores - base do ERP (relatorio Sifn061 / rel061). Somente leitura
-- para a operacao; quem escreve e a importacao.
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_fornecedor (
    id            bigint generated always as identity primary key,
    codigo_erp    text not null unique,
    razao_social  text not null,
    nome_fantasia text,
    cnpj          text,          -- so digitos: 14 = CNPJ, 11 = CPF
    ie            text,
    cidade        text,
    uf            text,
    ramo          text,
    situacao_erp  text,
    importado_em  timestamptz not null default now()
);

create index if not exists ix_recebimento_fornecedor_cnpj
    on public.recebimento_fornecedor (cnpj);
create index if not exists ix_recebimento_fornecedor_nome
    on public.recebimento_fornecedor (razao_social);

-- ---------------------------------------------------------------------------
-- Acesso do fornecedor ao portal. O fornecedor e usuario do Supabase Auth, mas
-- NAO tem perfil em `profiles`: nao e gente da casa, nao aparece em
-- /admin/usuarios e nao recebe departamento. O vinculo e esta tabela.
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_fornecedor_acesso (
    user_id           uuid primary key references auth.users(id) on delete cascade,
    fornecedor_id     bigint not null unique references public.recebimento_fornecedor(id),
    -- o login: o fornecedor digita o CNPJ
    cnpj              text not null unique,
    email_contato     text,
    ativo             boolean not null default true,
    trocar_senha      boolean not null default true,
    enviado_em        timestamptz not null default now(),
    enviado_por_login text,
    ultimo_acesso_em  timestamptz,
    criado_em         timestamptz not null default now()
);

-- O gatilho de perfil passa a ignorar o fornecedor. Mesmo corpo da 0001, com
-- o desvio no comeco.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
    if coalesce(new.raw_user_meta_data ->> 'tipo', '') = 'fornecedor' then
        return new;
    end if;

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

-- Fornecedor da sessao (null para quem nao e fornecedor ou esta desativado).
-- SECURITY DEFINER: e chamada dentro das policies.
create or replace function public.recebimento_fornecedor_atual()
returns bigint
language sql stable security definer set search_path = public
as $fn$
    select a.fornecedor_id
      from public.recebimento_fornecedor_acesso a
     where a.user_id = auth.uid() and a.ativo;
$fn$;

-- Login gravado na trilha: o do perfil, ou "FORNECEDOR <cnpj>".
create or replace function public.recebimento_login_atual()
returns text
language sql stable security definer set search_path = public
as $fn$
    select coalesce(
        (select p.login from public.profiles p where p.id = auth.uid()),
        (select 'FORNECEDOR ' || a.cnpj
           from public.recebimento_fornecedor_acesso a
          where a.user_id = auth.uid())
    );
$fn$;

-- ---------------------------------------------------------------------------
-- Agendamento de recebimento
--
-- D-01: fornecedor e transportadora sempre em colunas separadas - no prototipo
-- `empresa` mudava de significado conforme a origem.
-- D-02: nada e apagado; quem nao compareceu vira CANCELADO com motivo.
-- D-10: um carimbo por etapa, base dos indicadores de pontualidade.
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_agendamento (
    id                  bigint generated always as identity primary key,
    protocolo           text not null unique,
    origem              text not null check (origem in ('PORTAL', 'MANUAL')),

    fornecedor_id       bigint references public.recebimento_fornecedor(id),
    -- congelado, como os *_snapshot da portaria; no manual sem cadastro e o
    -- nome digitado
    fornecedor_nome     text not null,
    fornecedor_cnpj     text,

    carro_proprio       boolean not null default false,
    transportadora_nome text,
    transportadora_cnpj text,

    motorista_nome      text,
    motorista_telefone  text,
    placa               text,

    tipo_veiculo_id     smallint references public.recebimento_tipo_veiculo(id),
    veiculo             text not null,
    -- congelada na criacao: mudar a configuracao nao mexe na doca ja reservada
    duracao_min         int  not null check (duracao_min > 0),
    volumes             int  not null check (volumes > 0),
    -- gravado, nao recalculado: a regra pode mudar depois (6.5)
    ajudantes           int  not null check (ajudantes >= 0),

    -- horario de parede da portaria
    data                date not null,
    hora                time not null,

    status              text not null default 'AGENDADO'
        check (status in ('AGENDADO', 'PATIO', 'DESCARGA', 'CONCLUIDO', 'CANCELADO')),
    motivo_cancelamento text,

    numero_pedido       text,
    nota_fiscal         text,

    criado_por          uuid references auth.users(id) on delete set null,
    criado_por_login    text,
    criado_em           timestamptz not null default now(),
    atualizado_em       timestamptz not null default now(),

    chegada_em          timestamptz,
    inicio_descarga_em  timestamptz,
    concluido_em        timestamptz,
    cancelado_em        timestamptz,
    cancelado_por_login text
);

comment on table public.recebimento_agendamento is
    'Entregas agendadas na doca. Escrita somente pelas funcoes recebimento_*.';

create index if not exists ix_recebimento_agendamento_data
    on public.recebimento_agendamento (data, status);
create index if not exists ix_recebimento_agendamento_pendente
    on public.recebimento_agendamento (data, hora) where status = 'AGENDADO';
create index if not exists ix_recebimento_agendamento_fornecedor
    on public.recebimento_agendamento (fornecedor_id, data desc);

drop trigger if exists trg_recebimento_agendamento_atualizado on public.recebimento_agendamento;
create trigger trg_recebimento_agendamento_atualizado
    before update on public.recebimento_agendamento
    for each row execute function public.touch_atualizado_em();

-- Linha do tempo + auditoria (D-09). Append-only, como portaria_auditoria.
create table if not exists public.recebimento_evento (
    id             bigint generated always as identity primary key,
    agendamento_id bigint not null references public.recebimento_agendamento(id),
    status_de      text,
    status_para    text not null,
    usuario_id     uuid,
    usuario_login  text,
    ocorrido_em    timestamptz not null default now(),
    observacao     text
);

create index if not exists ix_recebimento_evento_agendamento
    on public.recebimento_evento (agendamento_id, ocorrido_em);

-- ---------------------------------------------------------------------------
-- Regras
-- ---------------------------------------------------------------------------

-- 6.5: acima do limite de volumes, reforco. `greatest` para nunca reduzir a
-- base de um veiculo que ja exige mais que o reforco.
create or replace function public.recebimento_ajudantes(p_base int, p_volumes int)
returns int
language sql stable set search_path = public
as $fn$
    select case
               when p_volumes > c.limite_volumes_reforco
                   then greatest(p_base, c.ajudantes_reforco)
               else p_base
           end
      from public.recebimento_config c
     where c.id = 1;
$fn$;

-- 6.6: ha vaga se, em cada meia hora da janela pedida, as janelas ja ocupadas
-- somam menos que as vagas. Concluir libera a vaga na hora, mesmo antes do
-- fim previsto. SECURITY DEFINER: o fornecedor nao enxerga o agendamento dos
-- outros, mas a vaga depende deles.
create or replace function public.recebimento_tem_vaga(
    p_data        date,
    p_hora        time,
    p_duracao_min int,
    p_ignorar_id  bigint default null
) returns boolean
language plpgsql stable security definer set search_path = public
as $fn$
declare
    v_vagas int;
    v_ini   int := (extract(epoch from p_hora) / 60)::int;
    v_fim   int := (extract(epoch from p_hora) / 60)::int + p_duracao_min;
    v_t     int;
    v_ocup  int;
begin
    select c.vagas_doca into v_vagas from public.recebimento_config c where c.id = 1;

    v_t := v_ini;
    while v_t < v_fim loop
        select count(*) into v_ocup
          from public.recebimento_agendamento a
         where a.data = p_data
           and a.status in ('AGENDADO', 'PATIO', 'DESCARGA')
           and (p_ignorar_id is null or a.id <> p_ignorar_id)
           and (extract(epoch from a.hora) / 60)::int <= v_t
           and (extract(epoch from a.hora) / 60)::int + a.duracao_min > v_t;

        if v_ocup >= v_vagas then
            return false;
        end if;
        v_t := v_t + 30;
    end loop;

    return true;
end;
$fn$;

-- 6.3 + 6.4 + 6.6: a grade de horarios de um dia para um tipo de veiculo.
-- `p_portal` aplica a antecedencia minima; o agendamento manual so recusa o
-- que ja passou.
create or replace function public.recebimento_slots(
    p_data            date,
    p_tipo_veiculo_id smallint,
    p_portal          boolean default true,
    p_fuso            text default 'America/Sao_Paulo'
) returns table (hora time, disponivel boolean, motivo text)
language plpgsql stable security definer set search_path = public
as $fn$
declare
    c        public.recebimento_config%rowtype;
    v_dur    int;
    v_minimo timestamp;
    v_h      int;
    v_slot   time;
    v_motivo text;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.has_department('recebimento')
       and not public.has_department('portaria') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;
    select t.duracao_min into v_dur
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id and t.ativo;
    if v_dur is null then
        raise exception 'Selecione o tipo de veículo' using errcode = 'check_violation';
    end if;

    v_minimo := (now() at time zone p_fuso)
              + make_interval(hours => case when p_portal then c.antecedencia_horas else 0 end);

    for v_h in ceil(extract(epoch from c.horario_abertura) / 3600)::int
            .. floor(extract(epoch from c.horario_fechamento) / 3600)::int - 1
    loop
        v_slot := make_time(v_h, 0, 0);

        if c.pausa_inicio is not null and c.pausa_fim is not null
           and v_slot >= c.pausa_inicio and v_slot < c.pausa_fim then
            continue;
        end if;

        v_motivo := null;
        if not (extract(isodow from p_data)::smallint = any (c.dias_uteis)) then
            v_motivo := 'FECHADO';
        elsif exists (select 1 from public.recebimento_bloqueio b where b.data = p_data) then
            v_motivo := 'BLOQUEADO';
        elsif (p_data + v_slot) < v_minimo then
            v_motivo := case when p_portal then 'ANTECEDENCIA' else 'PASSADO' end;
        elsif not public.recebimento_tem_vaga(p_data, v_slot, v_dur) then
            v_motivo := 'LOTADO';
        end if;

        hora       := v_slot;
        disponivel := v_motivo is null;
        motivo     := v_motivo;
        return next;
    end loop;
end;
$fn$;

-- 6.8 com D-02/D-03: quem continua AGENDADO depois do horario + tolerancia vira
-- CANCELADO ("NAO COMPARECEU"). Roda na leitura, como no prototipo - e
-- idempotente, entao qualquer tela pode chamar.
create or replace function public.recebimento_expirar(p_fuso text default 'America/Sao_Paulo')
returns int
language plpgsql security definer set search_path = public
as $fn$
declare
    v_tol int;
    v_n   int;
begin
    select c.tolerancia_atraso_min into v_tol from public.recebimento_config c where c.id = 1;

    with vencidos as (
        update public.recebimento_agendamento a
           set status              = 'CANCELADO',
               motivo_cancelamento = 'NAO COMPARECEU',
               cancelado_em        = now(),
               cancelado_por_login = 'SISTEMA'
         where a.status = 'AGENDADO'
           and ((a.data + a.hora) at time zone p_fuso) + make_interval(mins => v_tol) < now()
        returning a.id
    ), eventos as (
        insert into public.recebimento_evento
            (agendamento_id, status_de, status_para, usuario_login, observacao)
        select v.id, 'AGENDADO', 'CANCELADO', 'SISTEMA', 'NAO COMPARECEU'
          from vencidos v
        returning 1
    )
    select count(*) into v_n from eventos;

    return v_n;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Criar. O fornecedor logado cria pelo portal (origem PORTAL, fornecedor da
-- sessao, antecedencia aplicada). Agendamento e portaria criam o manual.
--
-- D-06: a vaga e conferida de novo aqui, com trava por data - duas pessoas
-- nao levam a mesma ultima vaga.
-- D-04: `ja_chegou` cria direto no patio, para o caminhao que chegou sem aviso;
-- nesse caso nao ha horario a reservar, a doca ja esta ocupada de fato.
-- D-07: protocolo pela data de criacao, unico no banco.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_criar(
    p_dados jsonb,
    p_fuso  text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    c               public.recebimento_config%rowtype;
    v_tipo          public.recebimento_tipo_veiculo%rowtype;
    v_forn          public.recebimento_fornecedor%rowtype;
    v_fornecedor_id bigint := public.recebimento_fornecedor_atual();
    v_origem        text;
    v_agora         timestamp := now() at time zone p_fuso;
    v_data          date;
    v_hora          time;
    v_volumes       int;
    v_ja_chegou     boolean := coalesce((p_dados ->> 'ja_chegou')::boolean, false);
    v_carro_proprio boolean := coalesce((p_dados ->> 'carro_proprio')::boolean, false);
    v_nome          text;
    v_transp        text;
    v_transp_cnpj   text;
    v_motorista     text;
    v_telefone      text;
    v_placa         text;
    v_pedido        text;
    v_nf            text;
    v_ajudantes     int;
    v_status        text := 'AGENDADO';
    v_slot          record;
    v_protocolo     text;
    v_tentativa     int := 0;
    v_id            bigint;
    v_login         text := public.recebimento_login_atual();
begin
    if v_fornecedor_id is not null then
        v_origem := 'PORTAL';
        select * into v_forn from public.recebimento_fornecedor where id = v_fornecedor_id;
    elsif public.has_department('recebimento') or public.has_department('portaria') then
        v_origem := 'MANUAL';
        if nullif(p_dados ->> 'fornecedor_id', '') is not null then
            select * into v_forn
              from public.recebimento_fornecedor
             where id = (p_dados ->> 'fornecedor_id')::bigint;
        end if;
    else
        raise exception 'Sem permissão para agendar recebimento'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;

    select * into v_tipo
      from public.recebimento_tipo_veiculo
     where id = nullif(p_dados ->> 'tipo_veiculo_id', '')::smallint and ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo para continuar.' using errcode = 'check_violation';
    end if;

    v_volumes := nullif(p_dados ->> 'volumes', '')::int;
    if v_volumes is null or v_volumes < 1 then
        raise exception 'Informe a quantidade de volumes.' using errcode = 'check_violation';
    end if;

    v_nome        := coalesce(v_forn.razao_social,
                              nullif(upper(btrim(coalesce(p_dados ->> 'fornecedor_nome', ''))), ''));
    v_transp      := nullif(upper(btrim(coalesce(p_dados ->> 'transportadora_nome', ''))), '');
    v_transp_cnpj := nullif(regexp_replace(coalesce(p_dados ->> 'transportadora_cnpj', ''), '\D', '', 'g'), '');
    v_motorista   := nullif(upper(btrim(coalesce(p_dados ->> 'motorista_nome', ''))), '');
    v_telefone    := nullif(btrim(coalesce(p_dados ->> 'motorista_telefone', '')), '');
    v_placa       := nullif(upper(btrim(coalesce(p_dados ->> 'placa', ''))), '');
    v_pedido      := nullif(upper(btrim(coalesce(p_dados ->> 'numero_pedido', ''))), '');
    v_nf          := nullif(upper(btrim(coalesce(p_dados ->> 'nota_fiscal', ''))), '');

    if v_nome is null then
        raise exception 'Informe a empresa (fornecedor).' using errcode = 'check_violation';
    end if;

    -- 6.10: carro proprio dispensa e limpa a transportadora
    if v_carro_proprio then
        v_transp := null;
        v_transp_cnpj := null;
    elsif v_transp is null then
        raise exception 'Informe a transportadora ou marque carro próprio.'
            using errcode = 'check_violation';
    end if;

    -- 9.2: no portal tudo e obrigatorio; no manual so o essencial (9.3)
    if v_origem = 'PORTAL' then
        if not v_carro_proprio and v_transp_cnpj is null then
            raise exception 'Informe o CNPJ da transportadora.' using errcode = 'check_violation';
        end if;
        if v_motorista is null or v_telefone is null then
            raise exception 'Informe o motorista e o telefone.' using errcode = 'check_violation';
        end if;
        if v_placa is null then
            raise exception 'Informe a placa do veículo.' using errcode = 'check_violation';
        end if;
        if v_pedido is null or v_nf is null then
            raise exception 'Informe o número do pedido e a nota fiscal.'
                using errcode = 'check_violation';
        end if;
        if not coalesce((p_dados ->> 'aceite')::boolean, false) then
            raise exception 'Confirme os itens de segurança e pontualidade para prosseguir.'
                using errcode = 'check_violation';
        end if;
    end if;

    if v_origem = 'MANUAL' and v_ja_chegou then
        v_data   := v_agora::date;
        v_hora   := make_time(extract(hour from v_agora)::int, 0, 0);
        v_status := 'PATIO';
    else
        v_data := nullif(p_dados ->> 'data', '')::date;
        v_hora := nullif(p_dados ->> 'hora', '')::time;
        if v_data is null or v_hora is null then
            raise exception 'Selecione uma data e um horário disponível.'
                using errcode = 'check_violation';
        end if;

        perform pg_advisory_xact_lock(hashtext('recebimento:' || v_data::text));

        select s.disponivel, s.motivo into v_slot
          from public.recebimento_slots(v_data, v_tipo.id, v_origem = 'PORTAL', p_fuso) s
         where s.hora = v_hora;

        if not found then
            raise exception 'Horário fora da grade de recebimento.' using errcode = 'check_violation';
        end if;

        if not v_slot.disponivel then
            raise exception '%', case v_slot.motivo
                when 'LOTADO' then
                    'Não há vaga livre na doca nesse horário para esse veículo — todas as vagas '
                    || 'já estão ocupadas durante a janela de descarga. Escolha outro horário.'
                when 'ANTECEDENCIA' then
                    'O agendamento exige ' || c.antecedencia_horas
                    || ' h de antecedência. Escolha outro horário.'
                when 'PASSADO' then
                    'Esse horário já passou. Escolha outro horário ou marque que o veículo já chegou.'
                when 'BLOQUEADO' then
                    'Não há recebimento nessa data. Escolha outro dia.'
                else
                    'Não há recebimento nesse dia. Escolha um dia útil.'
            end using errcode = 'check_violation';
        end if;
    end if;

    v_ajudantes := public.recebimento_ajudantes(v_tipo.ajudantes, v_volumes);

    loop
        v_tentativa := v_tentativa + 1;
        v_protocolo := 'IMK-' || to_char(v_agora, 'YYYYMMDD') || '-'
                       || (1000 + floor(random() * 9000))::int::text;
        exit when not exists (
            select 1 from public.recebimento_agendamento a where a.protocolo = v_protocolo
        );
        if v_tentativa >= 50 then
            raise exception 'Não foi possível gerar o protocolo. Tente de novo.';
        end if;
    end loop;

    insert into public.recebimento_agendamento (
        protocolo, origem, fornecedor_id, fornecedor_nome, fornecedor_cnpj,
        carro_proprio, transportadora_nome, transportadora_cnpj,
        motorista_nome, motorista_telefone, placa,
        tipo_veiculo_id, veiculo, duracao_min, volumes, ajudantes,
        data, hora, status, numero_pedido, nota_fiscal,
        criado_por, criado_por_login, chegada_em
    ) values (
        v_protocolo, v_origem, v_forn.id, v_nome,
        coalesce(v_forn.cnpj,
                 nullif(regexp_replace(coalesce(p_dados ->> 'fornecedor_cnpj', ''), '\D', '', 'g'), '')),
        v_carro_proprio, v_transp, v_transp_cnpj,
        v_motorista, v_telefone, v_placa,
        v_tipo.id, v_tipo.nome, v_tipo.duracao_min, v_volumes, v_ajudantes,
        v_data, v_hora, v_status, v_pedido, v_nf,
        auth.uid(), v_login, case when v_status = 'PATIO' then now() end
    ) returning id into v_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (v_id, null, v_status, auth.uid(), v_login,
         case when v_status = 'PATIO' then 'MANUAL COM CHECK-IN IMEDIATO'
              else v_origem end);

    return jsonb_build_object(
        'id', v_id, 'protocolo', v_protocolo, 'data', v_data,
        'hora', to_char(v_hora, 'HH24:MI'), 'ajudantes', v_ajudantes, 'status', v_status);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Mover no Kanban (D-08). Transicoes por perfil:
--   administrador (nivel 1 do recebimento) - qualquer coluna;
--   portaria - check-in (AGENDADO -> PATIO) e a correcao de volta;
--   equipe do recebimento (nivel 2) - entre PATIO, DESCARGA e CONCLUIDO,
--   inclusive para tras, para corrigir engano. Nunca entra nem sai de AGENDADO.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_mover(
    p_id         bigint,
    p_para       text,
    p_observacao text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_para  text := upper(btrim(coalesce(p_para, '')));
    v_admin boolean := public.is_department_admin('recebimento');
    v_receb boolean := public.has_department('recebimento');
    v_port  boolean := public.has_department('portaria');
    v_ok    boolean := false;
    v_login text := public.recebimento_login_atual();
begin
    if v_para not in ('AGENDADO', 'PATIO', 'DESCARGA', 'CONCLUIDO') then
        raise exception 'Coluna de destino inválida' using errcode = 'check_violation';
    end if;

    select * into v from public.recebimento_agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento não encontrado' using errcode = 'no_data_found';
    end if;
    if v.status = 'CANCELADO' then
        raise exception 'Este agendamento foi cancelado' using errcode = 'check_violation';
    end if;
    if v.status = v_para then
        return jsonb_build_object('ok', true, 'status', v.status);
    end if;

    if v_admin then
        v_ok := true;
    else
        if v_port and ((v.status = 'AGENDADO' and v_para = 'PATIO')
                    or (v.status = 'PATIO' and v_para = 'AGENDADO')) then
            v_ok := true;
        end if;
        if v_receb and v.status in ('PATIO', 'DESCARGA', 'CONCLUIDO')
                   and v_para in ('PATIO', 'DESCARGA', 'CONCLUIDO') then
            v_ok := true;
        end if;
    end if;

    if not v_ok then
        raise exception 'Seu perfil não pode mover este cartão para essa coluna'
            using errcode = 'insufficient_privilege';
    end if;

    update public.recebimento_agendamento
       set status             = v_para,
           chegada_em         = case when v_para = 'AGENDADO' then null
                                     else coalesce(chegada_em, now()) end,
           inicio_descarga_em = case when v_para in ('AGENDADO', 'PATIO') then null
                                     else coalesce(inicio_descarga_em, now()) end,
           concluido_em       = case when v_para = 'CONCLUIDO' then now() end
     where id = p_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (p_id, v.status, v_para, auth.uid(), v_login,
         nullif(upper(btrim(coalesce(p_observacao, ''))), ''));

    return jsonb_build_object('ok', true, 'status', v_para);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Cancelar. O fornecedor cancela o proprio agendamento ainda nao recebido; o
-- administrador do recebimento cancela qualquer um (o "excluir" do prototipo,
-- sem apagar historico).
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_cancelar(
    p_id     bigint,
    p_motivo text default null
) returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_forn  bigint := public.recebimento_fornecedor_atual();
    v_admin boolean := public.is_department_admin('recebimento');
    v_login text := public.recebimento_login_atual();
    v_motivo text;
begin
    select * into v from public.recebimento_agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento não encontrado' using errcode = 'no_data_found';
    end if;
    if v.status = 'CANCELADO' then
        return;
    end if;

    if v_admin then
        v_motivo := coalesce(nullif(upper(btrim(coalesce(p_motivo, ''))), ''), 'CANCELADO PELA IMPAKTO');
    elsif v_forn is not null and v.fornecedor_id = v_forn and v.origem = 'PORTAL' then
        if v.status <> 'AGENDADO' then
            raise exception 'O veículo já chegou. Fale com o recebimento.'
                using errcode = 'check_violation';
        end if;
        v_motivo := coalesce(nullif(upper(btrim(coalesce(p_motivo, ''))), ''), 'CANCELADO PELO FORNECEDOR');
    else
        raise exception 'Sem permissão para cancelar este agendamento'
            using errcode = 'insufficient_privilege';
    end if;

    update public.recebimento_agendamento
       set status              = 'CANCELADO',
           motivo_cancelamento = v_motivo,
           cancelado_em        = now(),
           cancelado_por_login = v_login
     where id = p_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values (p_id, v.status, 'CANCELADO', auth.uid(), v_login, v_motivo);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Acompanhamento publico por protocolo (sem login). Expoe so o que a tela
-- mostra: nada de motorista, telefone, placa, pedido ou nota.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_acompanhar(
    p_protocolo text,
    p_fuso      text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_protocolo text := upper(btrim(coalesce(p_protocolo, '')));
    v           public.recebimento_agendamento%rowtype;
begin
    if v_protocolo !~ '^IMK-[0-9]{8}-[0-9]{4}$' then
        return null;
    end if;

    perform public.recebimento_expirar(p_fuso);

    select * into v from public.recebimento_agendamento a where a.protocolo = v_protocolo;
    if not found then
        return null;
    end if;

    return jsonb_build_object(
        'protocolo', v.protocolo,
        'fornecedor', v.fornecedor_nome,
        'veiculo', v.veiculo,
        'volumes', v.volumes,
        'ajudantes', v.ajudantes,
        'data', v.data,
        'hora', to_char(v.hora, 'HH24:MI'),
        'status', v.status,
        'motivo_cancelamento', v.motivo_cancelamento,
        'chegada_em', v.chegada_em,
        'inicio_descarga_em', v.inicio_descarga_em,
        'concluido_em', v.concluido_em,
        'cancelado_em', v.cancelado_em);
end;
$fn$;

-- Regras que as paginas publicas mostram: "Aberto agora", perguntas
-- frequentes e ajudantes por veiculo. Nada de vaga nem de agenda.
create or replace function public.recebimento_regras_publicas()
returns jsonb
language sql stable security definer set search_path = public
as $fn$
    select jsonb_build_object(
        'abertura', to_char(c.horario_abertura, 'HH24:MI'),
        'fechamento', to_char(c.horario_fechamento, 'HH24:MI'),
        'dias_uteis', c.dias_uteis,
        'antecedencia_horas', c.antecedencia_horas,
        'limite_volumes_reforco', c.limite_volumes_reforco,
        'ajudantes_reforco', c.ajudantes_reforco,
        'tipos', coalesce((
            select jsonb_agg(jsonb_build_object('nome', t.nome, 'ajudantes', t.ajudantes)
                             order by t.ordem)
              from public.recebimento_tipo_veiculo t
             where t.ativo), '[]'::jsonb))
      from public.recebimento_config c
     where c.id = 1;
$fn$;

-- ---------------------------------------------------------------------------
-- Fornecedores: busca paginada para a tela de acessos e importacao do ERP
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_fornecedores(
    p_busca  text default null,
    p_filtro text default 'TODOS',
    p_limite int  default 25,
    p_offset int  default 0
) returns table (
    id                bigint,
    codigo_erp        text,
    razao_social      text,
    nome_fantasia     text,
    cnpj              text,
    ie                text,
    cidade            text,
    uf                text,
    ramo              text,
    situacao_erp      text,
    com_acesso        boolean,
    acesso_ativo      boolean,
    email_contato     text,
    enviado_em        timestamptz,
    enviado_por_login text,
    ultimo_acesso_em  timestamptz,
    total             bigint
)
language sql stable set search_path = public
as $fn$
    with termo as (
        select nullif(btrim(coalesce(p_busca, '')), '') as t,
               nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '') as digitos
    )
    select f.id, f.codigo_erp, f.razao_social, f.nome_fantasia, f.cnpj, f.ie,
           f.cidade, f.uf, f.ramo, f.situacao_erp,
           a.user_id is not null, coalesce(a.ativo, false), a.email_contato,
           a.enviado_em, a.enviado_por_login, a.ultimo_acesso_em,
           count(*) over ()
      from public.recebimento_fornecedor f
      left join public.recebimento_fornecedor_acesso a on a.fornecedor_id = f.id
     cross join termo
     where (termo.t is null
            or f.razao_social ilike '%' || termo.t || '%'
            or f.nome_fantasia ilike '%' || termo.t || '%'
            or f.cidade ilike '%' || termo.t || '%'
            or f.codigo_erp = termo.t
            or (termo.digitos is not null and length(termo.digitos) >= 4
                and f.cnpj like '%' || termo.digitos || '%'))
       and case upper(coalesce(p_filtro, 'TODOS'))
               when 'PENDENTES' then a.user_id is null
               when 'COM_ACESSO' then a.user_id is not null
               else true
           end
     order by f.razao_social
     limit greatest(least(p_limite, 200), 1)
    offset greatest(p_offset, 0);
$fn$;

create or replace function public.recebimento_importar_fornecedores(p_linhas jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_novos int;
    v_total int;
begin
    if not public.is_department_admin('recebimento') then
        raise exception 'Somente o administrador do recebimento importa fornecedores'
            using errcode = 'insufficient_privilege';
    end if;

    with dados as (
        select distinct on (btrim(x.codigo_erp))
               btrim(x.codigo_erp) as codigo_erp,
               upper(btrim(x.razao_social)) as razao_social,
               nullif(upper(btrim(coalesce(x.nome_fantasia, ''))), '') as nome_fantasia,
               nullif(regexp_replace(coalesce(x.cnpj, ''), '\D', '', 'g'), '') as cnpj,
               nullif(upper(btrim(coalesce(x.ie, ''))), '') as ie,
               nullif(upper(btrim(coalesce(x.cidade, ''))), '') as cidade,
               nullif(upper(btrim(coalesce(x.uf, ''))), '') as uf,
               nullif(upper(btrim(coalesce(x.ramo, ''))), '') as ramo,
               nullif(upper(btrim(coalesce(x.situacao_erp, ''))), '') as situacao_erp
          from jsonb_to_recordset(p_linhas) as x(
                   codigo_erp text, razao_social text, nome_fantasia text, cnpj text,
                   ie text, cidade text, uf text, ramo text, situacao_erp text)
         where nullif(btrim(coalesce(x.codigo_erp, '')), '') is not null
           and nullif(btrim(coalesce(x.razao_social, '')), '') is not null
    ), gravados as (
        insert into public.recebimento_fornecedor as f
            (codigo_erp, razao_social, nome_fantasia, cnpj, ie, cidade, uf, ramo,
             situacao_erp, importado_em)
        select d.codigo_erp, d.razao_social, d.nome_fantasia, d.cnpj, d.ie, d.cidade,
               d.uf, d.ramo, d.situacao_erp, now()
          from dados d
        on conflict (codigo_erp) do update
            set razao_social  = excluded.razao_social,
                nome_fantasia = excluded.nome_fantasia,
                cnpj          = excluded.cnpj,
                ie            = excluded.ie,
                cidade        = excluded.cidade,
                uf            = excluded.uf,
                ramo          = excluded.ramo,
                situacao_erp  = excluded.situacao_erp,
                importado_em  = excluded.importado_em
        returning (xmax = 0) as novo
    )
    select count(*) filter (where novo), count(*) into v_novos, v_total from gravados;

    return jsonb_build_object('novos', v_novos, 'atualizados', v_total - v_novos);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- RLS. Helpers sempre embrulhados em (select ...) - ver 0019.
-- ---------------------------------------------------------------------------
alter table public.recebimento_config            enable row level security;
alter table public.recebimento_tipo_veiculo      enable row level security;
alter table public.recebimento_bloqueio          enable row level security;
alter table public.recebimento_fornecedor        enable row level security;
alter table public.recebimento_fornecedor_acesso enable row level security;
alter table public.recebimento_agendamento       enable row level security;
alter table public.recebimento_evento            enable row level security;

-- parametros: qualquer autenticado le (o fornecedor precisa para agendar);
-- so o nivel 1 do recebimento altera
drop policy if exists recebimento_config_select on public.recebimento_config;
create policy recebimento_config_select on public.recebimento_config
    for select to authenticated using (true);
drop policy if exists recebimento_config_update on public.recebimento_config;
create policy recebimento_config_update on public.recebimento_config
    for update to authenticated
    using ((select public.is_department_admin('recebimento')))
    with check ((select public.is_department_admin('recebimento')));

drop policy if exists recebimento_tipo_select on public.recebimento_tipo_veiculo;
create policy recebimento_tipo_select on public.recebimento_tipo_veiculo
    for select to authenticated using (true);
drop policy if exists recebimento_tipo_admin on public.recebimento_tipo_veiculo;
create policy recebimento_tipo_admin on public.recebimento_tipo_veiculo
    for all to authenticated
    using ((select public.is_department_admin('recebimento')))
    with check ((select public.is_department_admin('recebimento')));

drop policy if exists recebimento_bloqueio_select on public.recebimento_bloqueio;
create policy recebimento_bloqueio_select on public.recebimento_bloqueio
    for select to authenticated using (true);
drop policy if exists recebimento_bloqueio_admin on public.recebimento_bloqueio;
create policy recebimento_bloqueio_admin on public.recebimento_bloqueio
    for all to authenticated
    using ((select public.is_department_admin('recebimento')))
    with check ((select public.is_department_admin('recebimento')));

drop policy if exists recebimento_fornecedor_select on public.recebimento_fornecedor;
create policy recebimento_fornecedor_select on public.recebimento_fornecedor
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or id = (select public.recebimento_fornecedor_atual())
    );

-- o proprio fornecedor le o seu acesso; o nivel 1 le todos. Escrita so pelo
-- servidor (service role), que tambem mexe no Auth.
drop policy if exists recebimento_acesso_select on public.recebimento_fornecedor_acesso;
create policy recebimento_acesso_select on public.recebimento_fornecedor_acesso
    for select to authenticated
    using (
        user_id = (select auth.uid())
        or (select public.is_department_admin('recebimento'))
    );

drop policy if exists recebimento_agendamento_select on public.recebimento_agendamento;
create policy recebimento_agendamento_select on public.recebimento_agendamento
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or fornecedor_id = (select public.recebimento_fornecedor_atual())
    );

drop policy if exists recebimento_evento_select on public.recebimento_evento;
create policy recebimento_evento_select on public.recebimento_evento
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
    );

-- revoke antes dos grants: o Supabase concede tudo a anon/authenticated por
-- padrao (ver 0013/0014)
revoke all on public.recebimento_config            from anon, authenticated;
revoke all on public.recebimento_tipo_veiculo      from anon, authenticated;
revoke all on public.recebimento_bloqueio          from anon, authenticated;
revoke all on public.recebimento_fornecedor        from anon, authenticated;
revoke all on public.recebimento_fornecedor_acesso from anon, authenticated;
revoke all on public.recebimento_agendamento       from anon, authenticated;
revoke all on public.recebimento_evento            from anon, authenticated;

grant select, update on public.recebimento_config to authenticated;
grant select, insert, update on public.recebimento_tipo_veiculo to authenticated;
grant select, insert, delete on public.recebimento_bloqueio to authenticated;
grant select on public.recebimento_fornecedor to authenticated;
grant select on public.recebimento_fornecedor_acesso to authenticated;
grant select on public.recebimento_agendamento to authenticated;
grant select on public.recebimento_evento to authenticated;

-- funcoes: o padrao do Postgres e EXECUTE para PUBLIC
revoke execute on function public.recebimento_fornecedor_atual() from public, anon;
revoke execute on function public.recebimento_login_atual() from public, anon;
revoke execute on function public.recebimento_ajudantes(int, int) from public, anon;
revoke execute on function public.recebimento_tem_vaga(date, time, int, bigint) from public, anon;
revoke execute on function public.recebimento_slots(date, smallint, boolean, text) from public, anon;
revoke execute on function public.recebimento_expirar(text) from public, anon;
revoke execute on function public.recebimento_criar(jsonb, text) from public, anon;
revoke execute on function public.recebimento_mover(bigint, text, text) from public, anon;
revoke execute on function public.recebimento_cancelar(bigint, text) from public, anon;
revoke execute on function public.recebimento_fornecedores(text, text, int, int) from public, anon;
revoke execute on function public.recebimento_importar_fornecedores(jsonb) from public, anon;

grant execute on function public.recebimento_fornecedor_atual() to authenticated;
grant execute on function public.recebimento_login_atual() to authenticated;
grant execute on function public.recebimento_ajudantes(int, int) to authenticated;
grant execute on function public.recebimento_tem_vaga(date, time, int, bigint) to authenticated;
grant execute on function public.recebimento_slots(date, smallint, boolean, text) to authenticated;
grant execute on function public.recebimento_expirar(text) to authenticated;
grant execute on function public.recebimento_criar(jsonb, text) to authenticated;
grant execute on function public.recebimento_mover(bigint, text, text) to authenticated;
grant execute on function public.recebimento_cancelar(bigint, text) to authenticated;
grant execute on function public.recebimento_fornecedores(text, text, int, int) to authenticated;
grant execute on function public.recebimento_importar_fornecedores(jsonb) to authenticated;

-- publicas: acompanhamento por protocolo e regras de funcionamento
grant execute on function public.recebimento_acompanhar(text, text) to anon, authenticated;
grant execute on function public.recebimento_regras_publicas() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: Kanban e portal do fornecedor atualizam sem recarregar
-- ---------------------------------------------------------------------------
do $do$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        if not exists (
            select 1 from pg_publication_tables
             where pubname = 'supabase_realtime'
               and schemaname = 'public'
               and tablename = 'recebimento_agendamento'
        ) then
            alter publication supabase_realtime add table public.recebimento_agendamento;
        end if;
    else
        raise notice 'publication supabase_realtime inexistente - ignorado';
    end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- O modulo. Separado do Agendamento (visitas): quem recebe carga nao e quem
-- agenda visita, e o nivel 1/2 de cada setor quer dizer coisas diferentes.
--   nivel 1 (admin)    = administrador: tudo, fornecedores e configuracoes;
--   nivel 2 (operador) = equipe do recebimento: descarga ate a conclusao.
-- A portaria faz o check-in pelo proprio modulo, sem precisar deste setor.
-- ---------------------------------------------------------------------------
insert into public.departments (slug, name, description, icone, ordem, active) values
    ('recebimento', 'Recebimento',
     'Agendamento de entregas, doca e portal do fornecedor', 'recebimento', 8, true)
on conflict (slug) do nothing;


-- ==================== ARQUIVO 22/32: 20261023002200_agendamento_entrega.sql ====================

-- ============================================================================
-- 0022 - AGENDAMENTO TAMBEM AGENDA ENTREGA
--
-- O modulo Agendamento ganhou a pagina inicial do recebimento (secao 12 da
-- especificacao) e o fluxo "Agendar entrega": quem e da casa marca a entrega
-- de um fornecedor sem precisar do setor Recebimento. A doca continua sendo
-- do Recebimento - quem so tem o Agendamento cria (origem MANUAL) e
-- acompanha, mas nao move cartao nem cancela.
--
-- Reescreve da 0021 so o que muda:
--   * recebimento_slots / recebimento_criar - aceitam o setor agendamento;
--   * policy de fornecedor - o setor agendamento le o cadastro (escolher
--     para quem e a entrega);
--   * policy de agendamento - quem criou sempre le o que criou.
-- ============================================================================

create or replace function public.recebimento_slots(
    p_data            date,
    p_tipo_veiculo_id smallint,
    p_portal          boolean default true,
    p_fuso            text default 'America/Sao_Paulo'
) returns table (hora time, disponivel boolean, motivo text)
language plpgsql stable security definer set search_path = public
as $fn$
declare
    c        public.recebimento_config%rowtype;
    v_dur    int;
    v_minimo timestamp;
    v_h      int;
    v_slot   time;
    v_motivo text;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.has_department('recebimento')
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;
    select t.duracao_min into v_dur
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id and t.ativo;
    if v_dur is null then
        raise exception 'Selecione o tipo de veículo' using errcode = 'check_violation';
    end if;

    v_minimo := (now() at time zone p_fuso)
              + make_interval(hours => case when p_portal then c.antecedencia_horas else 0 end);

    for v_h in ceil(extract(epoch from c.horario_abertura) / 3600)::int
            .. floor(extract(epoch from c.horario_fechamento) / 3600)::int - 1
    loop
        v_slot := make_time(v_h, 0, 0);

        if c.pausa_inicio is not null and c.pausa_fim is not null
           and v_slot >= c.pausa_inicio and v_slot < c.pausa_fim then
            continue;
        end if;

        v_motivo := null;
        if not (extract(isodow from p_data)::smallint = any (c.dias_uteis)) then
            v_motivo := 'FECHADO';
        elsif exists (select 1 from public.recebimento_bloqueio b where b.data = p_data) then
            v_motivo := 'BLOQUEADO';
        elsif (p_data + v_slot) < v_minimo then
            v_motivo := case when p_portal then 'ANTECEDENCIA' else 'PASSADO' end;
        elsif not public.recebimento_tem_vaga(p_data, v_slot, v_dur) then
            v_motivo := 'LOTADO';
        end if;

        hora       := v_slot;
        disponivel := v_motivo is null;
        motivo     := v_motivo;
        return next;
    end loop;
end;
$fn$;

create or replace function public.recebimento_criar(
    p_dados jsonb,
    p_fuso  text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    c               public.recebimento_config%rowtype;
    v_tipo          public.recebimento_tipo_veiculo%rowtype;
    v_forn          public.recebimento_fornecedor%rowtype;
    v_fornecedor_id bigint := public.recebimento_fornecedor_atual();
    v_origem        text;
    v_agora         timestamp := now() at time zone p_fuso;
    v_data          date;
    v_hora          time;
    v_volumes       int;
    v_ja_chegou     boolean := coalesce((p_dados ->> 'ja_chegou')::boolean, false);
    v_carro_proprio boolean := coalesce((p_dados ->> 'carro_proprio')::boolean, false);
    v_nome          text;
    v_transp        text;
    v_transp_cnpj   text;
    v_motorista     text;
    v_telefone      text;
    v_placa         text;
    v_pedido        text;
    v_nf            text;
    v_ajudantes     int;
    v_status        text := 'AGENDADO';
    v_slot          record;
    v_protocolo     text;
    v_tentativa     int := 0;
    v_id            bigint;
    v_login         text := public.recebimento_login_atual();
begin
    if v_fornecedor_id is not null then
        v_origem := 'PORTAL';
        select * into v_forn from public.recebimento_fornecedor where id = v_fornecedor_id;
    elsif public.has_department('recebimento') or public.has_department('portaria')
          or public.has_department('agendamento') then
        v_origem := 'MANUAL';
        if nullif(p_dados ->> 'fornecedor_id', '') is not null then
            select * into v_forn
              from public.recebimento_fornecedor
             where id = (p_dados ->> 'fornecedor_id')::bigint;
        end if;
    else
        raise exception 'Sem permissão para agendar recebimento'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;

    select * into v_tipo
      from public.recebimento_tipo_veiculo
     where id = nullif(p_dados ->> 'tipo_veiculo_id', '')::smallint and ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo para continuar.' using errcode = 'check_violation';
    end if;

    v_volumes := nullif(p_dados ->> 'volumes', '')::int;
    if v_volumes is null or v_volumes < 1 then
        raise exception 'Informe a quantidade de volumes.' using errcode = 'check_violation';
    end if;

    v_nome        := coalesce(v_forn.razao_social,
                              nullif(upper(btrim(coalesce(p_dados ->> 'fornecedor_nome', ''))), ''));
    v_transp      := nullif(upper(btrim(coalesce(p_dados ->> 'transportadora_nome', ''))), '');
    v_transp_cnpj := nullif(regexp_replace(coalesce(p_dados ->> 'transportadora_cnpj', ''), '\D', '', 'g'), '');
    v_motorista   := nullif(upper(btrim(coalesce(p_dados ->> 'motorista_nome', ''))), '');
    v_telefone    := nullif(btrim(coalesce(p_dados ->> 'motorista_telefone', '')), '');
    v_placa       := nullif(upper(btrim(coalesce(p_dados ->> 'placa', ''))), '');
    v_pedido      := nullif(upper(btrim(coalesce(p_dados ->> 'numero_pedido', ''))), '');
    v_nf          := nullif(upper(btrim(coalesce(p_dados ->> 'nota_fiscal', ''))), '');

    if v_nome is null then
        raise exception 'Informe a empresa (fornecedor).' using errcode = 'check_violation';
    end if;

    -- 6.10: carro proprio dispensa e limpa a transportadora
    if v_carro_proprio then
        v_transp := null;
        v_transp_cnpj := null;
    elsif v_transp is null then
        raise exception 'Informe a transportadora ou marque carro próprio.'
            using errcode = 'check_violation';
    end if;

    -- 9.2: no portal tudo e obrigatorio; no manual so o essencial (9.3)
    if v_origem = 'PORTAL' then
        if not v_carro_proprio and v_transp_cnpj is null then
            raise exception 'Informe o CNPJ da transportadora.' using errcode = 'check_violation';
        end if;
        if v_motorista is null or v_telefone is null then
            raise exception 'Informe o motorista e o telefone.' using errcode = 'check_violation';
        end if;
        if v_placa is null then
            raise exception 'Informe a placa do veículo.' using errcode = 'check_violation';
        end if;
        if v_pedido is null or v_nf is null then
            raise exception 'Informe o número do pedido e a nota fiscal.'
                using errcode = 'check_violation';
        end if;
        if not coalesce((p_dados ->> 'aceite')::boolean, false) then
            raise exception 'Confirme os itens de segurança e pontualidade para prosseguir.'
                using errcode = 'check_violation';
        end if;
    end if;

    if v_origem = 'MANUAL' and v_ja_chegou then
        v_data   := v_agora::date;
        v_hora   := make_time(extract(hour from v_agora)::int, 0, 0);
        v_status := 'PATIO';
    else
        v_data := nullif(p_dados ->> 'data', '')::date;
        v_hora := nullif(p_dados ->> 'hora', '')::time;
        if v_data is null or v_hora is null then
            raise exception 'Selecione uma data e um horário disponível.'
                using errcode = 'check_violation';
        end if;

        perform pg_advisory_xact_lock(hashtext('recebimento:' || v_data::text));

        select s.disponivel, s.motivo into v_slot
          from public.recebimento_slots(v_data, v_tipo.id, v_origem = 'PORTAL', p_fuso) s
         where s.hora = v_hora;

        if not found then
            raise exception 'Horário fora da grade de recebimento.' using errcode = 'check_violation';
        end if;

        if not v_slot.disponivel then
            raise exception '%', case v_slot.motivo
                when 'LOTADO' then
                    'Não há vaga livre na doca nesse horário para esse veículo — todas as vagas '
                    || 'já estão ocupadas durante a janela de descarga. Escolha outro horário.'
                when 'ANTECEDENCIA' then
                    'O agendamento exige ' || c.antecedencia_horas
                    || ' h de antecedência. Escolha outro horário.'
                when 'PASSADO' then
                    'Esse horário já passou. Escolha outro horário ou marque que o veículo já chegou.'
                when 'BLOQUEADO' then
                    'Não há recebimento nessa data. Escolha outro dia.'
                else
                    'Não há recebimento nesse dia. Escolha um dia útil.'
            end using errcode = 'check_violation';
        end if;
    end if;

    v_ajudantes := public.recebimento_ajudantes(v_tipo.ajudantes, v_volumes);

    loop
        v_tentativa := v_tentativa + 1;
        v_protocolo := 'IMK-' || to_char(v_agora, 'YYYYMMDD') || '-'
                       || (1000 + floor(random() * 9000))::int::text;
        exit when not exists (
            select 1 from public.recebimento_agendamento a where a.protocolo = v_protocolo
        );
        if v_tentativa >= 50 then
            raise exception 'Não foi possível gerar o protocolo. Tente de novo.';
        end if;
    end loop;

    insert into public.recebimento_agendamento (
        protocolo, origem, fornecedor_id, fornecedor_nome, fornecedor_cnpj,
        carro_proprio, transportadora_nome, transportadora_cnpj,
        motorista_nome, motorista_telefone, placa,
        tipo_veiculo_id, veiculo, duracao_min, volumes, ajudantes,
        data, hora, status, numero_pedido, nota_fiscal,
        criado_por, criado_por_login, chegada_em
    ) values (
        v_protocolo, v_origem, v_forn.id, v_nome,
        coalesce(v_forn.cnpj,
                 nullif(regexp_replace(coalesce(p_dados ->> 'fornecedor_cnpj', ''), '\D', '', 'g'), '')),
        v_carro_proprio, v_transp, v_transp_cnpj,
        v_motorista, v_telefone, v_placa,
        v_tipo.id, v_tipo.nome, v_tipo.duracao_min, v_volumes, v_ajudantes,
        v_data, v_hora, v_status, v_pedido, v_nf,
        auth.uid(), v_login, case when v_status = 'PATIO' then now() end
    ) returning id into v_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (v_id, null, v_status, auth.uid(), v_login,
         case when v_status = 'PATIO' then 'MANUAL COM CHECK-IN IMEDIATO'
              else v_origem end);

    return jsonb_build_object(
        'id', v_id, 'protocolo', v_protocolo, 'data', v_data,
        'hora', to_char(v_hora, 'HH24:MI'), 'ajudantes', v_ajudantes, 'status', v_status);
end;
$fn$;

drop policy if exists recebimento_fornecedor_select on public.recebimento_fornecedor;
create policy recebimento_fornecedor_select on public.recebimento_fornecedor
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or (select public.has_department('agendamento'))
        or id = (select public.recebimento_fornecedor_atual())
    );

drop policy if exists recebimento_agendamento_select on public.recebimento_agendamento;
create policy recebimento_agendamento_select on public.recebimento_agendamento
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or fornecedor_id = (select public.recebimento_fornecedor_atual())
        or criado_por = (select auth.uid())
    );


-- ==================== ARQUIVO 23/32: 20261023002300_agendamento_painel.sql ====================

-- ============================================================================
-- 0023 - MODULO AGENDAMENTO = PAINEL ADMINISTRATIVO DO PROTOTIPO
--
-- O modulo Agendamento passou a ser o painel administrativo do prototipo
-- (admin/dashboard.html): Recebimento (Kanban), relatorios, Visitantes,
-- Controle de portaria, Fornecedores, Usuarios e Configuracoes, "com todos os
-- acessos". Duas mudancas no banco:
--
-- 1. O setor Agendamento vale o mesmo que o setor Recebimento em toda regra
--    da doca. Em vez de repetir os dois setores em cada funcao e policy, dois
--    helpers: recebimento_operador() e recebimento_admin(). As funcoes e
--    policies da 0021/0022 sao reescritas para usa-los - a regra de cada uma
--    nao muda, so quem conta como "recebimento".
--
-- 2. Agenda de visitas com o controle do prototipo (Visitantes e Controle de
--    portaria): veiculo, cor e saida na propria visita; entrada, saida e
--    reabrir por funcao; um horario so pode ter uma visita (6.11). O modulo
--    Portaria nao muda: a entrada pela portaria continua criando acesso, como
--    antes.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Quem conta como Recebimento
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_operador()
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select public.has_department('recebimento') or public.has_department('agendamento');
$fn$;

create or replace function public.recebimento_admin()
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select public.is_department_admin('recebimento') or public.is_department_admin('agendamento');
$fn$;

revoke execute on function public.recebimento_operador() from public, anon;
revoke execute on function public.recebimento_admin() from public, anon;
grant execute on function public.recebimento_operador() to authenticated;
grant execute on function public.recebimento_admin() to authenticated;

create or replace function public.recebimento_slots(
    p_data            date,
    p_tipo_veiculo_id smallint,
    p_portal          boolean default true,
    p_fuso            text default 'America/Sao_Paulo'
) returns table (hora time, disponivel boolean, motivo text)
language plpgsql stable security definer set search_path = public
as $fn$
declare
    c        public.recebimento_config%rowtype;
    v_dur    int;
    v_minimo timestamp;
    v_h      int;
    v_slot   time;
    v_motivo text;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.recebimento_operador()
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;
    select t.duracao_min into v_dur
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id and t.ativo;
    if v_dur is null then
        raise exception 'Selecione o tipo de veículo' using errcode = 'check_violation';
    end if;

    v_minimo := (now() at time zone p_fuso)
              + make_interval(hours => case when p_portal then c.antecedencia_horas else 0 end);

    for v_h in ceil(extract(epoch from c.horario_abertura) / 3600)::int
            .. floor(extract(epoch from c.horario_fechamento) / 3600)::int - 1
    loop
        v_slot := make_time(v_h, 0, 0);

        if c.pausa_inicio is not null and c.pausa_fim is not null
           and v_slot >= c.pausa_inicio and v_slot < c.pausa_fim then
            continue;
        end if;

        v_motivo := null;
        if not (extract(isodow from p_data)::smallint = any (c.dias_uteis)) then
            v_motivo := 'FECHADO';
        elsif exists (select 1 from public.recebimento_bloqueio b where b.data = p_data) then
            v_motivo := 'BLOQUEADO';
        elsif (p_data + v_slot) < v_minimo then
            v_motivo := case when p_portal then 'ANTECEDENCIA' else 'PASSADO' end;
        elsif not public.recebimento_tem_vaga(p_data, v_slot, v_dur) then
            v_motivo := 'LOTADO';
        end if;

        hora       := v_slot;
        disponivel := v_motivo is null;
        motivo     := v_motivo;
        return next;
    end loop;
end;
$fn$;

create or replace function public.recebimento_criar(
    p_dados jsonb,
    p_fuso  text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    c               public.recebimento_config%rowtype;
    v_tipo          public.recebimento_tipo_veiculo%rowtype;
    v_forn          public.recebimento_fornecedor%rowtype;
    v_fornecedor_id bigint := public.recebimento_fornecedor_atual();
    v_origem        text;
    v_agora         timestamp := now() at time zone p_fuso;
    v_data          date;
    v_hora          time;
    v_volumes       int;
    v_ja_chegou     boolean := coalesce((p_dados ->> 'ja_chegou')::boolean, false);
    v_carro_proprio boolean := coalesce((p_dados ->> 'carro_proprio')::boolean, false);
    v_nome          text;
    v_transp        text;
    v_transp_cnpj   text;
    v_motorista     text;
    v_telefone      text;
    v_placa         text;
    v_pedido        text;
    v_nf            text;
    v_ajudantes     int;
    v_status        text := 'AGENDADO';
    v_slot          record;
    v_protocolo     text;
    v_tentativa     int := 0;
    v_id            bigint;
    v_login         text := public.recebimento_login_atual();
begin
    if v_fornecedor_id is not null then
        v_origem := 'PORTAL';
        select * into v_forn from public.recebimento_fornecedor where id = v_fornecedor_id;
    elsif public.recebimento_operador() or public.has_department('portaria')
          or public.has_department('agendamento') then
        v_origem := 'MANUAL';
        if nullif(p_dados ->> 'fornecedor_id', '') is not null then
            select * into v_forn
              from public.recebimento_fornecedor
             where id = (p_dados ->> 'fornecedor_id')::bigint;
        end if;
    else
        raise exception 'Sem permissão para agendar recebimento'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;

    select * into v_tipo
      from public.recebimento_tipo_veiculo
     where id = nullif(p_dados ->> 'tipo_veiculo_id', '')::smallint and ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo para continuar.' using errcode = 'check_violation';
    end if;

    v_volumes := nullif(p_dados ->> 'volumes', '')::int;
    if v_volumes is null or v_volumes < 1 then
        raise exception 'Informe a quantidade de volumes.' using errcode = 'check_violation';
    end if;

    v_nome        := coalesce(v_forn.razao_social,
                              nullif(upper(btrim(coalesce(p_dados ->> 'fornecedor_nome', ''))), ''));
    v_transp      := nullif(upper(btrim(coalesce(p_dados ->> 'transportadora_nome', ''))), '');
    v_transp_cnpj := nullif(regexp_replace(coalesce(p_dados ->> 'transportadora_cnpj', ''), '\D', '', 'g'), '');
    v_motorista   := nullif(upper(btrim(coalesce(p_dados ->> 'motorista_nome', ''))), '');
    v_telefone    := nullif(btrim(coalesce(p_dados ->> 'motorista_telefone', '')), '');
    v_placa       := nullif(upper(btrim(coalesce(p_dados ->> 'placa', ''))), '');
    v_pedido      := nullif(upper(btrim(coalesce(p_dados ->> 'numero_pedido', ''))), '');
    v_nf          := nullif(upper(btrim(coalesce(p_dados ->> 'nota_fiscal', ''))), '');

    if v_nome is null then
        raise exception 'Informe a empresa (fornecedor).' using errcode = 'check_violation';
    end if;

    -- 6.10: carro proprio dispensa e limpa a transportadora
    if v_carro_proprio then
        v_transp := null;
        v_transp_cnpj := null;
    elsif v_transp is null then
        raise exception 'Informe a transportadora ou marque carro próprio.'
            using errcode = 'check_violation';
    end if;

    -- 9.2: no portal tudo e obrigatorio; no manual so o essencial (9.3)
    if v_origem = 'PORTAL' then
        if not v_carro_proprio and v_transp_cnpj is null then
            raise exception 'Informe o CNPJ da transportadora.' using errcode = 'check_violation';
        end if;
        if v_motorista is null or v_telefone is null then
            raise exception 'Informe o motorista e o telefone.' using errcode = 'check_violation';
        end if;
        if v_placa is null then
            raise exception 'Informe a placa do veículo.' using errcode = 'check_violation';
        end if;
        if v_pedido is null or v_nf is null then
            raise exception 'Informe o número do pedido e a nota fiscal.'
                using errcode = 'check_violation';
        end if;
        if not coalesce((p_dados ->> 'aceite')::boolean, false) then
            raise exception 'Confirme os itens de segurança e pontualidade para prosseguir.'
                using errcode = 'check_violation';
        end if;
    end if;

    if v_origem = 'MANUAL' and v_ja_chegou then
        v_data   := v_agora::date;
        v_hora   := make_time(extract(hour from v_agora)::int, 0, 0);
        v_status := 'PATIO';
    else
        v_data := nullif(p_dados ->> 'data', '')::date;
        v_hora := nullif(p_dados ->> 'hora', '')::time;
        if v_data is null or v_hora is null then
            raise exception 'Selecione uma data e um horário disponível.'
                using errcode = 'check_violation';
        end if;

        perform pg_advisory_xact_lock(hashtext('recebimento:' || v_data::text));

        select s.disponivel, s.motivo into v_slot
          from public.recebimento_slots(v_data, v_tipo.id, v_origem = 'PORTAL', p_fuso) s
         where s.hora = v_hora;

        if not found then
            raise exception 'Horário fora da grade de recebimento.' using errcode = 'check_violation';
        end if;

        if not v_slot.disponivel then
            raise exception '%', case v_slot.motivo
                when 'LOTADO' then
                    'Não há vaga livre na doca nesse horário para esse veículo — todas as vagas '
                    || 'já estão ocupadas durante a janela de descarga. Escolha outro horário.'
                when 'ANTECEDENCIA' then
                    'O agendamento exige ' || c.antecedencia_horas
                    || ' h de antecedência. Escolha outro horário.'
                when 'PASSADO' then
                    'Esse horário já passou. Escolha outro horário ou marque que o veículo já chegou.'
                when 'BLOQUEADO' then
                    'Não há recebimento nessa data. Escolha outro dia.'
                else
                    'Não há recebimento nesse dia. Escolha um dia útil.'
            end using errcode = 'check_violation';
        end if;
    end if;

    v_ajudantes := public.recebimento_ajudantes(v_tipo.ajudantes, v_volumes);

    loop
        v_tentativa := v_tentativa + 1;
        v_protocolo := 'IMK-' || to_char(v_agora, 'YYYYMMDD') || '-'
                       || (1000 + floor(random() * 9000))::int::text;
        exit when not exists (
            select 1 from public.recebimento_agendamento a where a.protocolo = v_protocolo
        );
        if v_tentativa >= 50 then
            raise exception 'Não foi possível gerar o protocolo. Tente de novo.';
        end if;
    end loop;

    insert into public.recebimento_agendamento (
        protocolo, origem, fornecedor_id, fornecedor_nome, fornecedor_cnpj,
        carro_proprio, transportadora_nome, transportadora_cnpj,
        motorista_nome, motorista_telefone, placa,
        tipo_veiculo_id, veiculo, duracao_min, volumes, ajudantes,
        data, hora, status, numero_pedido, nota_fiscal,
        criado_por, criado_por_login, chegada_em
    ) values (
        v_protocolo, v_origem, v_forn.id, v_nome,
        coalesce(v_forn.cnpj,
                 nullif(regexp_replace(coalesce(p_dados ->> 'fornecedor_cnpj', ''), '\D', '', 'g'), '')),
        v_carro_proprio, v_transp, v_transp_cnpj,
        v_motorista, v_telefone, v_placa,
        v_tipo.id, v_tipo.nome, v_tipo.duracao_min, v_volumes, v_ajudantes,
        v_data, v_hora, v_status, v_pedido, v_nf,
        auth.uid(), v_login, case when v_status = 'PATIO' then now() end
    ) returning id into v_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (v_id, null, v_status, auth.uid(), v_login,
         case when v_status = 'PATIO' then 'MANUAL COM CHECK-IN IMEDIATO'
              else v_origem end);

    return jsonb_build_object(
        'id', v_id, 'protocolo', v_protocolo, 'data', v_data,
        'hora', to_char(v_hora, 'HH24:MI'), 'ajudantes', v_ajudantes, 'status', v_status);
end;
$fn$;

create or replace function public.recebimento_mover(
    p_id         bigint,
    p_para       text,
    p_observacao text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_para  text := upper(btrim(coalesce(p_para, '')));
    v_admin boolean := public.recebimento_admin();
    v_receb boolean := public.recebimento_operador();
    v_port  boolean := public.has_department('portaria');
    v_ok    boolean := false;
    v_login text := public.recebimento_login_atual();
begin
    if v_para not in ('AGENDADO', 'PATIO', 'DESCARGA', 'CONCLUIDO') then
        raise exception 'Coluna de destino inválida' using errcode = 'check_violation';
    end if;

    select * into v from public.recebimento_agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento não encontrado' using errcode = 'no_data_found';
    end if;
    if v.status = 'CANCELADO' then
        raise exception 'Este agendamento foi cancelado' using errcode = 'check_violation';
    end if;
    if v.status = v_para then
        return jsonb_build_object('ok', true, 'status', v.status);
    end if;

    if v_admin then
        v_ok := true;
    else
        if v_port and ((v.status = 'AGENDADO' and v_para = 'PATIO')
                    or (v.status = 'PATIO' and v_para = 'AGENDADO')) then
            v_ok := true;
        end if;
        if v_receb and v.status in ('PATIO', 'DESCARGA', 'CONCLUIDO')
                   and v_para in ('PATIO', 'DESCARGA', 'CONCLUIDO') then
            v_ok := true;
        end if;
    end if;

    if not v_ok then
        raise exception 'Seu perfil não pode mover este cartão para essa coluna'
            using errcode = 'insufficient_privilege';
    end if;

    update public.recebimento_agendamento
       set status             = v_para,
           chegada_em         = case when v_para = 'AGENDADO' then null
                                     else coalesce(chegada_em, now()) end,
           inicio_descarga_em = case when v_para in ('AGENDADO', 'PATIO') then null
                                     else coalesce(inicio_descarga_em, now()) end,
           concluido_em       = case when v_para = 'CONCLUIDO' then now() end
     where id = p_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (p_id, v.status, v_para, auth.uid(), v_login,
         nullif(upper(btrim(coalesce(p_observacao, ''))), ''));

    return jsonb_build_object('ok', true, 'status', v_para);
end;
$fn$;

create or replace function public.recebimento_cancelar(
    p_id     bigint,
    p_motivo text default null
) returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_forn  bigint := public.recebimento_fornecedor_atual();
    v_admin boolean := public.recebimento_admin();
    v_login text := public.recebimento_login_atual();
    v_motivo text;
begin
    select * into v from public.recebimento_agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento não encontrado' using errcode = 'no_data_found';
    end if;
    if v.status = 'CANCELADO' then
        return;
    end if;

    if v_admin then
        v_motivo := coalesce(nullif(upper(btrim(coalesce(p_motivo, ''))), ''), 'CANCELADO PELA IMPAKTO');
    elsif v_forn is not null and v.fornecedor_id = v_forn and v.origem = 'PORTAL' then
        if v.status <> 'AGENDADO' then
            raise exception 'O veículo já chegou. Fale com o recebimento.'
                using errcode = 'check_violation';
        end if;
        v_motivo := coalesce(nullif(upper(btrim(coalesce(p_motivo, ''))), ''), 'CANCELADO PELO FORNECEDOR');
    else
        raise exception 'Sem permissão para cancelar este agendamento'
            using errcode = 'insufficient_privilege';
    end if;

    update public.recebimento_agendamento
       set status              = 'CANCELADO',
           motivo_cancelamento = v_motivo,
           cancelado_em        = now(),
           cancelado_por_login = v_login
     where id = p_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values (p_id, v.status, 'CANCELADO', auth.uid(), v_login, v_motivo);
end;
$fn$;

create or replace function public.recebimento_importar_fornecedores(p_linhas jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_novos int;
    v_total int;
begin
    if not public.recebimento_admin() then
        raise exception 'Somente o administrador importa fornecedores'
            using errcode = 'insufficient_privilege';
    end if;

    with dados as (
        select distinct on (btrim(x.codigo_erp))
               btrim(x.codigo_erp) as codigo_erp,
               upper(btrim(x.razao_social)) as razao_social,
               nullif(upper(btrim(coalesce(x.nome_fantasia, ''))), '') as nome_fantasia,
               nullif(regexp_replace(coalesce(x.cnpj, ''), '\D', '', 'g'), '') as cnpj,
               nullif(upper(btrim(coalesce(x.ie, ''))), '') as ie,
               nullif(upper(btrim(coalesce(x.cidade, ''))), '') as cidade,
               nullif(upper(btrim(coalesce(x.uf, ''))), '') as uf,
               nullif(upper(btrim(coalesce(x.ramo, ''))), '') as ramo,
               nullif(upper(btrim(coalesce(x.situacao_erp, ''))), '') as situacao_erp
          from jsonb_to_recordset(p_linhas) as x(
                   codigo_erp text, razao_social text, nome_fantasia text, cnpj text,
                   ie text, cidade text, uf text, ramo text, situacao_erp text)
         where nullif(btrim(coalesce(x.codigo_erp, '')), '') is not null
           and nullif(btrim(coalesce(x.razao_social, '')), '') is not null
    ), gravados as (
        insert into public.recebimento_fornecedor as f
            (codigo_erp, razao_social, nome_fantasia, cnpj, ie, cidade, uf, ramo,
             situacao_erp, importado_em)
        select d.codigo_erp, d.razao_social, d.nome_fantasia, d.cnpj, d.ie, d.cidade,
               d.uf, d.ramo, d.situacao_erp, now()
          from dados d
        on conflict (codigo_erp) do update
            set razao_social  = excluded.razao_social,
                nome_fantasia = excluded.nome_fantasia,
                cnpj          = excluded.cnpj,
                ie            = excluded.ie,
                cidade        = excluded.cidade,
                uf            = excluded.uf,
                ramo          = excluded.ramo,
                situacao_erp  = excluded.situacao_erp,
                importado_em  = excluded.importado_em
        returning (xmax = 0) as novo
    )
    select count(*) filter (where novo), count(*) into v_novos, v_total from gravados;

    return jsonb_build_object('novos', v_novos, 'atualizados', v_total - v_novos);
end;
$fn$;

drop policy if exists recebimento_config_update on public.recebimento_config;
create policy recebimento_config_update on public.recebimento_config
    for update to authenticated
    using ((select public.recebimento_admin()))
    with check ((select public.recebimento_admin()));

drop policy if exists recebimento_tipo_admin on public.recebimento_tipo_veiculo;
create policy recebimento_tipo_admin on public.recebimento_tipo_veiculo
    for all to authenticated
    using ((select public.recebimento_admin()))
    with check ((select public.recebimento_admin()));

drop policy if exists recebimento_bloqueio_admin on public.recebimento_bloqueio;
create policy recebimento_bloqueio_admin on public.recebimento_bloqueio
    for all to authenticated
    using ((select public.recebimento_admin()))
    with check ((select public.recebimento_admin()));

drop policy if exists recebimento_fornecedor_select on public.recebimento_fornecedor;
create policy recebimento_fornecedor_select on public.recebimento_fornecedor
    for select to authenticated
    using (
        (select public.recebimento_operador())
        or (select public.has_department('portaria'))
        or id = (select public.recebimento_fornecedor_atual())
    );

drop policy if exists recebimento_acesso_select on public.recebimento_fornecedor_acesso;
create policy recebimento_acesso_select on public.recebimento_fornecedor_acesso
    for select to authenticated
    using (
        user_id = (select auth.uid())
        or (select public.recebimento_admin())
    );

drop policy if exists recebimento_agendamento_select on public.recebimento_agendamento;
create policy recebimento_agendamento_select on public.recebimento_agendamento
    for select to authenticated
    using (
        (select public.recebimento_operador())
        or (select public.has_department('portaria'))
        or fornecedor_id = (select public.recebimento_fornecedor_atual())
        or criado_por = (select auth.uid())
    );

drop policy if exists recebimento_evento_select on public.recebimento_evento;
create policy recebimento_evento_select on public.recebimento_evento
    for select to authenticated
    using (
        (select public.recebimento_operador())
        or (select public.has_department('portaria'))
    );

-- ---------------------------------------------------------------------------
-- 2. Visitas: controle de entrada e saida do prototipo
-- ---------------------------------------------------------------------------
alter table public.agendamento add column if not exists veiculo  text;
alter table public.agendamento add column if not exists cor      text;
alter table public.agendamento add column if not exists saida_em timestamptz;

comment on column public.agendamento.saida_em is
    'Saida registrada no Controle de portaria do Agendamento. Entrada = chegada_em.';

-- 6.11: uma visita por horario na empresa inteira. SECURITY DEFINER: quem so
-- enxerga as proprias visitas tambem precisa saber se o horario e de outro.
create or replace function public.agendamento_horario_ocupado(
    p_inicio  timestamptz,
    p_ignorar bigint default null
) returns boolean
language sql stable security definer set search_path = public
as $fn$
    select exists (
        select 1 from public.agendamento a
         where a.previsto_em = p_inicio
           and a.situacao in ('AGENDADO', 'CHEGOU')
           and (p_ignorar is null or a.id <> p_ignorar)
    );
$fn$;

-- Entrada (ou so os dados da chegada, se ja entrou). O instante e sempre o
-- do clique, nunca digitado (6.11).
create or replace function public.agendamento_visita_entrada(
    p_id         bigint,
    p_documento  text default null,
    p_placa      text default null,
    p_veiculo    text default null,
    p_cor        text default null,
    p_observacao text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.agendamento%rowtype;
    v_login text;
begin
    if not public.has_department('agendamento') and not public.has_department('portaria') then
        raise exception 'Sem permissão para registrar a entrada' using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Visita não encontrada' using errcode = 'no_data_found';
    end if;
    if v.situacao in ('CANCELADO', 'NAO_COMPARECEU') then
        raise exception 'Esta visita foi cancelada' using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set visitante_documento = nullif(upper(btrim(coalesce(p_documento, ''))), ''),
           placa               = nullif(upper(btrim(coalesce(p_placa, ''))), ''),
           veiculo             = nullif(upper(btrim(coalesce(p_veiculo, ''))), ''),
           cor                 = nullif(upper(btrim(coalesce(p_cor, ''))), ''),
           observacao          = nullif(btrim(coalesce(p_observacao, '')), ''),
           situacao            = 'CHEGOU',
           chegada_em          = coalesce(chegada_em, now()),
           recebido_por_login  = coalesce(recebido_por_login, v_login)
     where id = p_id;

    if v.chegada_em is null then
        perform public.portaria_log('ACESSO', 'VISITA - ENTRADA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    end if;

    return jsonb_build_object('ok', true, 'entrou_agora', v.chegada_em is null);
end;
$fn$;

create or replace function public.agendamento_visita_saida(p_id bigint, p_reabrir boolean default false)
returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v public.agendamento%rowtype;
begin
    if not public.has_department('agendamento') and not public.has_department('portaria') then
        raise exception 'Sem permissão para registrar a saída' using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Visita não encontrada' using errcode = 'no_data_found';
    end if;
    if v.chegada_em is null then
        raise exception 'A entrada ainda não foi registrada' using errcode = 'check_violation';
    end if;

    if p_reabrir then
        -- corrige saida registrada por engano
        update public.agendamento set saida_em = null where id = p_id;
        perform public.portaria_log('ACESSO', 'VISITA - SAIDA DESFEITA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    else
        if v.saida_em is not null then
            return;
        end if;
        update public.agendamento set saida_em = now() where id = p_id;
        perform public.portaria_log('ACESSO', 'VISITA - SAIDA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    end if;
end;
$fn$;

revoke execute on function public.agendamento_horario_ocupado(timestamptz, bigint) from public, anon;
revoke execute on function public.agendamento_visita_entrada(bigint, text, text, text, text, text) from public, anon;
revoke execute on function public.agendamento_visita_saida(bigint, boolean) from public, anon;
grant execute on function public.agendamento_horario_ocupado(timestamptz, bigint) to authenticated;
grant execute on function public.agendamento_visita_entrada(bigint, text, text, text, text, text) to authenticated;
grant execute on function public.agendamento_visita_saida(bigint, boolean) to authenticated;


-- ==================== ARQUIVO 24/32: 20261023002400_visita_entrada_movimento.sql ====================

-- ============================================================================
-- 0024 - CONFIRMAR A ENTRADA DA VISITA JA LANCA NO MOVIMENTO
--
-- Pedido: na agenda, "registrar entrada" + "confirmar entrada" tem de dar a
-- entrada no Movimento da portaria (portaria_acesso), sempre.
--
-- Antes, a entrada direta (0011) so funcionava se a visita tivesse CPF; as
-- marcadas pela tela de Visitantes nao tem, e o porteiro era mandado ao
-- formulario completo. Agora o documento pode ser informado na hora:
--
--   * agendamento_registrar_entrada ganha p_documento (e aceita o setor
--     Agendamento, cujo Controle de portaria tambem usa a funcao). Como a
--     assinatura muda, a versao antiga e removida - senao ficariam duas.
--   * agendamento_visita_saida: visita com acesso tem a saida lancada no
--     proprio acesso (portaria_registrar_saida), e "reabrir" fica com a
--     portaria, que corrige saida no Movimento.
-- ============================================================================

drop function if exists public.agendamento_registrar_entrada(bigint, text, text);

create or replace function public.agendamento_registrar_entrada(
    p_id           bigint,
    p_placa        text default null,
    p_tipo_veiculo text default null,
    p_documento    text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v        public.agendamento%rowtype;
    v_doc    text;
    v_placa  text;
    v_tipo   text;
    v_acesso bigint;
    v_login  text;
begin
    if not public.has_department('portaria') and not public.has_department('agendamento') then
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

    -- o documento informado no portao vale mais que o do agendamento
    v_doc := coalesce(nullif(btrim(upper(coalesce(p_documento, ''))), ''), v.visitante_documento);
    if public.portaria_norm_documento(v_doc) = '' then
        return jsonb_build_object('ok', false, 'motivo', 'sem_documento');
    end if;
    v_placa := coalesce(nullif(btrim(upper(coalesce(p_placa, ''))), ''), v.placa);
    v_tipo  := coalesce(nullif(btrim(upper(coalesce(p_tipo_veiculo, ''))), ''), v.veiculo);

    v_acesso := public.portaria_registrar_entrada(jsonb_build_object(
        'nome',          v.visitante_nome,
        'documento',     v_doc,
        'celular',       coalesce(v.visitante_telefone, ''),
        'placa',         coalesce(v_placa, ''),
        'tipo_veiculo',  coalesce(v_tipo, ''),
        'empresa',       coalesce(v.empresa, ''),
        'prestador',     null,
        'agregado',      null,
        'acompanhantes', '[]'::jsonb
    ));

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao            = 'CHEGOU',
           chegada_em          = now(),
           acesso_id           = v_acesso,
           recebido_por_login  = v_login,
           visitante_documento = v_doc,
           placa               = v_placa,
           veiculo             = v_tipo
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

revoke execute on function public.agendamento_registrar_entrada(bigint, text, text, text) from public, anon;
grant execute on function public.agendamento_registrar_entrada(bigint, text, text, text) to authenticated;

create or replace function public.agendamento_visita_saida(p_id bigint, p_reabrir boolean default false)
returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v         public.agendamento%rowtype;
    v_saida   timestamptz;
begin
    if not public.has_department('agendamento') and not public.has_department('portaria') then
        raise exception 'Sem permissão para registrar a saída' using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Visita não encontrada' using errcode = 'no_data_found';
    end if;
    if v.chegada_em is null then
        raise exception 'A entrada ainda não foi registrada' using errcode = 'check_violation';
    end if;

    if p_reabrir then
        if v.acesso_id is not null then
            raise exception 'A saída está no Movimento da portaria — corrija por lá.'
                using errcode = 'check_violation';
        end if;
        -- corrige saida registrada por engano
        update public.agendamento set saida_em = null where id = p_id;
        perform public.portaria_log('ACESSO', 'VISITA - SAIDA DESFEITA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
        return;
    end if;

    if v.saida_em is not null then
        return;
    end if;

    if v.acesso_id is not null then
        -- a saida e do acesso: lanca no Movimento. Se a portaria ja tinha dado
        -- a saida la (conflito), vale a dela.
        perform public.portaria_registrar_saida(v.acesso_id);
        select a.saida_em into v_saida from public.portaria_acesso a where a.id = v.acesso_id;
        update public.agendamento set saida_em = coalesce(v_saida, now()) where id = p_id;
    else
        update public.agendamento set saida_em = now() where id = p_id;
        perform public.portaria_log('ACESSO', 'VISITA - SAIDA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    end if;
end;
$fn$;


-- ==================== ARQUIVO 25/32: 20261023002500_excluir_visita.sql ====================

-- ============================================================================
-- 0025 - EXCLUIR A VISITA NA AGENDA EXCLUI A ENTRADA NO MOVIMENTO
--
-- Pedido: excluir a visita na agenda tem de apagar junto a entrada que ela
-- lancou no Movimento da portaria (0024). Antes, so dava para excluir visita
-- que ainda nao tinha chegado; a que ja entrou deixava o registro no
-- Movimento, e la so o nivel 1 da portaria exclui.
--
-- A visita nao e apagada: vira CANCELADO com o motivo, como o "excluir" do
-- calendario ja fazia (o historico da agenda continua). O acesso SIM e
-- apagado, com a mesma trilha de portaria_excluir_acesso (0017): o registro
-- inteiro vai para a auditoria antes do DELETE.
--
-- Permissao:
--   * visita sem entrada no Movimento - quem agendou ou o nivel 1 do
--     Agendamento (a mesma regra da policy de UPDATE da 0007);
--   * visita com entrada no Movimento - nivel 1 do Agendamento ou da Portaria,
--     e com motivo: e exclusao de registro de movimento.
-- ============================================================================

create or replace function public.agendamento_excluir_visita(
    p_id     bigint,
    p_motivo text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v        public.agendamento%rowtype;
    a        public.portaria_acesso%rowtype;
    v_ajud   jsonb;
    v_motivo text := nullif(upper(btrim(coalesce(p_motivo, ''))), '');
    v_login  text;
    v_admin  boolean := public.is_department_admin('agendamento')
                        or public.is_department_admin('portaria');
begin
    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Visita não encontrada' using errcode = 'no_data_found';
    end if;
    if v.situacao = 'CANCELADO' then
        return jsonb_build_object('ok', true, 'acesso_excluido', false);
    end if;

    if v.acesso_id is not null then
        if not v_admin then
            raise exception 'A visita já entrou no Movimento: só o administrador exclui'
                using errcode = 'insufficient_privilege';
        end if;
        if v_motivo is null then
            raise exception 'Informe o motivo da exclusão' using errcode = 'check_violation';
        end if;
    elsif not (v_admin or v.criado_por = auth.uid()) then
        raise exception 'Só quem agendou ou o administrador exclui esta visita'
            using errcode = 'insufficient_privilege';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao            = 'CANCELADO',
           cancelado_em        = now(),
           cancelado_por_login = v_login,
           motivo_cancelamento = coalesce(v_motivo, 'EXCLUIDA NA AGENDA'),
           acesso_id           = null
     where id = p_id;

    if v.acesso_id is not null then
        select * into a from public.portaria_acesso where id = v.acesso_id for update;
        if found then
            select coalesce(jsonb_agg(to_jsonb(ac) order by ac.ordem), '[]'::jsonb)
              into v_ajud
              from public.portaria_acesso_acompanhante ac
             where ac.acesso_id = v.acesso_id;

            -- outro agendamento apontando para o mesmo acesso (nao deveria
            -- haver) perde o vinculo em vez de travar o DELETE
            update public.agendamento set acesso_id = null where acesso_id = v.acesso_id;
            delete from public.portaria_acesso where id = v.acesso_id;

            perform public.portaria_log(
                'VEICULO',
                'ACESSO EXCLUIDO',
                coalesce(nullif(a.placa_snapshot, ''), '(sem placa)'),
                a.nome_snapshot
                    || ' | entrada: ' || coalesce(to_char(a.entrada_em, 'DD/MM/YYYY HH24:MI'), '-')
                    || ' | motivo: ' || v_motivo
                    || ' | pela agenda (visita ' || p_id || ')',
                jsonb_build_object(
                    'acesso_id',      v.acesso_id,
                    'agendamento_id', p_id,
                    'motivo',         v_motivo,
                    'acesso',         to_jsonb(a),
                    'acompanhantes',  v_ajud)
            );
        end if;
    end if;

    perform public.portaria_log(
        'ACESSO', 'VISITA EXCLUIDA', v.visitante_nome,
        coalesce(v.empresa, '') || ' | motivo: ' || coalesce(v_motivo, 'EXCLUIDA NA AGENDA'),
        jsonb_build_object('agendamento_id', p_id, 'acesso_id', v.acesso_id));

    return jsonb_build_object('ok', true, 'acesso_excluido', v.acesso_id is not null);
end;
$fn$;

revoke execute on function public.agendamento_excluir_visita(bigint, text) from public, anon;
grant execute on function public.agendamento_excluir_visita(bigint, text) to authenticated;



-- ==================== ARQUIVO 26/32: 20261027002600_excluir_acesso_cancela_visita.sql ====================

-- ============================================================================
-- 0026 - EXCLUIR A ENTRADA NO MOVIMENTO EXCLUI A VISITA NA AGENDA
--
-- O caminho inverso da 0025. Pedido: excluir no Movimento da portaria a
-- entrada que veio do agendamento tem de tirar a visita da agenda tambem.
-- Antes a 0017 so soltava o vinculo e a visita ficava CHEGOU, sem acesso -
-- aparecendo no calendario, no Controle de portaria e no sino como se a
-- pessoa tivesse entrado.
--
-- A visita nao e apagada: vira CANCELADO com o motivo da exclusao, como no
-- "excluir" da agenda (0025), e some das listas. Cada visita cancelada grava
-- VISITA EXCLUIDA na auditoria, ao lado do ACESSO EXCLUIDO de sempre.
--
-- O resto e a 0017 sem mudanca: so o administrador da portaria, motivo
-- obrigatorio, registro inteiro na auditoria antes do DELETE.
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
    vis      record;
    v_ajud   jsonb;
    v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_login  text;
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

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    -- a visita que lancou esta entrada sai da agenda junto
    for vis in
        update public.agendamento
           set situacao            = 'CANCELADO',
               cancelado_em        = now(),
               cancelado_por_login = v_login,
               motivo_cancelamento = upper(v_motivo),
               acesso_id           = null
         where acesso_id = p_acesso_id
           and situacao <> 'CANCELADO'
        returning id, visitante_nome, empresa
    loop
        perform public.portaria_log(
            'ACESSO', 'VISITA EXCLUIDA', vis.visitante_nome,
            coalesce(vis.empresa, '') || ' | motivo: ' || v_motivo
                || ' | pelo Movimento (acesso ' || p_acesso_id || ')',
            jsonb_build_object('agendamento_id', vis.id, 'acesso_id', p_acesso_id));
    end loop;

    -- cancelada ja ha mais tempo e ainda apontando para o acesso: so o vinculo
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


-- ==================== ARQUIVO 27/32: 20261028002700_fornecedores_filtros.sql ====================

-- ============================================================================
-- 0027 - FILTROS PERSONALIZADOS NA PESQUISA DE FORNECEDORES
--
-- Pedido: pesquisar a base de fornecedores (Recebimento, Agendamento e
-- Administracao) por mais do que o texto livre e as abas de acesso. A busca
-- e paginada no banco, entao os filtros tambem precisam ser: filtrar so a
-- pagina que chegou na tela esconderia fornecedores das outras paginas.
--
-- recebimento_fornecedores ganha, todos opcionais (null = sem filtro):
--   p_uf, p_ramo, p_situacao  - igualdade com o que veio do ERP;
--   p_cidade                  - parte do nome;
--   p_email                   - COM / SEM e-mail de contato;
--   p_uso                     - NUNCA entrou no portal, entrou nos ultimos
--                               7D / 30D, ou PARADO30 (ultimo acesso ha mais
--                               de 30 dias);
--   p_ordem                   - NOME (padrao), CODIGO, CIDADE, ULTIMO_ACESSO,
--                               ENVIO.
-- p_filtro aceita tambem DESATIVADOS (tem acesso, mas desligado).
--
-- A assinatura antiga e removida antes: com create or replace sobrariam duas
-- funcoes de mesmo nome e a chamada por nome do PostgREST ficaria ambigua.
-- Quem chama so com os quatro parametros antigos (o codigo ja em producao)
-- continua funcionando, porque os novos tem default.
--
-- recebimento_fornecedores_opcoes devolve os valores distintos de UF, ramo e
-- situacao para as listas da tela.
-- ============================================================================

drop function if exists public.recebimento_fornecedores(text, text, int, int);

create or replace function public.recebimento_fornecedores(
    p_busca    text default null,
    p_filtro   text default 'TODOS',
    p_limite   int  default 25,
    p_offset   int  default 0,
    p_uf       text default null,
    p_cidade   text default null,
    p_ramo     text default null,
    p_situacao text default null,
    p_email    text default null,
    p_uso      text default null,
    p_ordem    text default 'NOME'
) returns table (
    id                bigint,
    codigo_erp        text,
    razao_social      text,
    nome_fantasia     text,
    cnpj              text,
    ie                text,
    cidade            text,
    uf                text,
    ramo              text,
    situacao_erp      text,
    com_acesso        boolean,
    acesso_ativo      boolean,
    email_contato     text,
    enviado_em        timestamptz,
    enviado_por_login text,
    ultimo_acesso_em  timestamptz,
    total             bigint
)
language sql stable set search_path = public
as $fn$
    with termo as (
        select nullif(btrim(coalesce(p_busca, '')), '') as t,
               nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '') as digitos,
               nullif(upper(btrim(coalesce(p_uf, ''))), '') as uf,
               nullif(btrim(coalesce(p_cidade, '')), '') as cidade,
               nullif(upper(btrim(coalesce(p_ramo, ''))), '') as ramo,
               nullif(upper(btrim(coalesce(p_situacao, ''))), '') as situacao,
               upper(coalesce(p_email, '')) as email,
               upper(coalesce(p_uso, '')) as uso,
               upper(coalesce(p_ordem, 'NOME')) as ordem
    )
    select f.id, f.codigo_erp, f.razao_social, f.nome_fantasia, f.cnpj, f.ie,
           f.cidade, f.uf, f.ramo, f.situacao_erp,
           a.user_id is not null, coalesce(a.ativo, false), a.email_contato,
           a.enviado_em, a.enviado_por_login, a.ultimo_acesso_em,
           count(*) over ()
      from public.recebimento_fornecedor f
      left join public.recebimento_fornecedor_acesso a on a.fornecedor_id = f.id
     cross join termo
     where (termo.t is null
            or f.razao_social ilike '%' || termo.t || '%'
            or f.nome_fantasia ilike '%' || termo.t || '%'
            or f.cidade ilike '%' || termo.t || '%'
            or f.codigo_erp = termo.t
            or (termo.digitos is not null and length(termo.digitos) >= 4
                and f.cnpj like '%' || termo.digitos || '%'))
       and case upper(coalesce(p_filtro, 'TODOS'))
               when 'PENDENTES' then a.user_id is null
               when 'COM_ACESSO' then a.user_id is not null
               when 'DESATIVADOS' then a.user_id is not null and not a.ativo
               else true
           end
       and (termo.uf is null or upper(f.uf) = termo.uf)
       and (termo.cidade is null or f.cidade ilike '%' || termo.cidade || '%')
       and (termo.ramo is null or upper(f.ramo) = termo.ramo)
       and (termo.situacao is null or upper(f.situacao_erp) = termo.situacao)
       and case termo.email
               when 'COM' then coalesce(btrim(a.email_contato), '') <> ''
               when 'SEM' then coalesce(btrim(a.email_contato), '') = ''
               else true
           end
       and case termo.uso
               when 'NUNCA' then a.user_id is not null and a.ultimo_acesso_em is null
               when '7D' then a.ultimo_acesso_em >= now() - interval '7 days'
               when '30D' then a.ultimo_acesso_em >= now() - interval '30 days'
               when 'PARADO30' then a.ultimo_acesso_em < now() - interval '30 days'
               else true
           end
     order by
           -- codigo do ERP e numerico guardado como texto: sem o lpad, 10 vem antes de 9
           case when termo.ordem = 'CODIGO' then lpad(f.codigo_erp, 20, '0') end,
           case when termo.ordem = 'CIDADE' then f.cidade end nulls last,
           case when termo.ordem = 'ULTIMO_ACESSO' then a.ultimo_acesso_em end desc nulls last,
           case when termo.ordem = 'ENVIO' then a.enviado_em end desc nulls last,
           f.razao_social
     limit greatest(least(p_limite, 200), 1)
    offset greatest(p_offset, 0);
$fn$;

create or replace function public.recebimento_fornecedores_opcoes()
returns jsonb
language sql stable set search_path = public
as $fn$
    select jsonb_build_object(
        'ufs', coalesce((select jsonb_agg(distinct upper(f.uf) order by upper(f.uf))
                           from public.recebimento_fornecedor f
                          where nullif(btrim(f.uf), '') is not null), '[]'::jsonb),
        'ramos', coalesce((select jsonb_agg(distinct upper(f.ramo) order by upper(f.ramo))
                             from public.recebimento_fornecedor f
                            where nullif(btrim(f.ramo), '') is not null), '[]'::jsonb),
        'situacoes', coalesce((select jsonb_agg(distinct upper(f.situacao_erp) order by upper(f.situacao_erp))
                                 from public.recebimento_fornecedor f
                                where nullif(btrim(f.situacao_erp), '') is not null), '[]'::jsonb)
    );
$fn$;

revoke execute on function public.recebimento_fornecedores(text, text, int, int, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.recebimento_fornecedores(text, text, int, int, text, text, text, text, text, text, text) to authenticated;
revoke execute on function public.recebimento_fornecedores_opcoes() from public, anon;
grant execute on function public.recebimento_fornecedores_opcoes() to authenticated;


-- ==================== ARQUIVO 28/32: 20261030002800_recebimento_checkin_portaria.sql ====================

-- ============================================================================
-- 0028 - ENTRADA NA PORTARIA FAZ O CHECK-IN DO RECEBIMENTO PELA PLACA
--
-- Pedido: quando o veiculo da entrada na portaria, o cartao do recebimento
-- tem de ir sozinho para "Aguardando no patio". Antes o porteiro registrava a
-- entrada no modulo Portaria e depois repetia o check-in no quadro.
--
-- Gatilho em portaria_acesso, e nao uma linha a mais em
-- portaria_registrar_entrada: toda entrada passa por ali, inclusive a que vem
-- da agenda de visitas (agendamento_registrar_entrada).
--
-- Regra do casamento:
--   * placa igual, comparada so por letras e numeros (a mascara da portaria
--     e a digitacao do fornecedor nao precisam bater no hifen), e completa;
--   * agendamento do mesmo dia da entrada, no fuso da portaria;
--   * AGENDADO, ou o "nao compareceu" do dia (0023/D-03): o caminhao que chega
--     depois da tolerancia chegou de fato, e o cartao volta para o patio;
--   * mais de um no dia: o AGENDADO de horario mais proximo da entrada.
--
-- Operacao de apoio nao derruba a do portao (CLAUDE.md): qualquer erro aqui
-- vira WARNING e a entrada segue gravada.
--
-- O acesso fica em recebimento_agendamento.acesso_id, como agendamento.acesso_id
-- nas visitas. Excluir a entrada no Movimento (0017/0026) devolve a Agendado o
-- cartao que ainda esta no patio; se a descarga ja comecou, o caminhao esta
-- la de fato e so o vinculo e solto.
-- ============================================================================

alter table public.recebimento_agendamento
    add column if not exists acesso_id bigint
        references public.portaria_acesso(id) on delete set null;

create index if not exists ix_recebimento_agendamento_acesso
    on public.recebimento_agendamento (acesso_id) where acesso_id is not null;

-- ---------------------------------------------------------------------------
-- Entrada -> check-in
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_checkin_pela_portaria()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
    -- gatilho nao recebe o fuso da aplicacao; e o mesmo default das demais
    -- funcoes do recebimento (NEXT_PUBLIC_FUSO_PORTARIA)
    v_fuso  constant text := 'America/Sao_Paulo';
    v_placa text := regexp_replace(upper(coalesce(new.placa_snapshot, '')), '[^A-Z0-9]', '', 'g');
    v_dia   date;
    v_hora  time;
    v       record;
begin
    -- placa brasileira tem 7 caracteres (ABC1234 ou ABC1D23); "S/ PLACA" e
    -- placa pela metade nao casam com nada
    if length(v_placa) <> 7 or new.entrada_em is null then
        return null;
    end if;
    v_dia  := (new.entrada_em at time zone v_fuso)::date;
    v_hora := (new.entrada_em at time zone v_fuso)::time;

    begin
        select a.id, a.status, a.protocolo into v
          from public.recebimento_agendamento a
         where a.data = v_dia
           and regexp_replace(upper(coalesce(a.placa, '')), '[^A-Z0-9]', '', 'g') = v_placa
           and (a.status = 'AGENDADO'
                or (a.status = 'CANCELADO' and a.motivo_cancelamento = 'NAO COMPARECEU'))
         order by (a.status = 'AGENDADO') desc,
                  abs(extract(epoch from (a.hora - v_hora)))
         limit 1
         for update;

        if not found then
            return null;
        end if;

        update public.recebimento_agendamento
           set status              = 'PATIO',
               chegada_em          = new.entrada_em,
               acesso_id           = new.id,
               motivo_cancelamento = null,
               cancelado_em        = null,
               cancelado_por_login = null
         where id = v.id;

        insert into public.recebimento_evento
            (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
        values
            (v.id, v.status, 'PATIO', new.usuario_entrada_id, new.usuario_entrada_login,
             'CHECK-IN PELA ENTRADA NA PORTARIA (ACESSO ' || new.id || ', PLACA '
                 || new.placa_snapshot || ')');
    exception when others then
        raise warning '[recebimento] check-in pela portaria falhou (acesso %): %', new.id, sqlerrm;
    end;

    return null;
end;
$fn$;

drop trigger if exists trg_portaria_acesso_checkin_recebimento on public.portaria_acesso;
create trigger trg_portaria_acesso_checkin_recebimento
    after insert on public.portaria_acesso
    for each row execute function public.recebimento_checkin_pela_portaria();

-- ---------------------------------------------------------------------------
-- Entrada excluida -> desfaz o check-in que ela fez
--
-- BEFORE DELETE: no AFTER, o "on delete set null" da FK ja teria apagado o
-- vinculo e nao haveria como achar o cartao.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_desfazer_checkin_da_portaria()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
    v_login text;
    v       record;
begin
    begin
        select p.login into v_login from public.profiles p where p.id = auth.uid();

        for v in
            update public.recebimento_agendamento
               set status     = 'AGENDADO',
                   chegada_em = null,
                   acesso_id  = null
             where acesso_id = old.id
               and status = 'PATIO'
            returning id
        loop
            insert into public.recebimento_evento
                (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
            values
                (v.id, 'PATIO', 'AGENDADO', auth.uid(), v_login,
                 'ENTRADA EXCLUIDA NA PORTARIA (ACESSO ' || old.id || ')');
        end loop;

        update public.recebimento_agendamento set acesso_id = null where acesso_id = old.id;
    exception when others then
        raise warning '[recebimento] desfazer check-in falhou (acesso %): %', old.id, sqlerrm;
    end;

    return old;
end;
$fn$;

drop trigger if exists trg_portaria_acesso_desfaz_checkin on public.portaria_acesso;
create trigger trg_portaria_acesso_desfaz_checkin
    before delete on public.portaria_acesso
    for each row execute function public.recebimento_desfazer_checkin_da_portaria();

-- so os gatilhos chamam; ninguem executa direto
revoke execute on function public.recebimento_checkin_pela_portaria() from public, anon, authenticated;
revoke execute on function public.recebimento_desfazer_checkin_da_portaria() from public, anon, authenticated;


-- ==================== ARQUIVO 29/32: 20261030002900_recebimento_conclui_saida_portaria.sql ====================

-- ============================================================================
-- 0029 - CONCLUIR NO RECEBIMENTO DA A SAIDA NA PORTARIA
--
-- Pedido: assim que a entrega e concluida no quadro do recebimento, a saida do
-- veiculo tem de ficar registrada na portaria. O caminho inverso da 0028 (a
-- entrada na portaria faz o check-in).
--
-- Qual acesso: o que fez o check-in (recebimento_agendamento.acesso_id, 0028).
-- Cartao sem vinculo - check-in feito a mao no quadro - procura a entrada
-- ainda aberta da mesma placa (placa completa, so letras e numeros), desde a
-- vespera do dia agendado: o caminhao que dormiu no patio tambem sai. Achou,
-- o vinculo e gravado.
--
-- A saida e gravada aqui, e nao por portaria_registrar_saida: aquela roda com
-- a permissao de quem chama (RLS da portaria), e quem conclui e a equipe do
-- recebimento, que nao precisa ter o setor Portaria. A auditoria e a mesma:
-- portaria_log com "SAIDA REGISTRADA" e o motivo no detalhe. Acesso que ja tem
-- saida nao e tocado.
--
-- Voltar o cartao de Concluido (o recebimento pode, D-08) desfaz a saida se
-- ela foi esta: saida_em igual ao concluido_em antigo. Saida dada pelo
-- porteiro fica como esta.
--
-- Falha aqui vira WARNING e o cartao conclui do mesmo jeito: o porteiro ainda
-- da a saida pelo botao.
-- ============================================================================

create or replace function public.recebimento_saida_na_portaria()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
    v_fuso   constant text := 'America/Sao_Paulo';
    v_placa  text := regexp_replace(upper(coalesce(new.placa, '')), '[^A-Z0-9]', '', 'g');
    v_login  text;
    v_acesso public.portaria_acesso%rowtype;
begin
    begin
        select p.login into v_login from public.profiles p where p.id = auth.uid();

        -- concluiu: da a saida -------------------------------------------------
        if new.status = 'CONCLUIDO' then
            if new.acesso_id is not null then
                select * into v_acesso from public.portaria_acesso
                 where id = new.acesso_id and saida_em is null
                 for update;
            elsif length(v_placa) = 7 then
                select * into v_acesso from public.portaria_acesso a
                 where a.saida_em is null
                   and regexp_replace(upper(coalesce(a.placa_snapshot, '')), '[^A-Z0-9]', '', 'g') = v_placa
                   and a.entrada_em >= ((new.data - 1)::timestamp at time zone v_fuso)
                   and a.entrada_em <= coalesce(new.concluido_em, now())
                 order by a.entrada_em desc
                 limit 1
                 for update;
            end if;

            if v_acesso.id is null then
                return null;
            end if;

            update public.portaria_acesso
               set saida_em            = greatest(coalesce(new.concluido_em, now()), v_acesso.entrada_em),
                   usuario_saida_id    = auth.uid(),
                   usuario_saida_login = v_login
             where id = v_acesso.id;

            if new.acesso_id is null then
                update public.recebimento_agendamento set acesso_id = v_acesso.id where id = new.id;
            end if;

            perform public.portaria_log(
                'VEICULO', 'SAIDA REGISTRADA',
                coalesce(nullif(v_acesso.placa_snapshot, ''), '(sem placa)'),
                v_acesso.nome_snapshot || ' | entrega concluida no recebimento (' || new.protocolo || ')',
                jsonb_build_object('acesso_id', v_acesso.id, 'recebimento_id', new.id,
                                   'protocolo', new.protocolo, 'automatica', true));

        -- voltou de Concluido: desfaz a saida que a conclusao deu ----------------
        elsif old.status = 'CONCLUIDO' and new.acesso_id is not null and old.concluido_em is not null then
            select * into v_acesso from public.portaria_acesso
             where id = new.acesso_id
               and saida_em is not null
               -- o mesmo valor que a conclusao gravou (o greatest acima)
               and saida_em = greatest(old.concluido_em, entrada_em)
             for update;

            if v_acesso.id is null then
                return null;
            end if;

            update public.portaria_acesso
               set saida_em            = null,
                   usuario_saida_id    = null,
                   usuario_saida_login = null
             where id = v_acesso.id;

            perform public.portaria_log(
                'VEICULO', 'SAIDA DESFEITA',
                coalesce(nullif(v_acesso.placa_snapshot, ''), '(sem placa)'),
                v_acesso.nome_snapshot || ' | entrega ' || new.protocolo
                    || ' voltou de Concluido no recebimento | saida anterior: '
                    || to_char(v_acesso.saida_em at time zone v_fuso, 'DD/MM/YYYY HH24:MI:SS'),
                jsonb_build_object('acesso_id', v_acesso.id, 'recebimento_id', new.id,
                                   'protocolo', new.protocolo, 'saida_anterior', v_acesso.saida_em,
                                   'automatica', true));
        end if;
    exception when others then
        raise warning '[recebimento] saida na portaria falhou (agendamento %): %', new.id, sqlerrm;
    end;

    return null;
end;
$fn$;

drop trigger if exists trg_recebimento_saida_portaria on public.recebimento_agendamento;
create trigger trg_recebimento_saida_portaria
    after update of status on public.recebimento_agendamento
    for each row
    when (new.status is distinct from old.status
          and (new.status = 'CONCLUIDO' or old.status = 'CONCLUIDO'))
    execute function public.recebimento_saida_na_portaria();

-- so o gatilho chama; ninguem executa direto
revoke execute on function public.recebimento_saida_na_portaria() from public, anon, authenticated;



-- ==================== ARQUIVO 30/32: 20261104003000_recebimento_limite_veiculo_portal.sql ====================

-- ============================================================================
-- 0030 - LIMITE DIARIO E HORARIO FIXO POR VEICULO NO PORTAL DO FORNECEDOR
--
-- Pedido: no portal do fornecedor, no maximo 3 carretas por dia, e carreta so
-- as 09:00. Em vez de amarrar ao nome "CARRETA", a regra vira parametro do
-- tipo de veiculo, como a duracao e os ajudantes (configuravel na tela):
--
--   limite_diario_portal - quantos agendamentos desse veiculo cabem no dia
--                          (nulo = sem limite);
--   hora_portal          - unico horario oferecido a esse veiculo
--                          (nulo = toda a grade).
--
-- So o portal obedece (origem PORTAL). O agendamento manual da casa continua
-- livre - e quem decide encaixar uma carreta a mais. Mas o manual CONTA no
-- limite: o limite e de carretas no dia, nao de carretas vindas do portal.
-- Cancelado nao conta; concluido conta (o limite e diario, nao simultaneo).
--
-- Reescreve recebimento_slots e recebimento_criar a partir da versao da 0023.
-- A trava por data de recebimento_criar (D-06) ja cobre a contagem: dois
-- fornecedores nao levam a mesma ultima carreta do dia.
-- Ver docs/DECISOES.md secao 26.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Colunas. A carga da CARRETA so acontece quando a coluna nasce: reaplicar o
-- script nao desfaz o que o administrador mudou na tela.
-- ---------------------------------------------------------------------------
do $do$
begin
    if not exists (
        select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'recebimento_tipo_veiculo'
           and column_name = 'limite_diario_portal'
    ) then
        alter table public.recebimento_tipo_veiculo
            add column limite_diario_portal int,
            add column hora_portal time;

        update public.recebimento_tipo_veiculo
           set limite_diario_portal = 3,
               hora_portal          = '09:00'
         where nome = 'CARRETA';
    end if;
end;
$do$;

alter table public.recebimento_tipo_veiculo
    drop constraint if exists ck_recebimento_tipo_limite_portal;
alter table public.recebimento_tipo_veiculo
    add constraint ck_recebimento_tipo_limite_portal
    check (limite_diario_portal is null or limite_diario_portal > 0);

-- a grade e de hora em hora: um horario quebrado nunca bateria com um slot
alter table public.recebimento_tipo_veiculo
    drop constraint if exists ck_recebimento_tipo_hora_portal;
alter table public.recebimento_tipo_veiculo
    add constraint ck_recebimento_tipo_hora_portal
    check (hora_portal is null
           or (extract(minute from hora_portal) = 0 and extract(second from hora_portal) = 0));

comment on column public.recebimento_tipo_veiculo.limite_diario_portal is
    'Maximo de agendamentos desse veiculo por dia aceito pelo portal (conta tambem os manuais). Nulo = sem limite.';
comment on column public.recebimento_tipo_veiculo.hora_portal is
    'Unico horario oferecido a esse veiculo no portal. Nulo = toda a grade.';

-- ---------------------------------------------------------------------------
-- Grade. No portal: o veiculo com horario fixo so ve esse horario, e o dia
-- que ja tem o limite de agendamentos desse veiculo aparece como LIMITE.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_slots(
    p_data            date,
    p_tipo_veiculo_id smallint,
    p_portal          boolean default true,
    p_fuso            text default 'America/Sao_Paulo'
) returns table (hora time, disponivel boolean, motivo text)
language plpgsql stable security definer set search_path = public
as $fn$
declare
    c        public.recebimento_config%rowtype;
    v_tipo   public.recebimento_tipo_veiculo%rowtype;
    v_minimo timestamp;
    v_h      int;
    v_slot   time;
    v_motivo text;
    v_no_dia int := 0;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.recebimento_operador()
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;
    select * into v_tipo
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id and t.ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo' using errcode = 'check_violation';
    end if;

    -- uma contagem so por chamada: o limite e do dia, igual para todo slot
    if p_portal and v_tipo.limite_diario_portal is not null then
        select count(*) into v_no_dia
          from public.recebimento_agendamento a
         where a.data = p_data
           and a.tipo_veiculo_id = v_tipo.id
           and a.status <> 'CANCELADO';
    end if;

    v_minimo := (now() at time zone p_fuso)
              + make_interval(hours => case when p_portal then c.antecedencia_horas else 0 end);

    for v_h in ceil(extract(epoch from c.horario_abertura) / 3600)::int
            .. floor(extract(epoch from c.horario_fechamento) / 3600)::int - 1
    loop
        v_slot := make_time(v_h, 0, 0);

        if c.pausa_inicio is not null and c.pausa_fim is not null
           and v_slot >= c.pausa_inicio and v_slot < c.pausa_fim then
            continue;
        end if;

        -- horario fixo do veiculo: os outros nem aparecem para o fornecedor
        if p_portal and v_tipo.hora_portal is not null and v_slot <> v_tipo.hora_portal then
            continue;
        end if;

        v_motivo := null;
        if not (extract(isodow from p_data)::smallint = any (c.dias_uteis)) then
            v_motivo := 'FECHADO';
        elsif exists (select 1 from public.recebimento_bloqueio b where b.data = p_data) then
            v_motivo := 'BLOQUEADO';
        elsif (p_data + v_slot) < v_minimo then
            v_motivo := case when p_portal then 'ANTECEDENCIA' else 'PASSADO' end;
        elsif p_portal and v_tipo.limite_diario_portal is not null
              and v_no_dia >= v_tipo.limite_diario_portal then
            v_motivo := 'LIMITE';
        elsif not public.recebimento_tem_vaga(p_data, v_slot, v_tipo.duracao_min) then
            v_motivo := 'LOTADO';
        end if;

        hora       := v_slot;
        disponivel := v_motivo is null;
        motivo     := v_motivo;
        return next;
    end loop;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Criar. Igual a 0023, mais o horario fixo e o limite do dia no portal.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_criar(
    p_dados jsonb,
    p_fuso  text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    c               public.recebimento_config%rowtype;
    v_tipo          public.recebimento_tipo_veiculo%rowtype;
    v_forn          public.recebimento_fornecedor%rowtype;
    v_fornecedor_id bigint := public.recebimento_fornecedor_atual();
    v_origem        text;
    v_agora         timestamp := now() at time zone p_fuso;
    v_data          date;
    v_hora          time;
    v_volumes       int;
    v_ja_chegou     boolean := coalesce((p_dados ->> 'ja_chegou')::boolean, false);
    v_carro_proprio boolean := coalesce((p_dados ->> 'carro_proprio')::boolean, false);
    v_nome          text;
    v_transp        text;
    v_transp_cnpj   text;
    v_motorista     text;
    v_telefone      text;
    v_placa         text;
    v_pedido        text;
    v_nf            text;
    v_ajudantes     int;
    v_status        text := 'AGENDADO';
    v_slot          record;
    v_protocolo     text;
    v_tentativa     int := 0;
    v_id            bigint;
    v_login         text := public.recebimento_login_atual();
begin
    if v_fornecedor_id is not null then
        v_origem := 'PORTAL';
        select * into v_forn from public.recebimento_fornecedor where id = v_fornecedor_id;
    elsif public.recebimento_operador() or public.has_department('portaria')
          or public.has_department('agendamento') then
        v_origem := 'MANUAL';
        if nullif(p_dados ->> 'fornecedor_id', '') is not null then
            select * into v_forn
              from public.recebimento_fornecedor
             where id = (p_dados ->> 'fornecedor_id')::bigint;
        end if;
    else
        raise exception 'Sem permissão para agendar recebimento'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;

    select * into v_tipo
      from public.recebimento_tipo_veiculo
     where id = nullif(p_dados ->> 'tipo_veiculo_id', '')::smallint and ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo para continuar.' using errcode = 'check_violation';
    end if;

    v_volumes := nullif(p_dados ->> 'volumes', '')::int;
    if v_volumes is null or v_volumes < 1 then
        raise exception 'Informe a quantidade de volumes.' using errcode = 'check_violation';
    end if;

    v_nome        := coalesce(v_forn.razao_social,
                              nullif(upper(btrim(coalesce(p_dados ->> 'fornecedor_nome', ''))), ''));
    v_transp      := nullif(upper(btrim(coalesce(p_dados ->> 'transportadora_nome', ''))), '');
    v_transp_cnpj := nullif(regexp_replace(coalesce(p_dados ->> 'transportadora_cnpj', ''), '\D', '', 'g'), '');
    v_motorista   := nullif(upper(btrim(coalesce(p_dados ->> 'motorista_nome', ''))), '');
    v_telefone    := nullif(btrim(coalesce(p_dados ->> 'motorista_telefone', '')), '');
    v_placa       := nullif(upper(btrim(coalesce(p_dados ->> 'placa', ''))), '');
    v_pedido      := nullif(upper(btrim(coalesce(p_dados ->> 'numero_pedido', ''))), '');
    v_nf          := nullif(upper(btrim(coalesce(p_dados ->> 'nota_fiscal', ''))), '');

    if v_nome is null then
        raise exception 'Informe a empresa (fornecedor).' using errcode = 'check_violation';
    end if;

    -- 6.10: carro proprio dispensa e limpa a transportadora
    if v_carro_proprio then
        v_transp := null;
        v_transp_cnpj := null;
    elsif v_transp is null then
        raise exception 'Informe a transportadora ou marque carro próprio.'
            using errcode = 'check_violation';
    end if;

    -- 9.2: no portal tudo e obrigatorio; no manual so o essencial (9.3)
    if v_origem = 'PORTAL' then
        if not v_carro_proprio and v_transp_cnpj is null then
            raise exception 'Informe o CNPJ da transportadora.' using errcode = 'check_violation';
        end if;
        if v_motorista is null or v_telefone is null then
            raise exception 'Informe o motorista e o telefone.' using errcode = 'check_violation';
        end if;
        if v_placa is null then
            raise exception 'Informe a placa do veículo.' using errcode = 'check_violation';
        end if;
        if v_pedido is null or v_nf is null then
            raise exception 'Informe o número do pedido e a nota fiscal.'
                using errcode = 'check_violation';
        end if;
        if not coalesce((p_dados ->> 'aceite')::boolean, false) then
            raise exception 'Confirme os itens de segurança e pontualidade para prosseguir.'
                using errcode = 'check_violation';
        end if;
    end if;

    if v_origem = 'MANUAL' and v_ja_chegou then
        v_data   := v_agora::date;
        v_hora   := make_time(extract(hour from v_agora)::int, 0, 0);
        v_status := 'PATIO';
    else
        v_data := nullif(p_dados ->> 'data', '')::date;
        v_hora := nullif(p_dados ->> 'hora', '')::time;
        if v_data is null or v_hora is null then
            raise exception 'Selecione uma data e um horário disponível.'
                using errcode = 'check_violation';
        end if;

        -- antes da grade: sem isto o fornecedor leria "fora da grade", que
        -- nao explica nada
        if v_origem = 'PORTAL' and v_tipo.hora_portal is not null
           and v_hora <> v_tipo.hora_portal then
            raise exception 'Pelo portal, % só pode ser agendada no horário das %.',
                v_tipo.nome, to_char(v_tipo.hora_portal, 'HH24:MI')
                using errcode = 'check_violation';
        end if;

        perform pg_advisory_xact_lock(hashtext('recebimento:' || v_data::text));

        select s.disponivel, s.motivo into v_slot
          from public.recebimento_slots(v_data, v_tipo.id, v_origem = 'PORTAL', p_fuso) s
         where s.hora = v_hora;

        if not found then
            raise exception 'Horário fora da grade de recebimento.' using errcode = 'check_violation';
        end if;

        if not v_slot.disponivel then
            raise exception '%', case v_slot.motivo
                when 'LOTADO' then
                    'Não há vaga livre na doca nesse horário para esse veículo — todas as vagas '
                    || 'já estão ocupadas durante a janela de descarga. Escolha outro horário.'
                when 'LIMITE' then
                    'As ' || v_tipo.limite_diario_portal || ' vagas diárias de ' || v_tipo.nome
                    || ' nessa data já foram preenchidas. Escolha outro dia.'
                when 'ANTECEDENCIA' then
                    'O agendamento exige ' || c.antecedencia_horas
                    || ' h de antecedência. Escolha outro horário.'
                when 'PASSADO' then
                    'Esse horário já passou. Escolha outro horário ou marque que o veículo já chegou.'
                when 'BLOQUEADO' then
                    'Não há recebimento nessa data. Escolha outro dia.'
                else
                    'Não há recebimento nesse dia. Escolha um dia útil.'
            end using errcode = 'check_violation';
        end if;
    end if;

    v_ajudantes := public.recebimento_ajudantes(v_tipo.ajudantes, v_volumes);

    loop
        v_tentativa := v_tentativa + 1;
        v_protocolo := 'IMK-' || to_char(v_agora, 'YYYYMMDD') || '-'
                       || (1000 + floor(random() * 9000))::int::text;
        exit when not exists (
            select 1 from public.recebimento_agendamento a where a.protocolo = v_protocolo
        );
        if v_tentativa >= 50 then
            raise exception 'Não foi possível gerar o protocolo. Tente de novo.';
        end if;
    end loop;

    insert into public.recebimento_agendamento (
        protocolo, origem, fornecedor_id, fornecedor_nome, fornecedor_cnpj,
        carro_proprio, transportadora_nome, transportadora_cnpj,
        motorista_nome, motorista_telefone, placa,
        tipo_veiculo_id, veiculo, duracao_min, volumes, ajudantes,
        data, hora, status, numero_pedido, nota_fiscal,
        criado_por, criado_por_login, chegada_em
    ) values (
        v_protocolo, v_origem, v_forn.id, v_nome,
        coalesce(v_forn.cnpj,
                 nullif(regexp_replace(coalesce(p_dados ->> 'fornecedor_cnpj', ''), '\D', '', 'g'), '')),
        v_carro_proprio, v_transp, v_transp_cnpj,
        v_motorista, v_telefone, v_placa,
        v_tipo.id, v_tipo.nome, v_tipo.duracao_min, v_volumes, v_ajudantes,
        v_data, v_hora, v_status, v_pedido, v_nf,
        auth.uid(), v_login, case when v_status = 'PATIO' then now() end
    ) returning id into v_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (v_id, null, v_status, auth.uid(), v_login,
         case when v_status = 'PATIO' then 'MANUAL COM CHECK-IN IMEDIATO'
              else v_origem end);

    return jsonb_build_object(
        'id', v_id, 'protocolo', v_protocolo, 'data', v_data,
        'hora', to_char(v_hora, 'HH24:MI'), 'ajudantes', v_ajudantes, 'status', v_status);
end;
$fn$;



-- ==================== ARQUIVO 31/32: 20261104003100_recebimento_restantes_portal.sql ====================

-- ============================================================================
-- 0031 - QUANTOS AGENDAMENTOS DO VEICULO AINDA CABEM NO DIA (PORTAL)
--
-- A 0030 limitou a CARRETA a 3 por dia no portal, contando todos os
-- fornecedores. O portal so mostrava o texto fixo "ate 3 por dia", e o
-- fornecedor lia isso como 3 vagas sobrando mesmo com outra carreta ja
-- agendada no dia. A tela nao tem como contar sozinha: pela RLS o fornecedor
-- so ve os proprios agendamentos.
--
-- Esta funcao devolve so o numero que sobra - nada de quem agendou nem de que
-- horario. SECURITY DEFINER pelo mesmo motivo de recebimento_tem_vaga.
-- Mesma contagem de recebimento_slots (0030): todos os fornecedores e os
-- manuais, menos os cancelados.
-- Ver docs/DECISOES.md secao 26.
-- ============================================================================

create or replace function public.recebimento_restantes_portal(
    p_data            date,
    p_tipo_veiculo_id smallint
) returns int
language plpgsql stable security definer set search_path = public
as $fn$
declare
    v_limite int;
    v_no_dia int;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.recebimento_operador()
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select t.limite_diario_portal into v_limite
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id;

    -- sem limite configurado: nulo, e a tela nao mostra contador
    if v_limite is null then
        return null;
    end if;

    select count(*) into v_no_dia
      from public.recebimento_agendamento a
     where a.data = p_data
       and a.tipo_veiculo_id = p_tipo_veiculo_id
       and a.status <> 'CANCELADO';

    return greatest(v_limite - v_no_dia, 0);
end;
$fn$;

revoke execute on function public.recebimento_restantes_portal(date, smallint) from public, anon;
grant execute on function public.recebimento_restantes_portal(date, smallint) to authenticated;



-- ==================== ARQUIVO 32/32: 20261104003200_recebimento_excluir_tipo_veiculo.sql ====================

-- ============================================================================
-- 0032 - EXCLUIR TIPO DE VEICULO
--
-- Ate aqui o tipo de veiculo so podia ser desativado: a FK de
-- recebimento_agendamento.tipo_veiculo_id barrava o DELETE e nem havia grant
-- de DELETE na tabela.
--
-- O agendamento ja guarda o veiculo congelado (`veiculo` = nome, mais
-- `duracao_min` e `ajudantes`), como os *_snapshot da portaria: o historico
-- nao depende do cadastro. Entao a FK passa a ON DELETE SET NULL - excluir o
-- tipo solta o vinculo e o agendamento antigo continua mostrando o nome.
--
-- A exclusao e por funcao, nao por DELETE direto: ela recusa o veiculo que
-- ainda tem entrega em andamento (AGENDADO, PATIO, DESCARGA). Essas entregas
-- ainda contam no limite diario do portal (0030), que e por tipo_veiculo_id -
-- sem o vinculo, deixariam de contar.
-- Ver docs/DECISOES.md secao 27.
-- ============================================================================

alter table public.recebimento_agendamento
    drop constraint if exists recebimento_agendamento_tipo_veiculo_id_fkey;
alter table public.recebimento_agendamento
    add constraint recebimento_agendamento_tipo_veiculo_id_fkey
    foreign key (tipo_veiculo_id) references public.recebimento_tipo_veiculo(id)
    on delete set null;

create or replace function public.recebimento_excluir_tipo_veiculo(p_id smallint)
returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_nome      text;
    v_andamento int;
    v_historico int;
begin
    if not public.recebimento_admin() then
        raise exception 'Somente o administrador do recebimento exclui veículos'
            using errcode = 'insufficient_privilege';
    end if;

    select t.nome into v_nome
      from public.recebimento_tipo_veiculo t
     where t.id = p_id
       for update;
    if not found then
        raise exception 'Veículo não encontrado' using errcode = 'no_data_found';
    end if;

    select count(*) filter (where a.status in ('AGENDADO', 'PATIO', 'DESCARGA')),
           count(*)
      into v_andamento, v_historico
      from public.recebimento_agendamento a
     where a.tipo_veiculo_id = p_id;

    if v_andamento > 0 then
        raise exception '% tem % % em andamento. Conclua ou cancele antes, ou desative o veículo para tirá-lo das opções.',
            v_nome, v_andamento,
            case when v_andamento = 1 then 'entrega' else 'entregas' end
            using errcode = 'check_violation';
    end if;

    delete from public.recebimento_tipo_veiculo where id = p_id;

    return jsonb_build_object('nome', v_nome, 'historico', v_historico);
end;
$fn$;

revoke execute on function public.recebimento_excluir_tipo_veiculo(smallint) from public, anon;
grant execute on function public.recebimento_excluir_tipo_veiculo(smallint) to authenticated;
