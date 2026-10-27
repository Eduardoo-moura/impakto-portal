-- ============================================================================
-- 0021 - RECEBIMENTO DE MERCADORIAS (modulo Recebimento)
--
-- Referencia: ESPECIFICACAO-MIGRACAO.md - prototipo HTML que guardava tudo no
-- localStorage. Daqui vem o que tem valor (regras, dados, fluxos, textos); a
-- implementacao foi descartada. Decisoes que divergem do prototipo estao em
-- docs/DECISOES.md secao 20.
--
-- Modulo proprio (/recebimento), separado do Agendamento de visitas.
--
-- Fluxo: o fornecedor agenda pelo portal e recebe um protocolo; a portaria faz
-- o check-in; o recebimento conduz a descarga ate a conclusao; qualquer pessoa
-- com o protocolo acompanha sem login.
--
-- Escrita SO por funcao: nenhuma policy de INSERT/UPDATE/DELETE nas tabelas de
-- agendamento e evento. Vaga na doca, protocolo, transicao permitida por perfil
-- e trilha precisam acontecer juntos, na mesma transacao.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Configuracao - uma linha so (D-27: deixa de ser por navegador)
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_config (
    id                     smallint primary key default 1 check (id = 1),
    horario_abertura       time not null default '08:00',
    horario_fechamento     time not null default '18:00',
    -- isodow: 1 = segunda ... 7 = domingo
    dias_uteis             smallint[] not null default '{1,2,3,4,5}',
    -- hora sem slot (almoco). Nulo = sem pausa.
    pausa_inicio           time default '12:00',
    pausa_fim              time default '13:00',
    vagas_doca             int not null default 12 check (vagas_doca > 0),
    antecedencia_horas     int not null default 24 check (antecedencia_horas >= 0),
    -- D-03: o prototipo cancelava 1 s depois do horario
    tolerancia_atraso_min  int not null default 30 check (tolerancia_atraso_min >= 0),
    limite_volumes_reforco int not null default 500 check (limite_volumes_reforco > 0),
    ajudantes_reforco      int not null default 3 check (ajudantes_reforco >= 0),
    atualizado_em          timestamptz not null default now(),
    atualizado_por_login   text,
    constraint ck_recebimento_config_horario
        check (horario_abertura < horario_fechamento),
    constraint ck_recebimento_config_pausa
        check (pausa_inicio is null or pausa_fim is null or pausa_inicio < pausa_fim)
);

insert into public.recebimento_config (id) values (1) on conflict (id) do nothing;

drop trigger if exists trg_recebimento_config_atualizado on public.recebimento_config;
create trigger trg_recebimento_config_atualizado
    before update on public.recebimento_config
    for each row execute function public.touch_atualizado_em();

-- ---------------------------------------------------------------------------
-- Tipos de veiculo: duracao da descarga e ajudantes base (D-26)
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_tipo_veiculo (
    id          smallint generated always as identity primary key,
    nome        text not null unique,
    duracao_min int  not null check (duracao_min > 0),
    ajudantes   int  not null check (ajudantes >= 0),
    ativo       boolean not null default true,
    ordem       int not null default 0
);

insert into public.recebimento_tipo_veiculo (nome, duracao_min, ajudantes, ordem) values
    ('CARRETA', 180, 3, 1),
    ('TOCO', 90, 2, 2),
    ('IVECO / VAN', 60, 1, 3)
on conflict (nome) do nothing;

-- ---------------------------------------------------------------------------
-- Datas sem recebimento: feriado, inventario, manutencao (D-17 / EV-2)
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_bloqueio (
    data             date primary key,
    motivo           text not null,
    criado_por_login text,
    criado_em        timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Fornecedores - base do ERP (relatorio Sifn061 / rel061). Somente leitura
-- para a operacao; quem escreve e a importacao.
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_fornecedor (
    id            bigint generated always as identity primary key,
    codigo_erp    text not null unique,
    razao_social  text not null,
    nome_fantasia text,
    cnpj          text,          -- so digitos: 14 = CNPJ, 11 = CPF
    ie            text,
    cidade        text,
    uf            text,
    ramo          text,
    situacao_erp  text,
    importado_em  timestamptz not null default now()
);

create index if not exists ix_recebimento_fornecedor_cnpj
    on public.recebimento_fornecedor (cnpj);
create index if not exists ix_recebimento_fornecedor_nome
    on public.recebimento_fornecedor (razao_social);

-- ---------------------------------------------------------------------------
-- Acesso do fornecedor ao portal. O fornecedor e usuario do Supabase Auth, mas
-- NAO tem perfil em `profiles`: nao e gente da casa, nao aparece em
-- /admin/usuarios e nao recebe departamento. O vinculo e esta tabela.
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_fornecedor_acesso (
    user_id           uuid primary key references auth.users(id) on delete cascade,
    fornecedor_id     bigint not null unique references public.recebimento_fornecedor(id),
    -- o login: o fornecedor digita o CNPJ
    cnpj              text not null unique,
    email_contato     text,
    ativo             boolean not null default true,
    trocar_senha      boolean not null default true,
    enviado_em        timestamptz not null default now(),
    enviado_por_login text,
    ultimo_acesso_em  timestamptz,
    criado_em         timestamptz not null default now()
);

-- O gatilho de perfil passa a ignorar o fornecedor. Mesmo corpo da 0001, com
-- o desvio no comeco.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
    if coalesce(new.raw_user_meta_data ->> 'tipo', '') = 'fornecedor' then
        return new;
    end if;

    insert into public.profiles (id, full_name, email, login, must_change_password)
    values (
        new.id,
        coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'nome'),
        new.email,
        upper(coalesce(new.raw_user_meta_data ->> 'login', split_part(new.email, '@', 1))),
        coalesce((new.raw_user_meta_data ->> 'must_change_password')::boolean, false)
    )
    on conflict (id) do update
        set email     = excluded.email,
            full_name = coalesce(excluded.full_name, public.profiles.full_name);
    return new;
end;
$fn$;

-- Fornecedor da sessao (null para quem nao e fornecedor ou esta desativado).
-- SECURITY DEFINER: e chamada dentro das policies.
create or replace function public.recebimento_fornecedor_atual()
returns bigint
language sql stable security definer set search_path = public
as $fn$
    select a.fornecedor_id
      from public.recebimento_fornecedor_acesso a
     where a.user_id = auth.uid() and a.ativo;
$fn$;

-- Login gravado na trilha: o do perfil, ou "FORNECEDOR <cnpj>".
create or replace function public.recebimento_login_atual()
returns text
language sql stable security definer set search_path = public
as $fn$
    select coalesce(
        (select p.login from public.profiles p where p.id = auth.uid()),
        (select 'FORNECEDOR ' || a.cnpj
           from public.recebimento_fornecedor_acesso a
          where a.user_id = auth.uid())
    );
$fn$;

-- ---------------------------------------------------------------------------
-- Agendamento de recebimento
--
-- D-01: fornecedor e transportadora sempre em colunas separadas - no prototipo
-- `empresa` mudava de significado conforme a origem.
-- D-02: nada e apagado; quem nao compareceu vira CANCELADO com motivo.
-- D-10: um carimbo por etapa, base dos indicadores de pontualidade.
-- ---------------------------------------------------------------------------
create table if not exists public.recebimento_agendamento (
    id                  bigint generated always as identity primary key,
    protocolo           text not null unique,
    origem              text not null check (origem in ('PORTAL', 'MANUAL')),

    fornecedor_id       bigint references public.recebimento_fornecedor(id),
    -- congelado, como os *_snapshot da portaria; no manual sem cadastro e o
    -- nome digitado
    fornecedor_nome     text not null,
    fornecedor_cnpj     text,

    carro_proprio       boolean not null default false,
    transportadora_nome text,
    transportadora_cnpj text,

    motorista_nome      text,
    motorista_telefone  text,
    placa               text,

    tipo_veiculo_id     smallint references public.recebimento_tipo_veiculo(id),
    veiculo             text not null,
    -- congelada na criacao: mudar a configuracao nao mexe na doca ja reservada
    duracao_min         int  not null check (duracao_min > 0),
    volumes             int  not null check (volumes > 0),
    -- gravado, nao recalculado: a regra pode mudar depois (6.5)
    ajudantes           int  not null check (ajudantes >= 0),

    -- horario de parede da portaria
    data                date not null,
    hora                time not null,

    status              text not null default 'AGENDADO'
        check (status in ('AGENDADO', 'PATIO', 'DESCARGA', 'CONCLUIDO', 'CANCELADO')),
    motivo_cancelamento text,

    numero_pedido       text,
    nota_fiscal         text,

    criado_por          uuid references auth.users(id) on delete set null,
    criado_por_login    text,
    criado_em           timestamptz not null default now(),
    atualizado_em       timestamptz not null default now(),

    chegada_em          timestamptz,
    inicio_descarga_em  timestamptz,
    concluido_em        timestamptz,
    cancelado_em        timestamptz,
    cancelado_por_login text
);

comment on table public.recebimento_agendamento is
    'Entregas agendadas na doca. Escrita somente pelas funcoes recebimento_*.';

create index if not exists ix_recebimento_agendamento_data
    on public.recebimento_agendamento (data, status);
create index if not exists ix_recebimento_agendamento_pendente
    on public.recebimento_agendamento (data, hora) where status = 'AGENDADO';
create index if not exists ix_recebimento_agendamento_fornecedor
    on public.recebimento_agendamento (fornecedor_id, data desc);

drop trigger if exists trg_recebimento_agendamento_atualizado on public.recebimento_agendamento;
create trigger trg_recebimento_agendamento_atualizado
    before update on public.recebimento_agendamento
    for each row execute function public.touch_atualizado_em();

-- Linha do tempo + auditoria (D-09). Append-only, como portaria_auditoria.
create table if not exists public.recebimento_evento (
    id             bigint generated always as identity primary key,
    agendamento_id bigint not null references public.recebimento_agendamento(id),
    status_de      text,
    status_para    text not null,
    usuario_id     uuid,
    usuario_login  text,
    ocorrido_em    timestamptz not null default now(),
    observacao     text
);

create index if not exists ix_recebimento_evento_agendamento
    on public.recebimento_evento (agendamento_id, ocorrido_em);

-- ---------------------------------------------------------------------------
-- Regras
-- ---------------------------------------------------------------------------

-- 6.5: acima do limite de volumes, reforco. `greatest` para nunca reduzir a
-- base de um veiculo que ja exige mais que o reforco.
create or replace function public.recebimento_ajudantes(p_base int, p_volumes int)
returns int
language sql stable set search_path = public
as $fn$
    select case
               when p_volumes > c.limite_volumes_reforco
                   then greatest(p_base, c.ajudantes_reforco)
               else p_base
           end
      from public.recebimento_config c
     where c.id = 1;
$fn$;

-- 6.6: ha vaga se, em cada meia hora da janela pedida, as janelas ja ocupadas
-- somam menos que as vagas. Concluir libera a vaga na hora, mesmo antes do
-- fim previsto. SECURITY DEFINER: o fornecedor nao enxerga o agendamento dos
-- outros, mas a vaga depende deles.
create or replace function public.recebimento_tem_vaga(
    p_data        date,
    p_hora        time,
    p_duracao_min int,
    p_ignorar_id  bigint default null
) returns boolean
language plpgsql stable security definer set search_path = public
as $fn$
declare
    v_vagas int;
    v_ini   int := (extract(epoch from p_hora) / 60)::int;
    v_fim   int := (extract(epoch from p_hora) / 60)::int + p_duracao_min;
    v_t     int;
    v_ocup  int;
begin
    select c.vagas_doca into v_vagas from public.recebimento_config c where c.id = 1;

    v_t := v_ini;
    while v_t < v_fim loop
        select count(*) into v_ocup
          from public.recebimento_agendamento a
         where a.data = p_data
           and a.status in ('AGENDADO', 'PATIO', 'DESCARGA')
           and (p_ignorar_id is null or a.id <> p_ignorar_id)
           and (extract(epoch from a.hora) / 60)::int <= v_t
           and (extract(epoch from a.hora) / 60)::int + a.duracao_min > v_t;

        if v_ocup >= v_vagas then
            return false;
        end if;
        v_t := v_t + 30;
    end loop;

    return true;
end;
$fn$;

-- 6.3 + 6.4 + 6.6: a grade de horarios de um dia para um tipo de veiculo.
-- `p_portal` aplica a antecedencia minima; o agendamento manual so recusa o
-- que ja passou.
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
       and not public.has_department('portaria') then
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

-- 6.8 com D-02/D-03: quem continua AGENDADO depois do horario + tolerancia vira
-- CANCELADO ("NAO COMPARECEU"). Roda na leitura, como no prototipo - e
-- idempotente, entao qualquer tela pode chamar.
create or replace function public.recebimento_expirar(p_fuso text default 'America/Sao_Paulo')
returns int
language plpgsql security definer set search_path = public
as $fn$
declare
    v_tol int;
    v_n   int;
begin
    select c.tolerancia_atraso_min into v_tol from public.recebimento_config c where c.id = 1;

    with vencidos as (
        update public.recebimento_agendamento a
           set status              = 'CANCELADO',
               motivo_cancelamento = 'NAO COMPARECEU',
               cancelado_em        = now(),
               cancelado_por_login = 'SISTEMA'
         where a.status = 'AGENDADO'
           and ((a.data + a.hora) at time zone p_fuso) + make_interval(mins => v_tol) < now()
        returning a.id
    ), eventos as (
        insert into public.recebimento_evento
            (agendamento_id, status_de, status_para, usuario_login, observacao)
        select v.id, 'AGENDADO', 'CANCELADO', 'SISTEMA', 'NAO COMPARECEU'
          from vencidos v
        returning 1
    )
    select count(*) into v_n from eventos;

    return v_n;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Criar. O fornecedor logado cria pelo portal (origem PORTAL, fornecedor da
-- sessao, antecedencia aplicada). Agendamento e portaria criam o manual.
--
-- D-06: a vaga e conferida de novo aqui, com trava por data - duas pessoas
-- nao levam a mesma ultima vaga.
-- D-04: `ja_chegou` cria direto no patio, para o caminhao que chegou sem aviso;
-- nesse caso nao ha horario a reservar, a doca ja esta ocupada de fato.
-- D-07: protocolo pela data de criacao, unico no banco.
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
    elsif public.has_department('recebimento') or public.has_department('portaria') then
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

-- ---------------------------------------------------------------------------
-- Mover no Kanban (D-08). Transicoes por perfil:
--   administrador (nivel 1 do recebimento) - qualquer coluna;
--   portaria - check-in (AGENDADO -> PATIO) e a correcao de volta;
--   equipe do recebimento (nivel 2) - entre PATIO, DESCARGA e CONCLUIDO,
--   inclusive para tras, para corrigir engano. Nunca entra nem sai de AGENDADO.
-- ---------------------------------------------------------------------------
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
    v_admin boolean := public.is_department_admin('recebimento');
    v_receb boolean := public.has_department('recebimento');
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

-- ---------------------------------------------------------------------------
-- Cancelar. O fornecedor cancela o proprio agendamento ainda nao recebido; o
-- administrador do recebimento cancela qualquer um (o "excluir" do prototipo,
-- sem apagar historico).
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_cancelar(
    p_id     bigint,
    p_motivo text default null
) returns void
language plpgsql security definer set search_path = public
as $fn$
declare
    v       public.recebimento_agendamento%rowtype;
    v_forn  bigint := public.recebimento_fornecedor_atual();
    v_admin boolean := public.is_department_admin('recebimento');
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

-- ---------------------------------------------------------------------------
-- Acompanhamento publico por protocolo (sem login). Expoe so o que a tela
-- mostra: nada de motorista, telefone, placa, pedido ou nota.
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_acompanhar(
    p_protocolo text,
    p_fuso      text default 'America/Sao_Paulo'
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_protocolo text := upper(btrim(coalesce(p_protocolo, '')));
    v           public.recebimento_agendamento%rowtype;
begin
    if v_protocolo !~ '^IMK-[0-9]{8}-[0-9]{4}$' then
        return null;
    end if;

    perform public.recebimento_expirar(p_fuso);

    select * into v from public.recebimento_agendamento a where a.protocolo = v_protocolo;
    if not found then
        return null;
    end if;

    return jsonb_build_object(
        'protocolo', v.protocolo,
        'fornecedor', v.fornecedor_nome,
        'veiculo', v.veiculo,
        'volumes', v.volumes,
        'ajudantes', v.ajudantes,
        'data', v.data,
        'hora', to_char(v.hora, 'HH24:MI'),
        'status', v.status,
        'motivo_cancelamento', v.motivo_cancelamento,
        'chegada_em', v.chegada_em,
        'inicio_descarga_em', v.inicio_descarga_em,
        'concluido_em', v.concluido_em,
        'cancelado_em', v.cancelado_em);
end;
$fn$;

-- Regras que as paginas publicas mostram: "Aberto agora", perguntas
-- frequentes e ajudantes por veiculo. Nada de vaga nem de agenda.
create or replace function public.recebimento_regras_publicas()
returns jsonb
language sql stable security definer set search_path = public
as $fn$
    select jsonb_build_object(
        'abertura', to_char(c.horario_abertura, 'HH24:MI'),
        'fechamento', to_char(c.horario_fechamento, 'HH24:MI'),
        'dias_uteis', c.dias_uteis,
        'antecedencia_horas', c.antecedencia_horas,
        'limite_volumes_reforco', c.limite_volumes_reforco,
        'ajudantes_reforco', c.ajudantes_reforco,
        'tipos', coalesce((
            select jsonb_agg(jsonb_build_object('nome', t.nome, 'ajudantes', t.ajudantes)
                             order by t.ordem)
              from public.recebimento_tipo_veiculo t
             where t.ativo), '[]'::jsonb))
      from public.recebimento_config c
     where c.id = 1;
$fn$;

-- ---------------------------------------------------------------------------
-- Fornecedores: busca paginada para a tela de acessos e importacao do ERP
-- ---------------------------------------------------------------------------
create or replace function public.recebimento_fornecedores(
    p_busca  text default null,
    p_filtro text default 'TODOS',
    p_limite int  default 25,
    p_offset int  default 0
) returns table (
    id                bigint,
    codigo_erp        text,
    razao_social      text,
    nome_fantasia     text,
    cnpj              text,
    ie                text,
    cidade            text,
    uf                text,
    ramo              text,
    situacao_erp      text,
    com_acesso        boolean,
    acesso_ativo      boolean,
    email_contato     text,
    enviado_em        timestamptz,
    enviado_por_login text,
    ultimo_acesso_em  timestamptz,
    total             bigint
)
language sql stable set search_path = public
as $fn$
    with termo as (
        select nullif(btrim(coalesce(p_busca, '')), '') as t,
               nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '') as digitos
    )
    select f.id, f.codigo_erp, f.razao_social, f.nome_fantasia, f.cnpj, f.ie,
           f.cidade, f.uf, f.ramo, f.situacao_erp,
           a.user_id is not null, coalesce(a.ativo, false), a.email_contato,
           a.enviado_em, a.enviado_por_login, a.ultimo_acesso_em,
           count(*) over ()
      from public.recebimento_fornecedor f
      left join public.recebimento_fornecedor_acesso a on a.fornecedor_id = f.id
     cross join termo
     where (termo.t is null
            or f.razao_social ilike '%' || termo.t || '%'
            or f.nome_fantasia ilike '%' || termo.t || '%'
            or f.cidade ilike '%' || termo.t || '%'
            or f.codigo_erp = termo.t
            or (termo.digitos is not null and length(termo.digitos) >= 4
                and f.cnpj like '%' || termo.digitos || '%'))
       and case upper(coalesce(p_filtro, 'TODOS'))
               when 'PENDENTES' then a.user_id is null
               when 'COM_ACESSO' then a.user_id is not null
               else true
           end
     order by f.razao_social
     limit greatest(least(p_limite, 200), 1)
    offset greatest(p_offset, 0);
$fn$;

create or replace function public.recebimento_importar_fornecedores(p_linhas jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v_novos int;
    v_total int;
begin
    if not public.is_department_admin('recebimento') then
        raise exception 'Somente o administrador do recebimento importa fornecedores'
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

-- ---------------------------------------------------------------------------
-- RLS. Helpers sempre embrulhados em (select ...) - ver 0019.
-- ---------------------------------------------------------------------------
alter table public.recebimento_config            enable row level security;
alter table public.recebimento_tipo_veiculo      enable row level security;
alter table public.recebimento_bloqueio          enable row level security;
alter table public.recebimento_fornecedor        enable row level security;
alter table public.recebimento_fornecedor_acesso enable row level security;
alter table public.recebimento_agendamento       enable row level security;
alter table public.recebimento_evento            enable row level security;

-- parametros: qualquer autenticado le (o fornecedor precisa para agendar);
-- so o nivel 1 do recebimento altera
drop policy if exists recebimento_config_select on public.recebimento_config;
create policy recebimento_config_select on public.recebimento_config
    for select to authenticated using (true);
drop policy if exists recebimento_config_update on public.recebimento_config;
create policy recebimento_config_update on public.recebimento_config
    for update to authenticated
    using ((select public.is_department_admin('recebimento')))
    with check ((select public.is_department_admin('recebimento')));

drop policy if exists recebimento_tipo_select on public.recebimento_tipo_veiculo;
create policy recebimento_tipo_select on public.recebimento_tipo_veiculo
    for select to authenticated using (true);
drop policy if exists recebimento_tipo_admin on public.recebimento_tipo_veiculo;
create policy recebimento_tipo_admin on public.recebimento_tipo_veiculo
    for all to authenticated
    using ((select public.is_department_admin('recebimento')))
    with check ((select public.is_department_admin('recebimento')));

drop policy if exists recebimento_bloqueio_select on public.recebimento_bloqueio;
create policy recebimento_bloqueio_select on public.recebimento_bloqueio
    for select to authenticated using (true);
drop policy if exists recebimento_bloqueio_admin on public.recebimento_bloqueio;
create policy recebimento_bloqueio_admin on public.recebimento_bloqueio
    for all to authenticated
    using ((select public.is_department_admin('recebimento')))
    with check ((select public.is_department_admin('recebimento')));

drop policy if exists recebimento_fornecedor_select on public.recebimento_fornecedor;
create policy recebimento_fornecedor_select on public.recebimento_fornecedor
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or id = (select public.recebimento_fornecedor_atual())
    );

-- o proprio fornecedor le o seu acesso; o nivel 1 le todos. Escrita so pelo
-- servidor (service role), que tambem mexe no Auth.
drop policy if exists recebimento_acesso_select on public.recebimento_fornecedor_acesso;
create policy recebimento_acesso_select on public.recebimento_fornecedor_acesso
    for select to authenticated
    using (
        user_id = (select auth.uid())
        or (select public.is_department_admin('recebimento'))
    );

drop policy if exists recebimento_agendamento_select on public.recebimento_agendamento;
create policy recebimento_agendamento_select on public.recebimento_agendamento
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
        or fornecedor_id = (select public.recebimento_fornecedor_atual())
    );

drop policy if exists recebimento_evento_select on public.recebimento_evento;
create policy recebimento_evento_select on public.recebimento_evento
    for select to authenticated
    using (
        (select public.has_department('recebimento'))
        or (select public.has_department('portaria'))
    );

-- revoke antes dos grants: o Supabase concede tudo a anon/authenticated por
-- padrao (ver 0013/0014)
revoke all on public.recebimento_config            from anon, authenticated;
revoke all on public.recebimento_tipo_veiculo      from anon, authenticated;
revoke all on public.recebimento_bloqueio          from anon, authenticated;
revoke all on public.recebimento_fornecedor        from anon, authenticated;
revoke all on public.recebimento_fornecedor_acesso from anon, authenticated;
revoke all on public.recebimento_agendamento       from anon, authenticated;
revoke all on public.recebimento_evento            from anon, authenticated;

grant select, update on public.recebimento_config to authenticated;
grant select, insert, update on public.recebimento_tipo_veiculo to authenticated;
grant select, insert, delete on public.recebimento_bloqueio to authenticated;
grant select on public.recebimento_fornecedor to authenticated;
grant select on public.recebimento_fornecedor_acesso to authenticated;
grant select on public.recebimento_agendamento to authenticated;
grant select on public.recebimento_evento to authenticated;

-- funcoes: o padrao do Postgres e EXECUTE para PUBLIC
revoke execute on function public.recebimento_fornecedor_atual() from public, anon;
revoke execute on function public.recebimento_login_atual() from public, anon;
revoke execute on function public.recebimento_ajudantes(int, int) from public, anon;
revoke execute on function public.recebimento_tem_vaga(date, time, int, bigint) from public, anon;
revoke execute on function public.recebimento_slots(date, smallint, boolean, text) from public, anon;
revoke execute on function public.recebimento_expirar(text) from public, anon;
revoke execute on function public.recebimento_criar(jsonb, text) from public, anon;
revoke execute on function public.recebimento_mover(bigint, text, text) from public, anon;
revoke execute on function public.recebimento_cancelar(bigint, text) from public, anon;
revoke execute on function public.recebimento_fornecedores(text, text, int, int) from public, anon;
revoke execute on function public.recebimento_importar_fornecedores(jsonb) from public, anon;

grant execute on function public.recebimento_fornecedor_atual() to authenticated;
grant execute on function public.recebimento_login_atual() to authenticated;
grant execute on function public.recebimento_ajudantes(int, int) to authenticated;
grant execute on function public.recebimento_tem_vaga(date, time, int, bigint) to authenticated;
grant execute on function public.recebimento_slots(date, smallint, boolean, text) to authenticated;
grant execute on function public.recebimento_expirar(text) to authenticated;
grant execute on function public.recebimento_criar(jsonb, text) to authenticated;
grant execute on function public.recebimento_mover(bigint, text, text) to authenticated;
grant execute on function public.recebimento_cancelar(bigint, text) to authenticated;
grant execute on function public.recebimento_fornecedores(text, text, int, int) to authenticated;
grant execute on function public.recebimento_importar_fornecedores(jsonb) to authenticated;

-- publicas: acompanhamento por protocolo e regras de funcionamento
grant execute on function public.recebimento_acompanhar(text, text) to anon, authenticated;
grant execute on function public.recebimento_regras_publicas() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: Kanban e portal do fornecedor atualizam sem recarregar
-- ---------------------------------------------------------------------------
do $do$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        if not exists (
            select 1 from pg_publication_tables
             where pubname = 'supabase_realtime'
               and schemaname = 'public'
               and tablename = 'recebimento_agendamento'
        ) then
            alter publication supabase_realtime add table public.recebimento_agendamento;
        end if;
    else
        raise notice 'publication supabase_realtime inexistente - ignorado';
    end if;
end;
$do$;

-- ---------------------------------------------------------------------------
-- O modulo. Separado do Agendamento (visitas): quem recebe carga nao e quem
-- agenda visita, e o nivel 1/2 de cada setor quer dizer coisas diferentes.
--   nivel 1 (admin)    = administrador: tudo, fornecedores e configuracoes;
--   nivel 2 (operador) = equipe do recebimento: descarga ate a conclusao.
-- A portaria faz o check-in pelo proprio modulo, sem precisar deste setor.
-- ---------------------------------------------------------------------------
insert into public.departments (slug, name, description, icone, ordem, active) values
    ('recebimento', 'Recebimento',
     'Agendamento de entregas, doca e portal do fornecedor', 'recebimento', 8, true)
on conflict (slug) do nothing;
