-- ============================================================================
-- 0006 - CHAVES DE API
--
-- Permite que um sistema externo (ERP, Power BI, planilha) leia os dados de um
-- modulo por HTTP, sem usuario e sem senha de gente.
--
-- Premissas de seguranca, todas deliberadas:
--   * o token NAO e guardado - so o SHA-256 dele. Perdeu, gera outro.
--   * a chave nasce presa a UM modulo e a UM escopo. Nao existe chave "de tudo".
--   * so administrador da plataforma cria, ve e revoga (decisao do usuario).
--   * a coluna `hash` nao e concedida a `authenticated`: nem o admin a le pela
--     aplicacao. So a rota da API, que roda com service role, a compara.
--   * toda requisicao passa por um limite por minuto, contado no proprio banco.
-- ============================================================================

create table if not exists public.api_chave (
    id                 uuid primary key default gen_random_uuid(),
    nome               text not null,
    department_id      uuid not null references public.departments(id) on delete cascade,

    -- primeiros caracteres do token, so para o administrador reconhecer a chave
    prefixo            text not null,
    hash               text not null unique,      -- sha256 hex do token completo
    escopo             text not null default 'leitura'
                       check (escopo in ('leitura', 'escrita')),

    ativo              boolean not null default true,
    expira_em          timestamptz,

    criado_por         uuid references public.profiles(id),
    criado_por_login   text,
    criado_em          timestamptz not null default now(),

    ultimo_uso_em      timestamptz,
    ultimo_uso_ip      text,
    total_requisicoes  bigint not null default 0,

    -- janela fixa de 1 minuto para o limite de requisicoes
    janela_inicio      timestamptz,
    janela_contador    int not null default 0,

    revogada_em        timestamptz,
    revogada_por_login text
);

comment on column public.api_chave.hash is
    'SHA-256 do token. O token em si aparece uma unica vez, na criacao.';

create index if not exists ix_api_chave_departamento
    on public.api_chave (department_id, criado_em desc);

alter table public.api_chave enable row level security;

drop policy if exists api_chave_admin on public.api_chave;
create policy api_chave_admin on public.api_chave
    for all to authenticated
    using (public.is_platform_admin())
    with check (public.is_platform_admin());

-- Concessao por coluna: `hash` fica de fora de proposito.
grant select (
    id, nome, department_id, prefixo, escopo, ativo, expira_em,
    criado_por, criado_por_login, criado_em, ultimo_uso_em, ultimo_uso_ip,
    total_requisicoes, revogada_em, revogada_por_login
) on public.api_chave to authenticated;
grant insert, update on public.api_chave to authenticated;
revoke all on public.api_chave from anon;

-- ---------------------------------------------------------------------------
-- Autenticacao da chave. Chamada pela rota da API com service role.
-- Faz tudo numa ida so: valida, conta a requisicao e devolve o escopo.
-- ---------------------------------------------------------------------------
create or replace function public.api_chave_autenticar(
    p_hash   text,
    p_ip     text default null,
    p_limite int default 120          -- requisicoes por minuto, por chave
) returns jsonb
language plpgsql security definer set search_path = public
as $fn$
declare
    v         public.api_chave%rowtype;
    v_slug    text;
    v_agora   timestamptz := now();
    v_contador int;
begin
    select * into v from public.api_chave where hash = p_hash for update;

    -- mensagem unica para chave inexistente e revogada: nao ajuda quem tenta
    -- adivinhar token a saber que chegou perto
    if not found or not v.ativo or v.revogada_em is not null then
        return jsonb_build_object('ok', false, 'motivo', 'chave_invalida');
    end if;

    if v.expira_em is not null and v.expira_em < v_agora then
        return jsonb_build_object('ok', false, 'motivo', 'chave_expirada');
    end if;

    if v.janela_inicio is null or v.janela_inicio < v_agora - interval '1 minute' then
        v_contador := 1;
        update public.api_chave
           set janela_inicio = v_agora, janela_contador = 1
         where id = v.id;
    else
        v_contador := v.janela_contador + 1;
        update public.api_chave set janela_contador = v_contador where id = v.id;
    end if;

    update public.api_chave
       set ultimo_uso_em     = v_agora,
           ultimo_uso_ip     = coalesce(p_ip, ultimo_uso_ip),
           total_requisicoes = total_requisicoes + 1
     where id = v.id;

    if v_contador > p_limite then
        return jsonb_build_object('ok', false, 'motivo', 'limite_excedido',
                                  'limite', p_limite);
    end if;

    select d.slug into v_slug
      from public.departments d
     where d.id = v.department_id and d.active;

    if v_slug is null then
        return jsonb_build_object('ok', false, 'motivo', 'modulo_inativo');
    end if;

    return jsonb_build_object(
        'ok', true,
        'chave_id', v.id,
        'nome', v.nome,
        'modulo', v_slug,
        'escopo', v.escopo,
        'restantes', greatest(p_limite - v_contador, 0)
    );
end;
$fn$;

revoke execute on function public.api_chave_autenticar(text, text, int) from anon, authenticated;
