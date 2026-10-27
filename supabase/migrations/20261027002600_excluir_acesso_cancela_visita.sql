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
