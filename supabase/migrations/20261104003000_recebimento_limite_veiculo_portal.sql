-- ============================================================================
-- 0030 - LIMITE DIARIO E HORARIO FIXO POR VEICULO NO PORTAL DO FORNECEDOR
--
-- Pedido: no portal do fornecedor, no maximo 3 carretas por dia, e carreta so
-- as 09:00. Em vez de amarrar ao nome "CARRETA", a regra vira parametro do
-- tipo de veiculo, como a duracao e os ajudantes (configuravel na tela):
--
--   limite_diario_portal - quantos agendamentos desse veiculo cabem no dia
--                          (nulo = sem limite);
--   hora_portal          - unico horario oferecido a esse veiculo
--                          (nulo = toda a grade).
--
-- So o portal obedece (origem PORTAL). O agendamento manual da casa continua
-- livre - e quem decide encaixar uma carreta a mais. Mas o manual CONTA no
-- limite: o limite e de carretas no dia, nao de carretas vindas do portal.
-- Cancelado nao conta; concluido conta (o limite e diario, nao simultaneo).
--
-- Reescreve recebimento_slots e recebimento_criar a partir da versao da 0023.
-- A trava por data de recebimento_criar (D-06) ja cobre a contagem: dois
-- fornecedores nao levam a mesma ultima carreta do dia.
-- Ver docs/DECISOES.md secao 26.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Colunas. A carga da CARRETA so acontece quando a coluna nasce: reaplicar o
-- script nao desfaz o que o administrador mudou na tela.
-- ---------------------------------------------------------------------------
do $do$
begin
    if not exists (
        select 1 from information_schema.columns
         where table_schema = 'public'
           and table_name = 'recebimento_tipo_veiculo'
           and column_name = 'limite_diario_portal'
    ) then
        alter table public.recebimento_tipo_veiculo
            add column limite_diario_portal int,
            add column hora_portal time;

        update public.recebimento_tipo_veiculo
           set limite_diario_portal = 3,
               hora_portal          = '09:00'
         where nome = 'CARRETA';
    end if;
end;
$do$;

alter table public.recebimento_tipo_veiculo
    drop constraint if exists ck_recebimento_tipo_limite_portal;
alter table public.recebimento_tipo_veiculo
    add constraint ck_recebimento_tipo_limite_portal
    check (limite_diario_portal is null or limite_diario_portal > 0);

-- a grade e de hora em hora: um horario quebrado nunca bateria com um slot
alter table public.recebimento_tipo_veiculo
    drop constraint if exists ck_recebimento_tipo_hora_portal;
alter table public.recebimento_tipo_veiculo
    add constraint ck_recebimento_tipo_hora_portal
    check (hora_portal is null
           or (extract(minute from hora_portal) = 0 and extract(second from hora_portal) = 0));

comment on column public.recebimento_tipo_veiculo.limite_diario_portal is
    'Maximo de agendamentos desse veiculo por dia aceito pelo portal (conta tambem os manuais). Nulo = sem limite.';
comment on column public.recebimento_tipo_veiculo.hora_portal is
    'Unico horario oferecido a esse veiculo no portal. Nulo = toda a grade.';

-- ---------------------------------------------------------------------------
-- Grade. No portal: o veiculo com horario fixo so ve esse horario, e o dia
-- que ja tem o limite de agendamentos desse veiculo aparece como LIMITE.
-- ---------------------------------------------------------------------------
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
    v_tipo   public.recebimento_tipo_veiculo%rowtype;
    v_minimo timestamp;
    v_h      int;
    v_slot   time;
    v_motivo text;
    v_no_dia int := 0;
begin
    if public.recebimento_fornecedor_atual() is null
       and not public.recebimento_operador()
       and not public.has_department('portaria')
       and not public.has_department('agendamento') then
        raise exception 'Sem permissão para consultar a agenda da doca'
            using errcode = 'insufficient_privilege';
    end if;

    select * into c from public.recebimento_config where id = 1;
    select * into v_tipo
      from public.recebimento_tipo_veiculo t
     where t.id = p_tipo_veiculo_id and t.ativo;
    if not found then
        raise exception 'Selecione o tipo de veículo' using errcode = 'check_violation';
    end if;

    -- uma contagem so por chamada: o limite e do dia, igual para todo slot
    if p_portal and v_tipo.limite_diario_portal is not null then
        select count(*) into v_no_dia
          from public.recebimento_agendamento a
         where a.data = p_data
           and a.tipo_veiculo_id = v_tipo.id
           and a.status <> 'CANCELADO';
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

        -- horario fixo do veiculo: os outros nem aparecem para o fornecedor
        if p_portal and v_tipo.hora_portal is not null and v_slot <> v_tipo.hora_portal then
            continue;
        end if;

        v_motivo := null;
        if not (extract(isodow from p_data)::smallint = any (c.dias_uteis)) then
            v_motivo := 'FECHADO';
        elsif exists (select 1 from public.recebimento_bloqueio b where b.data = p_data) then
            v_motivo := 'BLOQUEADO';
        elsif (p_data + v_slot) < v_minimo then
            v_motivo := case when p_portal then 'ANTECEDENCIA' else 'PASSADO' end;
        elsif p_portal and v_tipo.limite_diario_portal is not null
              and v_no_dia >= v_tipo.limite_diario_portal then
            v_motivo := 'LIMITE';
        elsif not public.recebimento_tem_vaga(p_data, v_slot, v_tipo.duracao_min) then
            v_motivo := 'LOTADO';
        end if;

        hora       := v_slot;
        disponivel := v_motivo is null;
        motivo     := v_motivo;
        return next;
    end loop;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Criar. Igual a 0023, mais o horario fixo e o limite do dia no portal.
-- ---------------------------------------------------------------------------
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
    elsif public.recebimento_operador() or public.has_department('portaria')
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

        -- antes da grade: sem isto o fornecedor leria "fora da grade", que
        -- nao explica nada
        if v_origem = 'PORTAL' and v_tipo.hora_portal is not null
           and v_hora <> v_tipo.hora_portal then
            raise exception 'Pelo portal, % só pode ser agendada no horário das %.',
                v_tipo.nome, to_char(v_tipo.hora_portal, 'HH24:MI')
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
                when 'LIMITE' then
                    'As ' || v_tipo.limite_diario_portal || ' vagas diárias de ' || v_tipo.nome
                    || ' nessa data já foram preenchidas. Escolha outro dia.'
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
