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
