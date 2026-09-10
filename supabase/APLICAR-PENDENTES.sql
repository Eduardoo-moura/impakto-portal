-- ############################################################################
-- PENDENTE: saida com horario informado (queda de energia).
-- Cole no SQL Editor do Supabase e execute. Idempotente.
-- ############################################################################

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
