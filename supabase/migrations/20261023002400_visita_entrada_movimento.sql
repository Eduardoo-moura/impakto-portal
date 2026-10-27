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
