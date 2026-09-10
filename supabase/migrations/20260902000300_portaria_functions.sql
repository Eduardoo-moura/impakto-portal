-- ============================================================================
-- 0003 - MODULO PORTARIA (regras de negocio no banco)
--
-- As operacoes que tocam mais de uma tabela vivem aqui, e nao no front, por
-- tres motivos: atomicidade, auditoria garantida e validacao que o cliente nao
-- pode pular (PROJETO-WEB secao 8, "Regras de validacao no servidor").
-- Todas SECURITY INVOKER: o RLS do usuario continua valendo dentro delas.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- CPF: modulo 11 nos dois digitos verificadores, rejeita digitos repetidos.
-- Porta direta de Mascaras.cs / Documento.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_cpf_valido(p_doc text)
returns boolean language plpgsql immutable as $fn$
declare
    v_num text := regexp_replace(coalesce(p_doc, ''), '[^0-9]', '', 'g');
    v_soma int;
    v_dig int;
    i int;
begin
    if length(v_num) <> 11 then
        return false;
    end if;
    if v_num ~ '^(.)\1{10}$' then
        return false;   -- 00000000000, 11111111111, ...
    end if;

    v_soma := 0;
    for i in 1..9 loop
        v_soma := v_soma + substr(v_num, i, 1)::int * (11 - i);
    end loop;
    v_dig := 11 - (v_soma % 11);
    if v_dig >= 10 then v_dig := 0; end if;
    if v_dig <> substr(v_num, 10, 1)::int then
        return false;
    end if;

    v_soma := 0;
    for i in 1..10 loop
        v_soma := v_soma + substr(v_num, i, 1)::int * (12 - i);
    end loop;
    v_dig := 11 - (v_soma % 11);
    if v_dig >= 10 then v_dig := 0; end if;

    return v_dig = substr(v_num, 11, 1)::int;
end;
$fn$;

create or replace function public.portaria_tipo_documento(p_doc text)
returns text language sql immutable as $fn$
    select case
        when public.portaria_cpf_valido(p_doc) then 'CPF'
        when length(regexp_replace(coalesce(p_doc, ''), '[^0-9]', '', 'g')) <= 10
             and public.portaria_norm_documento(p_doc) <> '' then 'RG'
        else 'OUTRO'
    end;
$fn$;

-- ---------------------------------------------------------------------------
-- Auditoria. Nunca derruba a operacao de negocio (PROJETO-WEB 4.7).
-- ---------------------------------------------------------------------------
create or replace function public.portaria_log(
    p_tipo     text,
    p_acao     text,
    p_registro text default null,
    p_detalhe  text default null,
    p_dados    jsonb default null
) returns void language plpgsql as $fn$
declare
    v_login text;
    v_nome  text;
begin
    begin
        select p.login, coalesce(p.full_name, p.login)
          into v_login, v_nome
          from public.profiles p
         where p.id = auth.uid();

        insert into public.portaria_auditoria
            (usuario_id, usuario_login, usuario_nome, tipo, acao, registro, detalhe, dados)
        values
            (auth.uid(), v_login, v_nome, p_tipo, p_acao, p_registro, p_detalhe, p_dados);
    exception when others then
        -- auditoria que derruba a operacao vira incentivo para desliga-la
        raise notice 'falha ao gravar auditoria: %', sqlerrm;
    end;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Upserts de cadastro
-- ---------------------------------------------------------------------------
create or replace function public.portaria_upsert_empresa(p_nome text)
returns bigint language plpgsql as $fn$
declare
    v_id bigint;
begin
    if public.portaria_norm_texto(p_nome) = '' then
        return null;
    end if;
    insert into public.portaria_empresa as e (nome)
    values (btrim(p_nome))
    on conflict (nome_norm) do update set nome = e.nome   -- no-op: so devolve o id
    returning e.id into v_id;
    return v_id;
end;
$fn$;

create or replace function public.portaria_upsert_tipo_veiculo(p_nome text)
returns bigint language plpgsql as $fn$
declare
    v_alias text := public.portaria_norm_texto(p_nome);
    v_id bigint;
begin
    if v_alias = '' then
        return null;
    end if;

    -- 1) de-para (resolve '3/4.', 'FIORINO ' com espaco, etc.)
    select tipo_id into v_id from public.portaria_tipo_veiculo_alias where alias = v_alias;
    if v_id is not null then
        return v_id;
    end if;

    -- 2) tipo ja cadastrado
    select id into v_id from public.portaria_tipo_veiculo where nome = v_alias;
    if v_id is not null then
        return v_id;
    end if;

    -- 3) tipo novo digitado pelo porteiro: entra na tabela ja normalizado,
    --    para nao repetir a cauda longa de TIPOVEICULO do desktop.
    insert into public.portaria_tipo_veiculo as t (nome) values (v_alias)
    on conflict (nome) do update set nome = t.nome
    returning t.id into v_id;
    return v_id;
end;
$fn$;

create or replace function public.portaria_upsert_pessoa(
    p_documento  text,
    p_nome       text,
    p_celular    text default null,
    p_empresa_id bigint default null
) returns bigint language plpgsql as $fn$
declare
    v_id bigint;
begin
    if public.portaria_norm_documento(p_documento) = '' then
        return null;
    end if;

    insert into public.portaria_pessoa as pe (documento, nome, celular, empresa_id, tipo_documento)
    values (
        btrim(p_documento),
        coalesce(nullif(btrim(p_nome), ''), '(SEM NOME)'),
        nullif(btrim(coalesce(p_celular, '')), ''),
        p_empresa_id,
        public.portaria_tipo_documento(p_documento)
    )
    on conflict (documento_norm) do update
        set nome          = coalesce(nullif(btrim(excluded.nome), '(SEM NOME)'), pe.nome),
            celular       = coalesce(excluded.celular, pe.celular),
            empresa_id    = coalesce(excluded.empresa_id, pe.empresa_id),
            atualizado_em = now()
    returning pe.id into v_id;

    return v_id;
end;
$fn$;

create or replace function public.portaria_upsert_veiculo(p_placa text, p_tipo_id bigint)
returns bigint language plpgsql as $fn$
declare
    v_id bigint;
begin
    if btrim(coalesce(p_placa, '')) = '' then
        return null;
    end if;

    -- 'S/ PLACA' e outras fora de padrao continuam validas: a portaria precisa
    -- registrar veiculo sem placa (PROJETO-WEB 4.1).
    insert into public.portaria_veiculo as v (placa, tipo_id)
    values (btrim(p_placa), p_tipo_id)
    on conflict (placa_norm) do update
        set placa   = excluded.placa,                       -- mantem a grafia mais recente
            tipo_id = coalesce(excluded.tipo_id, v.tipo_id)
    returning v.id into v_id;

    return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- GRADE DO MOVIMENTO
-- Duas origens somadas (PROJETO-WEB 4.5):
--   1. tudo que entrou hoje;
--   2. tudo sem saida nos ultimos p_dias dias.
-- A data e sempre avaliada no fuso da portaria - o bug de DATE('now') em UTC
-- deixava a grade vazia depois das 21 h, no meio do turno da madrugada.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_grade(
    p_dias int  default 3,
    p_fuso text default 'America/Sao_Paulo'
) returns table (
    id                bigint,
    entrada_em        timestamptz,
    saida_em          timestamptz,
    documento         text,
    nome              text,
    celular           text,
    acompanhantes     text,
    qtd_acompanhantes int,
    placa             text,
    tipo_veiculo      text,
    prestador         boolean,
    agregado          boolean,
    empresa           text,
    usuario_entrada   text,
    pendencia_antiga  boolean
) language sql stable as $fn$
    with hoje as (
        select (now() at time zone p_fuso)::date as d
    )
    select
        a.id,
        a.entrada_em,
        a.saida_em,
        a.documento_snapshot,
        a.nome_snapshot,
        a.celular_snapshot,
        (select string_agg(ac.nome_snapshot, ', ' order by ac.ordem)
           from public.portaria_acesso_acompanhante ac where ac.acesso_id = a.id),
        (select count(*)::int
           from public.portaria_acesso_acompanhante ac where ac.acesso_id = a.id),
        a.placa_snapshot,
        a.tipo_veiculo_snapshot,
        a.prestador,
        a.agregado,
        a.empresa_snapshot,
        a.usuario_entrada_login,
        ((a.entrada_em at time zone p_fuso)::date < hoje.d) as pendencia_antiga
    from public.portaria_acesso a
    cross join hoje
    where a.entrada_em is not null           -- deixa de fora a importacao legada sem data
      and (
            (a.entrada_em at time zone p_fuso)::date = hoje.d
         or (a.saida_em is null
             and (a.entrada_em at time zone p_fuso)::date >= hoje.d - (greatest(p_dias, 1) - 1))
      )
    order by a.entrada_em desc;
$fn$;

-- ---------------------------------------------------------------------------
-- BUSCA / PRE-PREENCHIMENTO - traz a visita mais recente
-- ---------------------------------------------------------------------------
create or replace function public.portaria_ultima_visita(
    p_placa     text default null,
    p_documento text default null
) returns jsonb language plpgsql stable as $fn$
declare
    v_placa text := public.portaria_norm_placa(p_placa);
    v_doc   text := public.portaria_norm_documento(p_documento);
    v_row   public.portaria_acesso%rowtype;
    v_acomp jsonb;
begin
    if v_placa = '' and v_doc = '' then
        return null;
    end if;

    select a.* into v_row
      from public.portaria_acesso a
      left join public.portaria_veiculo v on v.id = a.veiculo_id
      left join public.portaria_pessoa  p on p.id = a.pessoa_id
     where (v_placa <> '' and (v.placa_norm = v_placa
                               or public.portaria_norm_placa(a.placa_snapshot) = v_placa))
        or (v_doc  <> '' and (p.documento_norm = v_doc
                               or public.portaria_norm_documento(a.documento_snapshot) = v_doc))
     order by a.entrada_em desc nulls last, a.id desc
     limit 1;

    if not found then
        return null;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
               'documento', ac.documento_snapshot,
               'nome',      ac.nome_snapshot,
               'ordem',     ac.ordem
           ) order by ac.ordem), '[]'::jsonb)
      into v_acomp
      from public.portaria_acesso_acompanhante ac
     where ac.acesso_id = v_row.id;

    return jsonb_build_object(
        'acesso_id',     v_row.id,
        'documento',     v_row.documento_snapshot,
        'nome',          v_row.nome_snapshot,
        'celular',       v_row.celular_snapshot,
        'placa',         v_row.placa_snapshot,
        'tipo_veiculo',  v_row.tipo_veiculo_snapshot,
        'empresa',       v_row.empresa_snapshot,
        'prestador',     v_row.prestador,
        'agregado',      v_row.agregado,
        'entrada_em',    v_row.entrada_em,
        'acompanhantes', v_acomp
    );
end;
$fn$;

create or replace function public.portaria_historico(
    p_placa     text default null,
    p_documento text default null,
    p_limite    int  default 50
) returns table (
    id           bigint,
    entrada_em   timestamptz,
    saida_em     timestamptz,
    nome         text,
    documento    text,
    placa        text,
    tipo_veiculo text,
    empresa      text
) language sql stable as $fn$
    select a.id, a.entrada_em, a.saida_em, a.nome_snapshot, a.documento_snapshot,
           a.placa_snapshot, a.tipo_veiculo_snapshot, a.empresa_snapshot
      from public.portaria_acesso a
      left join public.portaria_veiculo v on v.id = a.veiculo_id
      left join public.portaria_pessoa  p on p.id = a.pessoa_id
     where (public.portaria_norm_placa(p_placa) <> ''
            and (v.placa_norm = public.portaria_norm_placa(p_placa)
                 or public.portaria_norm_placa(a.placa_snapshot) = public.portaria_norm_placa(p_placa)))
        or (public.portaria_norm_documento(p_documento) <> ''
            and (p.documento_norm = public.portaria_norm_documento(p_documento)
                 or public.portaria_norm_documento(a.documento_snapshot) = public.portaria_norm_documento(p_documento)))
     order by a.entrada_em desc nulls last, a.id desc
     limit greatest(coalesce(p_limite, 50), 1);
$fn$;

-- ---------------------------------------------------------------------------
-- REGISTRAR ENTRADA
-- ---------------------------------------------------------------------------
create or replace function public.portaria_registrar_entrada(p_dados jsonb)
returns bigint language plpgsql as $fn$
declare
    v_nome      text := public.portaria_norm_texto(p_dados ->> 'nome');
    v_doc       text := btrim(upper(coalesce(p_dados ->> 'documento', '')));
    v_celular   text := btrim(coalesce(p_dados ->> 'celular', ''));
    v_placa     text := btrim(upper(coalesce(p_dados ->> 'placa', '')));
    v_tipo      text := public.portaria_norm_texto(p_dados ->> 'tipo_veiculo');
    v_empresa   text := public.portaria_norm_texto(p_dados ->> 'empresa');
    v_empresa_id bigint;
    v_tipo_id    bigint;
    v_pessoa_id  bigint;
    v_veiculo_id bigint;
    v_acesso_id  bigint;
    v_login      text;
    v_item       jsonb;
    v_ordem      int := 0;
    v_qtd        int := 0;
begin
    -- obrigatorios (Frm_Veiculo.btn_Salvar, passos 1 e 2)
    if v_nome = '' then
        raise exception 'NOME e obrigatorio' using errcode = 'check_violation';
    end if;
    if public.portaria_norm_documento(v_doc) = '' then
        raise exception 'RG/CPF e obrigatorio' using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    v_empresa_id := public.portaria_upsert_empresa(v_empresa);
    v_tipo_id    := public.portaria_upsert_tipo_veiculo(v_tipo);
    v_pessoa_id  := public.portaria_upsert_pessoa(v_doc, v_nome, v_celular, v_empresa_id);
    v_veiculo_id := public.portaria_upsert_veiculo(v_placa, v_tipo_id);

    insert into public.portaria_acesso (
        pessoa_id, veiculo_id, empresa_id,
        nome_snapshot, documento_snapshot, celular_snapshot,
        placa_snapshot, empresa_snapshot, tipo_veiculo_snapshot,
        entrada_em, saida_em, prestador, agregado,
        usuario_entrada_id, usuario_entrada_login, origem
    ) values (
        v_pessoa_id, v_veiculo_id, v_empresa_id,
        v_nome, v_doc, nullif(v_celular, ''),
        nullif(v_placa, ''), nullif(v_empresa, ''), nullif(v_tipo, ''),
        now(), null,
        case when p_dados ->> 'prestador' is null then null
             else (p_dados ->> 'prestador')::boolean end,
        case when p_dados ->> 'agregado' is null then null
             else (p_dados ->> 'agregado')::boolean end,
        auth.uid(), v_login, 'WEB'
    ) returning id into v_acesso_id;

    -- acompanhantes: colecao sem limite fixo, compactada sem buracos
    for v_item in select * from jsonb_array_elements(coalesce(p_dados -> 'acompanhantes', '[]'::jsonb))
    loop
        if public.portaria_norm_texto(v_item ->> 'nome') <> ''
           or public.portaria_norm_documento(v_item ->> 'documento') <> '' then
            v_ordem := v_ordem + 1;
            insert into public.portaria_acesso_acompanhante
                (acesso_id, pessoa_id, documento_snapshot, nome_snapshot, ordem)
            values (
                v_acesso_id,
                public.portaria_upsert_pessoa(v_item ->> 'documento', v_item ->> 'nome'),
                nullif(btrim(upper(coalesce(v_item ->> 'documento', ''))), ''),
                public.portaria_norm_texto(v_item ->> 'nome'),
                v_ordem
            );
        end if;
    end loop;
    v_qtd := v_ordem;

    perform public.portaria_log(
        'VEICULO', 'ENTRADA REGISTRADA',
        coalesce(nullif(v_placa, ''), '(sem placa)'),
        v_nome || case when v_qtd > 0 then ' (+' || v_qtd || ' ajudante(s))' else '' end,
        jsonb_build_object('acesso_id', v_acesso_id, 'documento', v_doc, 'empresa', v_empresa)
    );

    return v_acesso_id;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- REGISTRAR SAIDA
-- Retorna { ok, conflito, saida_anterior }. O desktop deixava sobrescrever sem
-- perguntar; aqui a sobrescrita exige p_forcar (PROJETO-WEB 4.5).
-- ---------------------------------------------------------------------------
create or replace function public.portaria_registrar_saida(
    p_acesso_id bigint,
    p_forcar    boolean default false
) returns jsonb language plpgsql as $fn$
declare
    v_row   public.portaria_acesso%rowtype;
    v_login text;
    v_agora timestamptz := now();
begin
    select * into v_row from public.portaria_acesso where id = p_acesso_id for update;
    if not found then
        raise exception 'Registro de acesso % nao encontrado', p_acesso_id
            using errcode = 'no_data_found';
    end if;

    if v_row.saida_em is not null and not coalesce(p_forcar, false) then
        return jsonb_build_object('ok', false, 'conflito', true,
                                  'saida_anterior', v_row.saida_em);
    end if;

    if v_row.entrada_em is not null and v_agora < v_row.entrada_em then
        raise exception 'A saida nao pode ser anterior a entrada'
            using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_acesso
       set saida_em            = v_agora,
           usuario_saida_id    = auth.uid(),
           usuario_saida_login = v_login
     where id = p_acesso_id;

    perform public.portaria_log(
        'VEICULO',
        case when v_row.saida_em is null then 'SAIDA REGISTRADA' else 'SAIDA SOBRESCRITA' end,
        coalesce(nullif(v_row.placa_snapshot, ''), '(sem placa)'),
        v_row.nome_snapshot
            || case when v_row.saida_em is not null
                    then ' | saida anterior: ' || to_char(v_row.saida_em, 'DD/MM/YYYY HH24:MI:SS')
                    else '' end,
        jsonb_build_object('acesso_id', p_acesso_id, 'saida_anterior', v_row.saida_em)
    );

    return jsonb_build_object('ok', true, 'conflito', false,
                              'saida_anterior', v_row.saida_em, 'saida_em', v_agora);
end;
$fn$;

-- ---------------------------------------------------------------------------
-- MERCADORIAS
-- ---------------------------------------------------------------------------
create or replace function public.portaria_mercadoria_registrar(p_dados jsonb)
returns bigint language plpgsql as $fn$
declare
    v_dest    text := public.portaria_norm_texto(p_dados ->> 'destinatario');
    v_empresa text := public.portaria_norm_texto(p_dados ->> 'empresa');
    v_id      bigint;
    v_login   text;
    v_nome    text;
begin
    if v_dest = '' then
        raise exception 'DESTINATARIO e obrigatorio' using errcode = 'check_violation';
    end if;

    select p.login, coalesce(p.full_name, p.login) into v_login, v_nome
      from public.profiles p where p.id = auth.uid();

    insert into public.portaria_mercadoria (
        destinatario, empresa_id, empresa_snapshot, entregador, observacao,
        usuario_registro_id, usuario_registro_login, recebedor
    ) values (
        v_dest,
        public.portaria_upsert_empresa(v_empresa),
        nullif(v_empresa, ''),
        nullif(public.portaria_norm_texto(p_dados ->> 'entregador'), ''),
        nullif(btrim(coalesce(p_dados ->> 'observacao', '')), ''),
        auth.uid(), v_login, v_nome
    ) returning id into v_id;

    perform public.portaria_log('MERCADORIA', 'CHEGADA REGISTRADA', v_id::text,
        v_dest || case when v_empresa <> '' then ' | ' || v_empresa else '' end);

    return v_id;
end;
$fn$;

create or replace function public.portaria_mercadoria_entregar(
    p_id           bigint,
    p_retirado_por text
) returns void language plpgsql as $fn$
declare
    v_row   public.portaria_mercadoria%rowtype;
    v_quem  text := public.portaria_norm_texto(p_retirado_por);
    v_login text;
begin
    if v_quem = '' then
        raise exception 'Informe quem esta retirando' using errcode = 'check_violation';
    end if;

    select * into v_row from public.portaria_mercadoria where id = p_id for update;
    if not found then
        raise exception 'Mercadoria % nao encontrada', p_id using errcode = 'no_data_found';
    end if;
    if v_row.entregue_em is not null then
        raise exception 'Esta mercadoria ja foi entregue em %',
            to_char(v_row.entregue_em, 'DD/MM/YYYY HH24:MI') using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_mercadoria
       set entregue_em           = now(),
           retirado_por          = v_quem,
           usuario_entrega_id    = auth.uid(),
           usuario_entrega_login = v_login
     where id = p_id;

    perform public.portaria_log('MERCADORIA', 'ENTREGA CONFIRMADA', p_id::text,
        v_row.destinatario || ' | retirado por ' || v_quem);
end;
$fn$;

create or replace function public.portaria_mercadoria_desfazer_entrega(p_id bigint)
returns void language plpgsql as $fn$
declare
    v_row public.portaria_mercadoria%rowtype;
begin
    select * into v_row from public.portaria_mercadoria where id = p_id for update;
    if not found then
        raise exception 'Mercadoria % nao encontrada', p_id using errcode = 'no_data_found';
    end if;
    if v_row.entregue_em is null then
        raise exception 'Esta mercadoria nao esta entregue' using errcode = 'check_violation';
    end if;

    update public.portaria_mercadoria
       set entregue_em = null, retirado_por = null,
           usuario_entrega_id = null, usuario_entrega_login = null
     where id = p_id;

    -- operacao reversivel, mas rastreada (PROJETO-WEB 4.6)
    perform public.portaria_log('MERCADORIA', 'ENTREGA DESFEITA', p_id::text,
        v_row.destinatario
            || ' | havia sido retirada por ' || coalesce(v_row.retirado_por, '?')
            || ' em ' || to_char(v_row.entregue_em, 'DD/MM/YYYY HH24:MI')
            || ' | liberada por ' || coalesce(v_row.usuario_entrega_login, '?'),
        jsonb_build_object('retirado_por', v_row.retirado_por,
                           'entregue_em', v_row.entregue_em,
                           'usuario_entrega', v_row.usuario_entrega_login));
end;
$fn$;

-- ---------------------------------------------------------------------------
-- RESUMO DO TURNO (mostrado apos a troca de usuario)
-- ---------------------------------------------------------------------------
create or replace function public.portaria_resumo(p_fuso text default 'America/Sao_Paulo')
returns jsonb language sql stable as $fn$
    select jsonb_build_object(
        'entradas_hoje', (
            select count(*) from public.portaria_acesso a
             where (a.entrada_em at time zone p_fuso)::date = (now() at time zone p_fuso)::date),
        'dentro_agora', (
            select count(*) from public.portaria_acesso a
             where a.saida_em is null and a.entrada_em is not null),
        'mercadorias_pendentes', (
            select count(*) from public.portaria_mercadoria m where m.entregue_em is null)
    );
$fn$;
