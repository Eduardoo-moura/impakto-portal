-- ============================================================================
-- 0022 - AGENDAMENTO TAMBEM AGENDA ENTREGA
--
-- O modulo Agendamento ganhou a pagina inicial do recebimento (secao 12 da
-- especificacao) e o fluxo "Agendar entrega": quem e da casa marca a entrega
-- de um fornecedor sem precisar do setor Recebimento. A doca continua sendo
-- do Recebimento - quem so tem o Agendamento cria (origem MANUAL) e
-- acompanha, mas nao move cartao nem cancela.
--
-- Reescreve da 0021 so o que muda:
--   * recebimento_slots / recebimento_criar - aceitam o setor agendamento;
--   * policy de fornecedor - o setor agendamento le o cadastro (escolher
--     para quem e a entrega);
--   * policy de agendamento - quem criou sempre le o que criou.
-- ============================================================================

create or replace function public.recebimento_slots(
    p_data            date,
    p_tipo_veiculo_id smallint,
    p_portal          boolean default true,
    p_fuso            text default 'America/Sao_Paulo'
) returns table (hora time, disponivel boolean, motivo text)
language plpgsql stable security definer set search_path = public
as $fn$
declare
    c        public.recebimento_config%rowtype;
    v_dur    int;
    v_minimo timestamp;
    v_h      int;
    v_slot   time;
    v_motivo text;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.has_department('recebimento')
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;
    select t.duracao_min into v_dur
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id and t.ativo;
    if v_dur is null then
        raise exception 'Selecione o tipo de veículo' using errcode = 'check_violation';
    end if;

    v_minimo := (now() at time zone p_fuso)
              + make_interval(hours => case when p_portal then c.antecedencia_horas else 0 end);

    for v_h in ceil(extract(epoch from c.horario_abertura) / 3600)::int
            .. floor(extract(epoch from c.horario_fechamento) / 3600)::int - 1
    loop
        v_slot := make_time(v_h, 0, 0);

        if c.pausa_inicio is not null and c.pausa_fim is not null
           and v_slot >= c.pausa_inicio and v_slot < c.pausa_fim then
            continue;
        end if;

        v_motivo := null;
        if not (extract(isodow from p_data)::smallint = any (c.dias_uteis)) then
            v_motivo := 'FECHADO';
        elsif exists (select 1 from public.recebimento_bloqueio b where b.data = p_data) then
            v_motivo := 'BLOQUEADO';
        elsif (p_data + v_slot) < v_minimo then
            v_motivo := case when p_portal then 'ANTECEDENCIA' else 'PASSADO' end;
        elsif not public.recebimento_tem_vaga(p_data, v_slot, v_dur) then
            v_motivo := 'LOTADO';
        end if;

        hora       := v_slot;
        disponivel := v_motivo is null;
        motivo     := v_motivo;
        return next;
    end loop;
end;
$fn$;

create or replace function public.recebimento_criar(
    p_dados jsonb,
    p_fuso  text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    c               public.recebimento_config%rowtype;
    v_tipo          public.recebimento_tipo_veiculo%rowtype;
    v_forn          public.recebimento_fornecedor%rowtype;
    v_fornecedor_id bigint := public.recebimento_fornecedor_atual();
    v_origem        text;
    v_agora         timestamp := now() at time zone p_fuso;
    v_data          date;
    v_hora          time;
    v_volumes       int;
    v_ja_chegou     boolean := coalesce((p_dados ->> 'ja_chegou')::boolean, false);
    v_carro_proprio boolean := coalesce((p_dados ->> 'carro_proprio')::boolean, false);
    v_nome          text;
    v_transp        text;
    v_transp_cnpj   text;
    v_motorista     text;
    v_telefone      text;
    v_placa         text;
    v_pedido        text;
    v_nf            text;
    v_ajudantes     int;
    v_status        text := 'AGENDADO';
    v_slot          record;
    v_protocolo     text;
    v_tentativa     int := 0;
    v_id            bigint;
    v_login         text := public.recebimento_login_atual();
begin
    if v_fornecedor_id is not null then
        v_origem := 'PORTAL';
        select * into v_forn from public.recebimento_fornecedor where id = v_fornecedor_id;
    elsif public.has_department('recebimento') or public.has_department('portaria')
          or public.has_department('agendamento') then
        v_origem := 'MANUAL';
        if nullif(p_dados ->> 'fornecedor_id', '') is not null then
            select * into v_forn
              from public.recebimento_fornecedor
             where id = (p_dados ->> 'fornecedor_id')::bigint;
        end if;
    else
        raise exception 'Sem permissão para agendar recebimento'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;

    select * into v_tipo
      from public.recebimento_tipo_veiculo
     where id = nullif(p_dados ->> 'tipo_veiculo_id', '')::smallint and ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo para continuar.' using errcode = 'check_violation';
    end if;

    v_volumes := nullif(p_dados ->> 'volumes', '')::int;
    if v_volumes is null or v_volumes < 1 then
        raise exception 'Informe a quantidade de volumes.' using errcode = 'check_violation';
    end if;

    v_nome        := coalesce(v_forn.razao_social,
                              nullif(upper(btrim(coalesce(p_dados ->> 'fornecedor_nome', ''))), ''));
    v_transp      := nullif(upper(btrim(coalesce(p_dados ->> 'transportadora_nome', ''))), '');
    v_transp_cnpj := nullif(regexp_replace(coalesce(p_dados ->> 'transportadora_cnpj', ''), '\D', '', 'g'), '');
    v_motorista   := nullif(upper(btrim(coalesce(p_dados ->> 'motorista_nome', ''))), '');
    v_telefone    := nullif(btrim(coalesce(p_dados ->> 'motorista_telefone', '')), '');
    v_placa       := nullif(upper(btrim(coalesce(p_dados ->> 'placa', ''))), '');
    v_pedido      := nullif(upper(btrim(coalesce(p_dados ->> 'numero_pedido', ''))), '');
    v_nf          := nullif(upper(btrim(coalesce(p_dados ->> 'nota_fiscal', ''))), '');

    if v_nome is null then
        raise exception 'Informe a empresa (fornecedor).' using errcode = 'check_violation';
    end if;

    -- 6.10: carro proprio dispensa e limpa a transportadora
    if v_carro_proprio then
        v_transp := null;
        v_transp_cnpj := null;
    elsif v_transp is null then
        raise exception 'Informe a transportadora ou marque carro próprio.'
            using errcode = 'check_violation';
    end if;

    -- 9.2: no portal tudo e obrigatorio; no manual so o essencial (9.3)
    if v_origem = 'PORTAL' then
        if not v_carro_proprio and v_transp_cnpj is null then
            raise exception 'Informe o CNPJ da transportadora.' using errcode = 'check_violation';
        end if;
        if v_motorista is null or v_telefone is null then
            raise exception 'Informe o motorista e o telefone.' using errcode = 'check_violation';
        end if;
        if v_placa is null then
            raise exception 'Informe a placa do veículo.' using errcode = 'check_violation';
        end if;
        if v_pedido is null or v_nf is null then
            raise exception 'Informe o número do pedido e a nota fiscal.'
                using errcode = 'check_violation';
        end if;
        if not coalesce((p_dados ->> 'aceite')::boolean, false) then
            raise exception 'Confirme os itens de segurança e pontualidade para prosseguir.'
                using errcode = 'check_violation';
        end if;
    end if;

    if v_origem = 'MANUAL' and v_ja_chegou then
        v_data   := v_agora::date;
        v_hora   := make_time(extract(hour from v_agora)::int, 0, 0);
        v_status := 'PATIO';
    else
        v_data := nullif(p_dados ->> 'data', '')::date;
        v_hora := nullif(p_dados ->> 'hora', '')::time;
        if v_data is null or v_hora is null then
            raise exception 'Selecione uma data e um horário disponível.'
                using errcode = 'check_violation';
        end if;

        perform pg_advisory_xact_lock(hashtext('recebimento:' || v_data::text));

        select s.disponivel, s.motivo into v_slot
          from public.recebimento_slots(v_data, v_tipo.id, v_origem = 'PORTAL', p_fuso) s
         where s.hora = v_hora;

        if not found then
            raise exception 'Horário fora da grade de recebimento.' using errcode = 'check_violation';
        end if;

        if not v_slot.disponivel then
            raise exception '%', case v_slot.motivo
                when 'LOTADO' then
                    'Não há vaga livre na doca nesse horário para esse veículo — todas as vagas '
                    || 'já estão ocupadas durante a janela de descarga. Escolha outro horário.'
                when 'ANTECEDENCIA' then
                    'O agendamento exige ' || c.antecedencia_horas
                    || ' h de antecedência. Escolha outro horário.'
                when 'PASSADO' then
                    'Esse horário já passou. Escolha outro horário ou marque que o veículo já chegou.'
                when 'BLOQUEADO' then
                    'Não há recebimento nessa data. Escolha outro dia.'
                else
                    'Não há recebimento nesse dia. Escolha um dia útil.'
            end using errcode = 'check_violation';
        end if;
    end if;

    v_ajudantes := public.recebimento_ajudantes(v_tipo.ajudantes, v_volumes);

    loop
        v_tentativa := v_tentativa + 1;
        v_protocolo := 'IMK-' || to_char(v_agora, 'YYYYMMDD') || '-'
                       || (1000 + floor(random() * 9000))::int::text;
        exit when not exists (
            select 1 from public.recebimento_agendamento a where a.protocolo = v_protocolo
        );
        if v_tentativa >= 50 then
            raise exception 'Não foi possível gerar o protocolo. Tente de novo.';
        end if;
    end loop;

    insert into public.recebimento_agendamento (
        protocolo, origem, fornecedor_id, fornecedor_nome, fornecedor_cnpj,
        carro_proprio, transportadora_nome, transportadora_cnpj,
        motorista_nome, motorista_telefone, placa,
        tipo_veiculo_id, veiculo, duracao_min, volumes, ajudantes,
        data, hora, status, numero_pedido, nota_fiscal,
        criado_por, criado_por_login, chegada_em
    ) values (
        v_protocolo, v_origem, v_forn.id, v_nome,
        coalesce(v_forn.cnpj,
                 nullif(regexp_replace(coalesce(p_dados ->> 'fornecedor_cnpj', ''), '\D', '', 'g'), '')),
        v_carro_proprio, v_transp, v_transp_cnpj,
        v_motorista, v_telefone, v_placa,
        v_tipo.id, v_tipo.nome, v_tipo.duracao_min, v_volumes, v_ajudantes,
        v_data, v_hora, v_status, v_pedido, v_nf,
        auth.uid(), v_login, case when v_status = 'PATIO' then now() end
    ) returning id into v_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (v_id, null, v_status, auth.uid(), v_login,
         case when v_status = 'PATIO' then 'MANUAL COM CHECK-IN IMEDIATO'
              else v_origem end);

    return jsonb_build_object(
        'id', v_id, 'protocolo', v_protocolo, 'data', v_data,
        'hora', to_char(v_hora, 'HH24:MI'), 'ajudantes', v_ajudantes, 'status', v_status);
end;
$fn$;

drop policy if exists recebimento_fornecedor_select on public.recebimento_fornecedor;
create policy recebimento_fornecedor_select on public.recebimento_fornecedor
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or (select public.has_department('agendamento'))
        or id = (select public.recebimento_fornecedor_atual())
    );

drop policy if exists recebimento_agendamento_select on public.recebimento_agendamento;
create policy recebimento_agendamento_select on public.recebimento_agendamento
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or fornecedor_id = (select public.recebimento_fornecedor_atual())
        or criado_por = (select auth.uid())
    );
