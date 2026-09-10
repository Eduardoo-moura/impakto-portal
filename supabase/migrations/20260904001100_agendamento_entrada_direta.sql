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
