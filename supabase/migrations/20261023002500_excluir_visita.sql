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
