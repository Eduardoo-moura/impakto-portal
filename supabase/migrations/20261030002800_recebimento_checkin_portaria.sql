-- ============================================================================
-- 0028 - ENTRADA NA PORTARIA FAZ O CHECK-IN DO RECEBIMENTO PELA PLACA
--
-- Pedido: quando o veiculo da entrada na portaria, o cartao do recebimento
-- tem de ir sozinho para "Aguardando no patio". Antes o porteiro registrava a
-- entrada no modulo Portaria e depois repetia o check-in no quadro.
--
-- Gatilho em portaria_acesso, e nao uma linha a mais em
-- portaria_registrar_entrada: toda entrada passa por ali, inclusive a que vem
-- da agenda de visitas (agendamento_registrar_entrada).
--
-- Regra do casamento:
--   * placa igual, comparada so por letras e numeros (a mascara da portaria
--     e a digitacao do fornecedor nao precisam bater no hifen), e completa;
--   * agendamento do mesmo dia da entrada, no fuso da portaria;
--   * AGENDADO, ou o "nao compareceu" do dia (0023/D-03): o caminhao que chega
--     depois da tolerancia chegou de fato, e o cartao volta para o patio;
--   * mais de um no dia: o AGENDADO de horario mais proximo da entrada.
--
-- Operacao de apoio nao derruba a do portao (CLAUDE.md): qualquer erro aqui
-- vira WARNING e a entrada segue gravada.
--
-- O acesso fica em recebimento_agendamento.acesso_id, como agendamento.acesso_id
-- nas visitas. Excluir a entrada no Movimento (0017/0026) devolve a Agendado o
-- cartao que ainda esta no patio; se a descarga ja comecou, o caminhao esta
-- la de fato e so o vinculo e solto.
-- ============================================================================

alter table public.recebimento_agendamento
    add column if not exists acesso_id bigint
        references public.portaria_acesso(id) on delete set null;

create index if not exists ix_recebimento_agendamento_acesso
    on public.recebimento_agendamento (acesso_id) where acesso_id is not null;

-- ---------------------------------------------------------------------------
-- Entrada -> check-in
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_checkin_pela_portaria()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
    -- gatilho nao recebe o fuso da aplicacao; e o mesmo default das demais
    -- funcoes do recebimento (NEXT_PUBLIC_FUSO_PORTARIA)
    v_fuso  constant text := 'America/Sao_Paulo';
    v_placa text := regexp_replace(upper(coalesce(new.placa_snapshot, '')), '[^A-Z0-9]', '', 'g');
    v_dia   date;
    v_hora  time;
    v       record;
begin
    -- placa brasileira tem 7 caracteres (ABC1234 ou ABC1D23); "S/ PLACA" e
    -- placa pela metade nao casam com nada
    if length(v_placa) <> 7 or new.entrada_em is null then
        return null;
    end if;
    v_dia  := (new.entrada_em at time zone v_fuso)::date;
    v_hora := (new.entrada_em at time zone v_fuso)::time;

    begin
        select a.id, a.status, a.protocolo into v
          from public.recebimento_agendamento a
         where a.data = v_dia
           and regexp_replace(upper(coalesce(a.placa, '')), '[^A-Z0-9]', '', 'g') = v_placa
           and (a.status = 'AGENDADO'
                or (a.status = 'CANCELADO' and a.motivo_cancelamento = 'NAO COMPARECEU'))
         order by (a.status = 'AGENDADO') desc,
                  abs(extract(epoch from (a.hora - v_hora)))
         limit 1
         for update;

        if not found then
            return null;
        end if;

        update public.recebimento_agendamento
           set status              = 'PATIO',
               chegada_em          = new.entrada_em,
               acesso_id           = new.id,
               motivo_cancelamento = null,
               cancelado_em        = null,
               cancelado_por_login = null
         where id = v.id;

        insert into public.recebimento_evento
            (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
        values
            (v.id, v.status, 'PATIO', new.usuario_entrada_id, new.usuario_entrada_login,
             'CHECK-IN PELA ENTRADA NA PORTARIA (ACESSO ' || new.id || ', PLACA '
                 || new.placa_snapshot || ')');
    exception when others then
        raise warning '[recebimento] check-in pela portaria falhou (acesso %): %', new.id, sqlerrm;
    end;

    return null;
end;
$fn$;

drop trigger if exists trg_portaria_acesso_checkin_recebimento on public.portaria_acesso;
create trigger trg_portaria_acesso_checkin_recebimento
    after insert on public.portaria_acesso
    for each row execute function public.recebimento_checkin_pela_portaria();

-- ---------------------------------------------------------------------------
-- Entrada excluida -> desfaz o check-in que ela fez
--
-- BEFORE DELETE: no AFTER, o "on delete set null" da FK ja teria apagado o
-- vinculo e nao haveria como achar o cartao.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_desfazer_checkin_da_portaria()
returns trigger
language plpgsql security definer set search_path = public
as $fn$
declare
    v_login text;
    v       record;
begin
    begin
        select p.login into v_login from public.profiles p where p.id = auth.uid();

        for v in
            update public.recebimento_agendamento
               set status     = 'AGENDADO',
                   chegada_em = null,
                   acesso_id  = null
             where acesso_id = old.id
               and status = 'PATIO'
            returning id
        loop
            insert into public.recebimento_evento
                (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
            values
                (v.id, 'PATIO', 'AGENDADO', auth.uid(), v_login,
                 'ENTRADA EXCLUIDA NA PORTARIA (ACESSO ' || old.id || ')');
        end loop;

        update public.recebimento_agendamento set acesso_id = null where acesso_id = old.id;
    exception when others then
        raise warning '[recebimento] desfazer check-in falhou (acesso %): %', old.id, sqlerrm;
    end;

    return old;
end;
$fn$;

drop trigger if exists trg_portaria_acesso_desfaz_checkin on public.portaria_acesso;
create trigger trg_portaria_acesso_desfaz_checkin
    before delete on public.portaria_acesso
    for each row execute function public.recebimento_desfazer_checkin_da_portaria();

-- so os gatilhos chamam; ninguem executa direto
revoke execute on function public.recebimento_checkin_pela_portaria() from public, anon, authenticated;
revoke execute on function public.recebimento_desfazer_checkin_da_portaria() from public, anon, authenticated;
