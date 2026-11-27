-- ============================================================================
-- 0031 - QUANTOS AGENDAMENTOS DO VEICULO AINDA CABEM NO DIA (PORTAL)
--
-- A 0030 limitou a CARRETA a 3 por dia no portal, contando todos os
-- fornecedores. O portal so mostrava o texto fixo "ate 3 por dia", e o
-- fornecedor lia isso como 3 vagas sobrando mesmo com outra carreta ja
-- agendada no dia. A tela nao tem como contar sozinha: pela RLS o fornecedor
-- so ve os proprios agendamentos.
--
-- Esta funcao devolve so o numero que sobra - nada de quem agendou nem de que
-- horario. SECURITY DEFINER pelo mesmo motivo de recebimento_tem_vaga.
-- Mesma contagem de recebimento_slots (0030): todos os fornecedores e os
-- manuais, menos os cancelados.
-- Ver docs/DECISOES.md secao 26.
-- ============================================================================

create or replace function public.recebimento_restantes_portal(
    p_data            date,
    p_tipo_veiculo_id smallint
) returns int
language plpgsql stable security definer set search_path = public
as $fn$
declare
    v_limite int;
    v_no_dia int;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.recebimento_operador()
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select t.limite_diario_portal into v_limite
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id;

    -- sem limite configurado: nulo, e a tela nao mostra contador
    if v_limite is null then
        return null;
    end if;

    select count(*) into v_no_dia
      from public.recebimento_agendamento a
     where a.data = p_data
       and a.tipo_veiculo_id = p_tipo_veiculo_id
       and a.status <> 'CANCELADO';

    return greatest(v_limite - v_no_dia, 0);
end;
$fn$;

revoke execute on function public.recebimento_restantes_portal(date, smallint) from public, anon;
grant execute on function public.recebimento_restantes_portal(date, smallint) to authenticated;
