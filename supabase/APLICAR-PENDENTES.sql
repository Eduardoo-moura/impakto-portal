-- ############################################################################
-- PENDENTE: desempenho do RLS - busca por CPF/placa e grade caindo por timeout.
-- Cole no SQL Editor do Supabase e execute. Idempotente.
-- ############################################################################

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
