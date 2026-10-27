-- ============================================================================
-- 0023 - MODULO AGENDAMENTO = PAINEL ADMINISTRATIVO DO PROTOTIPO
--
-- O modulo Agendamento passou a ser o painel administrativo do prototipo
-- (admin/dashboard.html): Recebimento (Kanban), relatorios, Visitantes,
-- Controle de portaria, Fornecedores, Usuarios e Configuracoes, "com todos os
-- acessos". Duas mudancas no banco:
--
-- 1. O setor Agendamento vale o mesmo que o setor Recebimento em toda regra
--    da doca. Em vez de repetir os dois setores em cada funcao e policy, dois
--    helpers: recebimento_operador() e recebimento_admin(). As funcoes e
--    policies da 0021/0022 sao reescritas para usa-los - a regra de cada uma
--    nao muda, so quem conta como "recebimento".
--
-- 2. Agenda de visitas com o controle do prototipo (Visitantes e Controle de
--    portaria): veiculo, cor e saida na propria visita; entrada, saida e
--    reabrir por funcao; um horario so pode ter uma visita (6.11). O modulo
--    Portaria nao muda: a entrada pela portaria continua criando acesso, como
--    antes.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Quem conta como Recebimento
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_operador()
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select public.has_department('recebimento') or public.has_department('agendamento');
$fn$;

create or replace function public.recebimento_admin()
returns boolean
language sql stable security definer set search_path = public
as $fn$
    select public.is_department_admin('recebimento') or public.is_department_admin('agendamento');
$fn$;

revoke execute on function public.recebimento_operador() from public, anon;
revoke execute on function public.recebimento_admin() from public, anon;
grant execute on function public.recebimento_operador() to authenticated;
grant execute on function public.recebimento_admin() to authenticated;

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
       and not public.recebimento_operador()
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

create or replace function public.recebimento_mover(
    p_id         bigint,
    p_para       text,
    p_observacao text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_para  text := upper(btrim(coalesce(p_para, '')));
    v_admin boolean := public.recebimento_admin();
    v_receb boolean := public.recebimento_operador();
    v_port  boolean := public.has_department('portaria');
    v_ok    boolean := false;
    v_login text := public.recebimento_login_atual();
begin
    if v_para not in ('AGENDADO', 'PATIO', 'DESCARGA', 'CONCLUIDO') then
        raise exception 'Coluna de destino inválida' using errcode = 'check_violation';
    end if;

    select * into v from public.recebimento_agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento não encontrado' using errcode = 'no_data_found';
    end if;
    if v.status = 'CANCELADO' then
        raise exception 'Este agendamento foi cancelado' using errcode = 'check_violation';
    end if;
    if v.status = v_para then
        return jsonb_build_object('ok', true, 'status', v.status);
    end if;

    if v_admin then
        v_ok := true;
    else
        if v_port and ((v.status = 'AGENDADO' and v_para = 'PATIO')
                    or (v.status = 'PATIO' and v_para = 'AGENDADO')) then
            v_ok := true;
        end if;
        if v_receb and v.status in ('PATIO', 'DESCARGA', 'CONCLUIDO')
                   and v_para in ('PATIO', 'DESCARGA', 'CONCLUIDO') then
            v_ok := true;
        end if;
    end if;

    if not v_ok then
        raise exception 'Seu perfil não pode mover este cartão para essa coluna'
            using errcode = 'insufficient_privilege';
    end if;

    update public.recebimento_agendamento
       set status             = v_para,
           chegada_em         = case when v_para = 'AGENDADO' then null
                                     else coalesce(chegada_em, now()) end,
           inicio_descarga_em = case when v_para in ('AGENDADO', 'PATIO') then null
                                     else coalesce(inicio_descarga_em, now()) end,
           concluido_em       = case when v_para = 'CONCLUIDO' then now() end
     where id = p_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values
        (p_id, v.status, v_para, auth.uid(), v_login,
         nullif(upper(btrim(coalesce(p_observacao, ''))), ''));

    return jsonb_build_object('ok', true, 'status', v_para);
end;
$fn$;

create or replace function public.recebimento_cancelar(
    p_id     bigint,
    p_motivo text default null
) returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_forn  bigint := public.recebimento_fornecedor_atual();
    v_admin boolean := public.recebimento_admin();
    v_login text := public.recebimento_login_atual();
    v_motivo text;
begin
    select * into v from public.recebimento_agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento não encontrado' using errcode = 'no_data_found';
    end if;
    if v.status = 'CANCELADO' then
        return;
    end if;

    if v_admin then
        v_motivo := coalesce(nullif(upper(btrim(coalesce(p_motivo, ''))), ''), 'CANCELADO PELA IMPAKTO');
    elsif v_forn is not null and v.fornecedor_id = v_forn and v.origem = 'PORTAL' then
        if v.status <> 'AGENDADO' then
            raise exception 'O veículo já chegou. Fale com o recebimento.'
                using errcode = 'check_violation';
        end if;
        v_motivo := coalesce(nullif(upper(btrim(coalesce(p_motivo, ''))), ''), 'CANCELADO PELO FORNECEDOR');
    else
        raise exception 'Sem permissão para cancelar este agendamento'
            using errcode = 'insufficient_privilege';
    end if;

    update public.recebimento_agendamento
       set status              = 'CANCELADO',
           motivo_cancelamento = v_motivo,
           cancelado_em        = now(),
           cancelado_por_login = v_login
     where id = p_id;

    insert into public.recebimento_evento
        (agendamento_id, status_de, status_para, usuario_id, usuario_login, observacao)
    values (p_id, v.status, 'CANCELADO', auth.uid(), v_login, v_motivo);
end;
$fn$;

create or replace function public.recebimento_importar_fornecedores(p_linhas jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_novos int;
    v_total int;
begin
    if not public.recebimento_admin() then
        raise exception 'Somente o administrador importa fornecedores'
            using errcode = 'insufficient_privilege';
    end if;

    with dados as (
        select distinct on (btrim(x.codigo_erp))
               btrim(x.codigo_erp) as codigo_erp,
               upper(btrim(x.razao_social)) as razao_social,
               nullif(upper(btrim(coalesce(x.nome_fantasia, ''))), '') as nome_fantasia,
               nullif(regexp_replace(coalesce(x.cnpj, ''), '\D', '', 'g'), '') as cnpj,
               nullif(upper(btrim(coalesce(x.ie, ''))), '') as ie,
               nullif(upper(btrim(coalesce(x.cidade, ''))), '') as cidade,
               nullif(upper(btrim(coalesce(x.uf, ''))), '') as uf,
               nullif(upper(btrim(coalesce(x.ramo, ''))), '') as ramo,
               nullif(upper(btrim(coalesce(x.situacao_erp, ''))), '') as situacao_erp
          from jsonb_to_recordset(p_linhas) as x(
                   codigo_erp text, razao_social text, nome_fantasia text, cnpj text,
                   ie text, cidade text, uf text, ramo text, situacao_erp text)
         where nullif(btrim(coalesce(x.codigo_erp, '')), '') is not null
           and nullif(btrim(coalesce(x.razao_social, '')), '') is not null
    ), gravados as (
        insert into public.recebimento_fornecedor as f
            (codigo_erp, razao_social, nome_fantasia, cnpj, ie, cidade, uf, ramo,
             situacao_erp, importado_em)
        select d.codigo_erp, d.razao_social, d.nome_fantasia, d.cnpj, d.ie, d.cidade,
               d.uf, d.ramo, d.situacao_erp, now()
          from dados d
        on conflict (codigo_erp) do update
            set razao_social  = excluded.razao_social,
                nome_fantasia = excluded.nome_fantasia,
                cnpj          = excluded.cnpj,
                ie            = excluded.ie,
                cidade        = excluded.cidade,
                uf            = excluded.uf,
                ramo          = excluded.ramo,
                situacao_erp  = excluded.situacao_erp,
                importado_em  = excluded.importado_em
        returning (xmax = 0) as novo
    )
    select count(*) filter (where novo), count(*) into v_novos, v_total from gravados;

    return jsonb_build_object('novos', v_novos, 'atualizados', v_total - v_novos);
end;
$fn$;

drop policy if exists recebimento_config_update on public.recebimento_config;
create policy recebimento_config_update on public.recebimento_config
    for update to authenticated
    using ((select public.recebimento_admin()))
    with check ((select public.recebimento_admin()));

drop policy if exists recebimento_tipo_admin on public.recebimento_tipo_veiculo;
create policy recebimento_tipo_admin on public.recebimento_tipo_veiculo
    for all to authenticated
    using ((select public.recebimento_admin()))
    with check ((select public.recebimento_admin()));

drop policy if exists recebimento_bloqueio_admin on public.recebimento_bloqueio;
create policy recebimento_bloqueio_admin on public.recebimento_bloqueio
    for all to authenticated
    using ((select public.recebimento_admin()))
    with check ((select public.recebimento_admin()));

drop policy if exists recebimento_fornecedor_select on public.recebimento_fornecedor;
create policy recebimento_fornecedor_select on public.recebimento_fornecedor
    for select to authenticated
    using (
        (select public.recebimento_operador())
        or (select public.has_department('portaria'))
        or id = (select public.recebimento_fornecedor_atual())
    );

drop policy if exists recebimento_acesso_select on public.recebimento_fornecedor_acesso;
create policy recebimento_acesso_select on public.recebimento_fornecedor_acesso
    for select to authenticated
    using (
        user_id = (select auth.uid())
        or (select public.recebimento_admin())
    );

drop policy if exists recebimento_agendamento_select on public.recebimento_agendamento;
create policy recebimento_agendamento_select on public.recebimento_agendamento
    for select to authenticated
    using (
        (select public.recebimento_operador())
        or (select public.has_department('portaria'))
        or fornecedor_id = (select public.recebimento_fornecedor_atual())
        or criado_por = (select auth.uid())
    );

drop policy if exists recebimento_evento_select on public.recebimento_evento;
create policy recebimento_evento_select on public.recebimento_evento
    for select to authenticated
    using (
        (select public.recebimento_operador())
        or (select public.has_department('portaria'))
    );

-- ---------------------------------------------------------------------------
-- 2. Visitas: controle de entrada e saida do prototipo
-- ---------------------------------------------------------------------------
alter table public.agendamento add column if not exists veiculo  text;
alter table public.agendamento add column if not exists cor      text;
alter table public.agendamento add column if not exists saida_em timestamptz;

comment on column public.agendamento.saida_em is
    'Saida registrada no Controle de portaria do Agendamento. Entrada = chegada_em.';

-- 6.11: uma visita por horario na empresa inteira. SECURITY DEFINER: quem so
-- enxerga as proprias visitas tambem precisa saber se o horario e de outro.
create or replace function public.agendamento_horario_ocupado(
    p_inicio  timestamptz,
    p_ignorar bigint default null
) returns boolean
language sql stable security definer set search_path = public
as $fn$
    select exists (
        select 1 from public.agendamento a
         where a.previsto_em = p_inicio
           and a.situacao in ('AGENDADO', 'CHEGOU')
           and (p_ignorar is null or a.id <> p_ignorar)
    );
$fn$;

-- Entrada (ou so os dados da chegada, se ja entrou). O instante e sempre o
-- do clique, nunca digitado (6.11).
create or replace function public.agendamento_visita_entrada(
    p_id         bigint,
    p_documento  text default null,
    p_placa      text default null,
    p_veiculo    text default null,
    p_cor        text default null,
    p_observacao text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.agendamento%rowtype;
    v_login text;
begin
    if not public.has_department('agendamento') and not public.has_department('portaria') then
        raise exception 'Sem permissão para registrar a entrada' using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Visita não encontrada' using errcode = 'no_data_found';
    end if;
    if v.situacao in ('CANCELADO', 'NAO_COMPARECEU') then
        raise exception 'Esta visita foi cancelada' using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set visitante_documento = nullif(upper(btrim(coalesce(p_documento, ''))), ''),
           placa               = nullif(upper(btrim(coalesce(p_placa, ''))), ''),
           veiculo             = nullif(upper(btrim(coalesce(p_veiculo, ''))), ''),
           cor                 = nullif(upper(btrim(coalesce(p_cor, ''))), ''),
           observacao          = nullif(btrim(coalesce(p_observacao, '')), ''),
           situacao            = 'CHEGOU',
           chegada_em          = coalesce(chegada_em, now()),
           recebido_por_login  = coalesce(recebido_por_login, v_login)
     where id = p_id;

    if v.chegada_em is null then
        perform public.portaria_log('ACESSO', 'VISITA - ENTRADA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    end if;

    return jsonb_build_object('ok', true, 'entrou_agora', v.chegada_em is null);
end;
$fn$;

create or replace function public.agendamento_visita_saida(p_id bigint, p_reabrir boolean default false)
returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v public.agendamento%rowtype;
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
        -- corrige saida registrada por engano
        update public.agendamento set saida_em = null where id = p_id;
        perform public.portaria_log('ACESSO', 'VISITA - SAIDA DESFEITA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    else
        if v.saida_em is not null then
            return;
        end if;
        update public.agendamento set saida_em = now() where id = p_id;
        perform public.portaria_log('ACESSO', 'VISITA - SAIDA', v.visitante_nome,
            coalesce(v.empresa, ''), jsonb_build_object('agendamento_id', p_id));
    end if;
end;
$fn$;

revoke execute on function public.agendamento_horario_ocupado(timestamptz, bigint) from public, anon;
revoke execute on function public.agendamento_visita_entrada(bigint, text, text, text, text, text) from public, anon;
revoke execute on function public.agendamento_visita_saida(bigint, boolean) from public, anon;
grant execute on function public.agendamento_horario_ocupado(timestamptz, bigint) to authenticated;
grant execute on function public.agendamento_visita_entrada(bigint, text, text, text, text, text) to authenticated;
grant execute on function public.agendamento_visita_saida(bigint, boolean) to authenticated;
