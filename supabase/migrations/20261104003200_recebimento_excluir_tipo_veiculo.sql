-- ============================================================================
-- 0032 - EXCLUIR TIPO DE VEICULO
--
-- Ate aqui o tipo de veiculo so podia ser desativado: a FK de
-- recebimento_agendamento.tipo_veiculo_id barrava o DELETE e nem havia grant
-- de DELETE na tabela.
--
-- O agendamento ja guarda o veiculo congelado (`veiculo` = nome, mais
-- `duracao_min` e `ajudantes`), como os *_snapshot da portaria: o historico
-- nao depende do cadastro. Entao a FK passa a ON DELETE SET NULL - excluir o
-- tipo solta o vinculo e o agendamento antigo continua mostrando o nome.
--
-- A exclusao e por funcao, nao por DELETE direto: ela recusa o veiculo que
-- ainda tem entrega em andamento (AGENDADO, PATIO, DESCARGA). Essas entregas
-- ainda contam no limite diario do portal (0030), que e por tipo_veiculo_id -
-- sem o vinculo, deixariam de contar.
-- Ver docs/DECISOES.md secao 27.
-- ============================================================================

alter table public.recebimento_agendamento
    drop constraint if exists recebimento_agendamento_tipo_veiculo_id_fkey;
alter table public.recebimento_agendamento
    add constraint recebimento_agendamento_tipo_veiculo_id_fkey
    foreign key (tipo_veiculo_id) references public.recebimento_tipo_veiculo(id)
    on delete set null;

create or replace function public.recebimento_excluir_tipo_veiculo(p_id smallint)
returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_nome      text;
    v_andamento int;
    v_historico int;
begin
    if not public.recebimento_admin() then
        raise exception 'Somente o administrador do recebimento exclui veículos'
            using errcode = 'insufficient_privilege';
    end if;

    select t.nome into v_nome
      from public.recebimento_tipo_veiculo t
     where t.id = p_id
       for update;
    if not found then
        raise exception 'Veículo não encontrado' using errcode = 'no_data_found';
    end if;

    select count(*) filter (where a.status in ('AGENDADO', 'PATIO', 'DESCARGA')),
           count(*)
      into v_andamento, v_historico
      from public.recebimento_agendamento a
     where a.tipo_veiculo_id = p_id;

    if v_andamento > 0 then
        raise exception '% tem % % em andamento. Conclua ou cancele antes, ou desative o veículo para tirá-lo das opções.',
            v_nome, v_andamento,
            case when v_andamento = 1 then 'entrega' else 'entregas' end
            using errcode = 'check_violation';
    end if;

    delete from public.recebimento_tipo_veiculo where id = p_id;

    return jsonb_build_object('nome', v_nome, 'historico', v_historico);
end;
$fn$;

revoke execute on function public.recebimento_excluir_tipo_veiculo(smallint) from public, anon;
grant execute on function public.recebimento_excluir_tipo_veiculo(smallint) to authenticated;
