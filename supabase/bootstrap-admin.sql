-- ============================================================================
-- BOOTSTRAP - primeiro administrador
--
-- O cadastro publico esta desligado: ninguem se auto-registra. O primeiro
-- usuario e criado a mao, uma unica vez, e a partir dele a tela
-- /portaria/usuarios cria os demais.
--
-- PASSO 1 (no painel do Supabase)
--   Authentication > Users > Add user > Create new user
--   E-mail: admin@portaria.impakto.local   (mesmo dominio de NEXT_PUBLIC_DOMINIO_LOGIN)
--   Senha:  escolha uma senha forte - NUNCA admin/admin (PROJETO-WEB, risco 12)
--   Marque "Auto Confirm User".
--
-- PASSO 2 (SQL Editor) - rode este arquivo, ajustando o e-mail se mudou.
-- ============================================================================

do $do$
declare
    v_email text := 'admin@portaria.impakto.local';
    v_user  uuid;
    v_dep   uuid;
begin
    select id into v_user from auth.users where lower(email) = lower(v_email);
    if v_user is null then
        raise exception 'Usuario % nao existe em auth.users. Faca o PASSO 1 antes.', v_email;
    end if;

    -- o trigger handle_new_user ja criou o perfil; aqui so promovemos
    update public.profiles
       set login                = 'ADMIN',
           full_name            = coalesce(full_name, 'ADMINISTRADOR'),
           is_platform_admin    = true,
           active               = true,
           must_change_password = true   -- troca obrigatoria no primeiro acesso
     where id = v_user;

    -- vinculo explicito com a portaria, no nivel 1
    for v_dep in select id from public.departments where active loop
        insert into public.user_departments (user_id, department_id, role)
        values (v_user, v_dep, 'admin')
        on conflict (user_id, department_id) do update set role = 'admin';
    end loop;

    raise notice 'Administrador % pronto.', v_email;
end;
$do$;

-- ---------------------------------------------------------------------------
-- Dar acesso a um porteiro ja existente (exemplo):
--
--   insert into public.user_departments (user_id, department_id, role)
--   select p.id, d.id, 'operador'
--     from public.profiles p, public.departments d
--    where p.login = 'JOAO' and d.slug = 'portaria'
--   on conflict (user_id, department_id) do update set role = excluded.role;
-- ---------------------------------------------------------------------------
