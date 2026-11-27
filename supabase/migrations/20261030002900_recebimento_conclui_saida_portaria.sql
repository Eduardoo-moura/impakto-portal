-- ============================================================================
-- 0029 - CONCLUIR NO RECEBIMENTO DA A SAIDA NA PORTARIA
--
-- Pedido: assim que a entrega e concluida no quadro do recebimento, a saida do
-- veiculo tem de ficar registrada na portaria. O caminho inverso da 0028 (a
-- entrada na portaria faz o check-in).
--
-- Qual acesso: o que fez o check-in (recebimento_agendamento.acesso_id, 0028).
-- Cartao sem vinculo - check-in feito a mao no quadro - procura a entrada
-- ainda aberta da mesma placa (placa completa, so letras e numeros), desde a
-- vespera do dia agendado: o caminhao que dormiu no patio tambem sai. Achou,
-- o vinculo e gravado.
--
-- A saida e gravada aqui, e nao por portaria_registrar_saida: aquela roda com
-- a permissao de quem chama (RLS da portaria), e quem conclui e a equipe do
-- recebimento, que nao precisa ter o setor Portaria. A auditoria e a mesma:
-- portaria_log com "SAIDA REGISTRADA" e o motivo no detalhe. Acesso que ja tem
-- saida nao e tocado.
--
-- Voltar o cartao de Concluido (o recebimento pode, D-08) desfaz a saida se
-- ela foi esta: saida_em igual ao concluido_em antigo. Saida dada pelo
-- porteiro fica como esta.
--
-- Falha aqui vira WARNING e o cartao conclui do mesmo jeito: o porteiro ainda
-- da a saida pelo botao.
-- ============================================================================

create or replace function public.recebimento_saida_na_portaria()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
    v_fuso   constant text := 'America/Sao_Paulo';
    v_placa  text := regexp_replace(upper(coalesce(new.placa, '')), '[^A-Z0-9]', '', 'g');
    v_login  text;
    v_acesso public.portaria_acesso%rowtype;
begin
    begin
        select p.login into v_login from public.profiles p where p.id = auth.uid();

        -- concluiu: da a saida -------------------------------------------------
        if new.status = 'CONCLUIDO' then
            if new.acesso_id is not null then
                select * into v_acesso from public.portaria_acesso
                 where id = new.acesso_id and saida_em is null
                 for update;
            elsif length(v_placa) = 7 then
                select * into v_acesso from public.portaria_acesso a
                 where a.saida_em is null
                   and regexp_replace(upper(coalesce(a.placa_snapshot, '')), '[^A-Z0-9]', '', 'g') = v_placa
                   and a.entrada_em >= ((new.data - 1)::timestamp at time zone v_fuso)
                   and a.entrada_em <= coalesce(new.concluido_em, now())
                 order by a.entrada_em desc
                 limit 1
                 for update;
            end if;

            if v_acesso.id is null then
                return null;
            end if;

            update public.portaria_acesso
               set saida_em            = greatest(coalesce(new.concluido_em, now()), v_acesso.entrada_em),
                   usuario_saida_id    = auth.uid(),
                   usuario_saida_login = v_login
             where id = v_acesso.id;

            if new.acesso_id is null then
                update public.recebimento_agendamento set acesso_id = v_acesso.id where id = new.id;
            end if;

            perform public.portaria_log(
                'VEICULO', 'SAIDA REGISTRADA',
                coalesce(nullif(v_acesso.placa_snapshot, ''), '(sem placa)'),
                v_acesso.nome_snapshot || ' | entrega concluida no recebimento (' || new.protocolo || ')',
                jsonb_build_object('acesso_id', v_acesso.id, 'recebimento_id', new.id,
                                   'protocolo', new.protocolo, 'automatica', true));

        -- voltou de Concluido: desfaz a saida que a conclusao deu ----------------
        elsif old.status = 'CONCLUIDO' and new.acesso_id is not null and old.concluido_em is not null then
            select * into v_acesso from public.portaria_acesso
             where id = new.acesso_id
               and saida_em is not null
               -- o mesmo valor que a conclusao gravou (o greatest acima)
               and saida_em = greatest(old.concluido_em, entrada_em)
             for update;

            if v_acesso.id is null then
                return null;
            end if;

            update public.portaria_acesso
               set saida_em            = null,
                   usuario_saida_id    = null,
                   usuario_saida_login = null
             where id = v_acesso.id;

            perform public.portaria_log(
                'VEICULO', 'SAIDA DESFEITA',
                coalesce(nullif(v_acesso.placa_snapshot, ''), '(sem placa)'),
                v_acesso.nome_snapshot || ' | entrega ' || new.protocolo
                    || ' voltou de Concluido no recebimento | saida anterior: '
                    || to_char(v_acesso.saida_em at time zone v_fuso, 'DD/MM/YYYY HH24:MI:SS'),
                jsonb_build_object('acesso_id', v_acesso.id, 'recebimento_id', new.id,
                                   'protocolo', new.protocolo, 'saida_anterior', v_acesso.saida_em,
                                   'automatica', true));
        end if;
    exception when others then
        raise warning '[recebimento] saida na portaria falhou (agendamento %): %', new.id, sqlerrm;
    end;

    return null;
end;
$fn$;

drop trigger if exists trg_recebimento_saida_portaria on public.recebimento_agendamento;
create trigger trg_recebimento_saida_portaria
    after update of status on public.recebimento_agendamento
    for each row
    when (new.status is distinct from old.status
          and (new.status = 'CONCLUIDO' or old.status = 'CONCLUIDO'))
    execute function public.recebimento_saida_na_portaria();

-- so o gatilho chama; ninguem executa direto
revoke execute on function public.recebimento_saida_na_portaria() from public, anon, authenticated;
