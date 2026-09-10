-- ============================================================================
-- VERIFICACAO - rode depois de aplicar as 5 migrations.
-- Todas as linhas devem sair com situacao = 'OK'.
-- ============================================================================

select 'tabelas do nucleo' as item,
       count(*) || ' de 3' as encontrado,
       case when count(*) = 3 then 'OK' else 'FALTANDO' end as situacao
  from information_schema.tables
 where table_schema = 'public'
   and table_name in ('departments', 'profiles', 'user_departments')

union all
select 'tabelas da portaria',
       count(*) || ' de 9',
       case when count(*) = 9 then 'OK' else 'FALTANDO' end
  from information_schema.tables
 where table_schema = 'public' and table_name like 'portaria\_%'

union all
select 'funcoes da portaria',
       count(*) || ' de 15',
       case when count(*) >= 15 then 'OK' else 'FALTANDO' end
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'portaria\_%'

union all
select 'helpers de autorizacao',
       count(*) || ' de 3',
       case when count(*) = 3 then 'OK' else 'FALTANDO' end
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('has_department', 'is_department_admin', 'is_platform_admin')

union all
select 'RLS ligado em todas',
       count(*) filter (where c.relrowsecurity) || ' de ' || count(*),
       case when count(*) = count(*) filter (where c.relrowsecurity)
            then 'OK' else 'RLS DESLIGADO EM ALGUMA' end
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
   and (c.relname like 'portaria\_%'
        or c.relname in ('departments', 'profiles', 'user_departments'))

union all
select 'policies criadas',
       count(*)::text,
       case when count(*) >= 30 then 'OK' else 'POUCAS - confira o arquivo 4' end
  from pg_policies where schemaname = 'public'

union all
select 'departamentos no seed',
       count(*) || ' de 7',
       case when count(*) = 7 then 'OK' else 'FALTANDO' end
  from public.departments

union all
select 'tipos de veiculo no seed',
       count(*)::text,
       case when count(*) >= 21 then 'OK' else 'FALTANDO' end
  from public.portaria_tipo_veiculo

union all
select 'de-para de tipos',
       count(*)::text,
       case when count(*) >= 9 then 'OK' else 'FALTANDO' end
  from public.portaria_tipo_veiculo_alias

union all
select 'trigger de criacao de perfil',
       count(*)::text,
       case when count(*) = 1 then 'OK' else 'FALTANDO' end
  from pg_trigger where tgname = 'on_auth_user_created'

union all
select 'realtime na grade',
       count(*) || ' de 2',
       case when count(*) = 2 then 'OK' else 'sem push - a tela cai no refresh de 120s' end
  from pg_publication_tables
 where pubname = 'supabase_realtime'
   and tablename in ('portaria_acesso', 'portaria_mercadoria')

order by 1;

-- ---------------------------------------------------------------------------
-- Testes rapidos das regras portadas do desktop.
-- Esperado: t, f, 'GCT6604', 'GCT6604', 'CPF', 'RG'
-- ---------------------------------------------------------------------------
select public.portaria_cpf_valido('529.982.247-25')  as cpf_valido_esperado_t,
       public.portaria_cpf_valido('11111111111')     as repetido_esperado_f,
       public.portaria_norm_placa('GCT 6604')        as com_espaco,
       public.portaria_norm_placa('gct-6604')        as com_hifen,
       public.portaria_tipo_documento('52998224725') as tipo_cpf,
       public.portaria_tipo_documento('123456789')   as tipo_rg;
