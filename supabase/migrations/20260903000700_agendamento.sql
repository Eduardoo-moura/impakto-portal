-- ============================================================================
-- 0007 - AGENDAMENTO DE VISITAS
--
-- O modulo foi removido do desktop (commit f87a624) e a tabela antiga ficou
-- orfa. PROJETO-WEB 3.5: "se o agendamento voltar, volta com requisito proprio
-- e modelagem nova". E o que este arquivo faz - nada e herdado da tabela velha.
--
-- Fluxo: quem espera a visita agenda (Compras espera um fornecedor, RH espera
-- um candidato); a portaria consulta quem vem hoje e, na chegada, registra a
-- entrada ja pre-preenchida.
-- ============================================================================

create table if not exists public.agendamento (
    id bigint generated always as identity primary key,

    -- quem vem
    visitante_nome      text not null,
    visitante_documento text,
    visitante_documento_norm text
        generated always as (public.portaria_norm_documento(visitante_documento)) stored,
    visitante_telefone  text,
    empresa             text,
    placa               text,
    placa_norm          text
        generated always as (public.portaria_norm_placa(placa)) stored,

    -- quando
    previsto_em         timestamptz not null,
    -- fim da janela; nulo = hora exata, sem tolerancia declarada
    previsto_ate        timestamptz,

    -- quem espera
    anfitriao_id        uuid references public.profiles(id),
    anfitriao_login     text,
    anfitriao_nome      text,      -- congelado, como na auditoria
    department_id       uuid references public.departments(id),

    motivo              text,
    observacao          text,

    situacao            text not null default 'AGENDADO'
        check (situacao in ('AGENDADO', 'CHEGOU', 'CANCELADO', 'NAO_COMPARECEU')),

    -- preenchidos quando a portaria registra a entrada
    acesso_id           bigint references public.portaria_acesso(id),
    chegada_em          timestamptz,
    recebido_por_login  text,

    cancelado_em        timestamptz,
    cancelado_por_login text,
    motivo_cancelamento text,

    criado_por          uuid references public.profiles(id),
    criado_por_login    text,
    criado_em           timestamptz not null default now(),
    atualizado_em       timestamptz not null default now(),

    constraint ck_agendamento_janela
        check (previsto_ate is null or previsto_ate >= previsto_em),
    constraint ck_agendamento_chegada
        check ((situacao <> 'CHEGOU') or (chegada_em is not null))
);

comment on table public.agendamento is
    'Visitas esperadas. Quem agenda e o setor que recebe; quem consulta e a portaria.';

create index if not exists ix_agendamento_previsto
    on public.agendamento (previsto_em);
create index if not exists ix_agendamento_pendente
    on public.agendamento (previsto_em) where situacao = 'AGENDADO';
create index if not exists ix_agendamento_criador
    on public.agendamento (criado_por, previsto_em desc);
create index if not exists ix_agendamento_documento
    on public.agendamento (visitante_documento_norm);
create index if not exists ix_agendamento_placa
    on public.agendamento (placa_norm);

-- Gatilho proprio: `touch_updated_at()` e da tabela profiles, cuja coluna se
-- chama `updated_at`. Aqui a coluna e `atualizado_em`.
create or replace function public.touch_atualizado_em()
returns trigger language plpgsql as $tg$
begin
    new.atualizado_em = now();
    return new;
end;
$tg$;

drop trigger if exists trg_agendamento_atualizado on public.agendamento;
create trigger trg_agendamento_atualizado
    before update on public.agendamento
    for each row execute function public.touch_atualizado_em();

-- ---------------------------------------------------------------------------
-- RLS
--
-- Agendar e ato de quem espera a visita, seja de qual setor for - por isso o
-- INSERT e de qualquer usuario ativo, e nao de um departamento so.
-- Ler tudo e privilegio de quem opera o portao (portaria) e de quem cuida da
-- agenda (agendamento); os demais enxergam apenas o que agendaram.
-- ---------------------------------------------------------------------------
alter table public.agendamento enable row level security;

drop policy if exists agendamento_select on public.agendamento;
create policy agendamento_select on public.agendamento
    for select to authenticated
    using (
        criado_por = auth.uid()
        or anfitriao_id = auth.uid()
        or public.has_department('portaria')
        or public.has_department('agendamento')
    );

drop policy if exists agendamento_insert on public.agendamento;
create policy agendamento_insert on public.agendamento
    for insert to authenticated
    with check (criado_por = auth.uid());

-- Quem agendou corrige o proprio agendamento. A portaria NAO altera dados da
-- visita pela policy: a chegada passa pela funcao abaixo, que so mexe na
-- situacao. Assim ninguem reescreve o que o outro setor combinou.
drop policy if exists agendamento_update on public.agendamento;
create policy agendamento_update on public.agendamento
    for update to authenticated
    using (criado_por = auth.uid() or public.is_department_admin('agendamento'))
    with check (criado_por = auth.uid() or public.is_department_admin('agendamento'));

grant select, insert, update on public.agendamento to authenticated;
revoke all on public.agendamento from anon;

-- ---------------------------------------------------------------------------
-- Agenda que a portaria ve.
-- Traz a janela de p_dias a frente MAIS os atrasados ainda em aberto - quem
-- foi agendado para ontem e nao chegou continua na tela, senao o porteiro
-- recebe a visita sem saber que ela era esperada.
-- ---------------------------------------------------------------------------
create or replace function public.agendamento_agenda(
    p_dias int  default 1,
    p_fuso text default 'America/Sao_Paulo'
) returns table (
    id                  bigint,
    visitante_nome      text,
    visitante_documento text,
    visitante_telefone  text,
    empresa             text,
    placa               text,
    previsto_em         timestamptz,
    previsto_ate        timestamptz,
    anfitriao_nome      text,
    anfitriao_login     text,
    setor               text,
    motivo              text,
    observacao          text,
    situacao            text,
    atrasado            boolean,
    acesso_id           bigint,
    chegada_em          timestamptz
) language sql stable as $fn$
    with hoje as (select (now() at time zone p_fuso)::date as d)
    select
        a.id, a.visitante_nome, a.visitante_documento, a.visitante_telefone,
        a.empresa, a.placa, a.previsto_em, a.previsto_ate,
        a.anfitriao_nome, a.anfitriao_login,
        d.name, a.motivo, a.observacao, a.situacao,
        (a.situacao = 'AGENDADO'
         and (a.previsto_em at time zone p_fuso)::date < hoje.d) as atrasado,
        a.acesso_id, a.chegada_em
    from public.agendamento a
    cross join hoje
    left join public.departments d on d.id = a.department_id
    where
        -- a janela pedida
        ((a.previsto_em at time zone p_fuso)::date
             between hoje.d and hoje.d + greatest(p_dias, 1) - 1)
        -- e o passado que ficou em aberto
        or (a.situacao = 'AGENDADO'
            and (a.previsto_em at time zone p_fuso)::date < hoje.d)
    order by a.previsto_em;
$fn$;

-- ---------------------------------------------------------------------------
-- Chegada. So a portaria executa, e so mexe na situacao - nunca nos dados da
-- visita, que sao do setor que agendou.
-- SECURITY DEFINER porque a policy de UPDATE nao alcanca a portaria.
-- ---------------------------------------------------------------------------
create or replace function public.agendamento_marcar_chegada(
    p_id        bigint,
    p_acesso_id bigint default null
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v      public.agendamento%rowtype;
    v_login text;
begin
    if not public.has_department('portaria') then
        raise exception 'Somente a portaria registra a chegada'
            using errcode = 'insufficient_privilege';
    end if;

    select * into v from public.agendamento where id = p_id for update;
    if not found then
        raise exception 'Agendamento % nao encontrado', p_id using errcode = 'no_data_found';
    end if;
    if v.situacao = 'CANCELADO' then
        raise exception 'Este agendamento foi cancelado' using errcode = 'check_violation';
    end if;
    if v.situacao = 'CHEGOU' then
        return jsonb_build_object('ok', false, 'motivo', 'ja_registrado',
                                  'chegada_em', v.chegada_em);
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao           = 'CHEGOU',
           chegada_em         = now(),
           acesso_id          = coalesce(p_acesso_id, acesso_id),
           recebido_por_login = v_login
     where id = p_id;

    perform public.portaria_log(
        'ACESSO', 'VISITA AGENDADA RECEBIDA', v.visitante_nome,
        coalesce(v.empresa, '') ||
        case when v.anfitriao_nome is not null then ' | anfitriao: ' || v.anfitriao_nome else '' end,
        jsonb_build_object('agendamento_id', p_id, 'acesso_id', p_acesso_id));

    return jsonb_build_object('ok', true);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Cancelamento: de quem agendou (a policy de UPDATE ja garante), com motivo.
-- ---------------------------------------------------------------------------
create or replace function public.agendamento_cancelar(
    p_id     bigint,
    p_motivo text default null
) returns void language plpgsql as $fn$
declare
    v_login text;
begin
    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.agendamento
       set situacao            = 'CANCELADO',
           cancelado_em        = now(),
           cancelado_por_login = v_login,
           motivo_cancelamento = nullif(btrim(coalesce(p_motivo, '')), '')
     where id = p_id and situacao = 'AGENDADO';

    if not found then
        raise exception 'Agendamento nao encontrado ou ja encerrado'
            using errcode = 'no_data_found';
    end if;
end;
$fn$;

-- push para a portaria: a agenda muda enquanto o turno corre
do $do$
begin
    begin
        alter publication supabase_realtime add table public.agendamento;
    exception when duplicate_object then null;
    end;
exception when undefined_object then
    raise notice 'publication supabase_realtime inexistente - ignorado';
end;
$do$;
