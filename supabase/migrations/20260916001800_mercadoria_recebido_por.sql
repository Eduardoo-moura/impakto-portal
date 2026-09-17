-- ============================================================================
-- 0018 - MERCADORIA: "RECEBIDO POR" DIGITADO PELO PORTEIRO
--
-- Ate aqui `recebedor` era preenchido sozinho com o nome do perfil logado. Na
-- guarita o computador fica logado num usuario do turno e quem pega o pacote
-- na mao e outra pessoa - o nome gravado nao dizia quem recebeu. Agora quem
-- recebe digita o proprio nome no campo RECEBIDO POR.
--
-- O login continua gravado a parte em `usuario_registro_login`: o nome digitado
-- diz quem recebeu, o login diz de qual sessao saiu o registro.
--
-- Sem o campo (cliente antigo durante o deploy), cai no nome do perfil, como
-- antes. A obrigatoriedade mora na tela e na acao do servidor.
-- ============================================================================

create or replace function public.portaria_mercadoria_registrar(p_dados jsonb)
returns bigint language plpgsql as $fn$
declare
    v_dest      text := public.portaria_norm_texto(p_dados ->> 'destinatario');
    v_empresa   text := public.portaria_norm_texto(p_dados ->> 'empresa');
    v_recebedor text := public.portaria_norm_texto(p_dados ->> 'recebedor');
    v_id        bigint;
    v_login     text;
    v_nome      text;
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
        auth.uid(), v_login,
        coalesce(nullif(v_recebedor, ''), v_nome)
    ) returning id into v_id;

    perform public.portaria_log('MERCADORIA', 'CHEGADA REGISTRADA', v_id::text,
        v_dest || case when v_empresa <> '' then ' | ' || v_empresa else '' end
               || ' | recebido por: ' || coalesce(nullif(v_recebedor, ''), v_nome, '-'));

    return v_id;
end;
$fn$;
