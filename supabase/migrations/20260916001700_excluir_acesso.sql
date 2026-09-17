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
