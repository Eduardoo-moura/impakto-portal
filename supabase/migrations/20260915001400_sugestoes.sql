-- ============================================================================
-- 0014 - SUGESTOES DO PESSOAL
--
-- Um botao flutuante em toda tela logada abre um formulario curto: quem usa o
-- sistema no dia a dia diz o que melhoraria. O administrador da plataforma le,
-- muda a situacao e responde; quem sugeriu ve a resposta no mesmo botao.
--
-- Tabela de plataforma, sem prefixo de modulo: a sugestao pode ser sobre
-- qualquer tela. `modulo` guarda de onde ela veio (primeiro trecho da URL).
-- ============================================================================

create table if not exists public.sugestao (
    id                   bigint generated always as identity primary key,
    autor_id             uuid not null references public.profiles(id),
    -- snapshot: a sugestao continua dizendo quem escreveu se o login mudar
    autor_login          text,
    autor_nome           text,
    -- primeiro trecho da URL onde foi aberta: portaria, compras, portal, admin
    modulo               text not null check (modulo ~ '^[a-z0-9-]{1,40}$'),
    pagina               text check (char_length(pagina) <= 300),
    texto                text not null check (char_length(texto) between 10 and 2000),
    situacao             text not null default 'NOVA'
                         check (situacao in ('NOVA', 'EM_ANALISE', 'FEITA', 'RECUSADA')),
    resposta             text check (char_length(resposta) <= 2000),
    respondida_em        timestamptz,
    respondida_por_login text,
    criado_em            timestamptz not null default now(),
    atualizado_em        timestamptz not null default now()
);

create index if not exists ix_sugestao_autor
    on public.sugestao (autor_id, criado_em desc);

create index if not exists ix_sugestao_situacao
    on public.sugestao (situacao, criado_em desc);

-- ---------------------------------------------------------------------------
-- Quem escreveu e o que o autor controla sao decididos AQUI, e nao pelo
-- cliente. Sem isto, um POST direto na API gravaria sugestao em nome de outra
-- pessoa, ou ja nascida FEITA e respondida.
-- ---------------------------------------------------------------------------
create or replace function public.sugestao_antes_gravar()
returns trigger language plpgsql as $fn$
declare
    v_login text;
    v_nome  text;
begin
    select p.login, coalesce(p.full_name, p.login)
      into v_login, v_nome
      from public.profiles p
     where p.id = auth.uid();

    if tg_op = 'INSERT' then
        new.autor_id             := auth.uid();
        new.autor_login          := v_login;
        new.autor_nome           := v_nome;
        new.texto                := btrim(new.texto);
        new.situacao             := 'NOVA';
        new.resposta             := null;
        new.respondida_em        := null;
        new.respondida_por_login := null;
        new.criado_em            := now();
    elsif new.situacao is distinct from old.situacao
       or new.resposta is distinct from old.resposta then
        new.resposta             := nullif(btrim(new.resposta), '');
        new.respondida_em        := now();
        new.respondida_por_login := v_login;
    end if;

    new.atualizado_em := now();
    return new;
end;
$fn$;

drop trigger if exists trg_sugestao_antes_gravar on public.sugestao;
create trigger trg_sugestao_antes_gravar
    before insert or update on public.sugestao
    for each row execute function public.sugestao_antes_gravar();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.sugestao enable row level security;

-- Quem escreveu ve as suas; o administrador da plataforma ve todas.
drop policy if exists sugestao_select on public.sugestao;
create policy sugestao_select on public.sugestao
    for select to authenticated
    using (autor_id = auth.uid() or public.is_platform_admin());

-- Qualquer pessoa ativa sugere - nao depende de departamento.
drop policy if exists sugestao_insert on public.sugestao;
create policy sugestao_insert on public.sugestao
    for insert to authenticated
    with check (
        exists (select 1 from public.profiles p where p.id = auth.uid() and p.active)
    );

-- So o administrador da plataforma trata. O que ele pode mudar e limitado por
-- coluna, nos grants abaixo.
drop policy if exists sugestao_update on public.sugestao;
create policy sugestao_update on public.sugestao
    for update to authenticated
    using (public.is_platform_admin())
    with check (public.is_platform_admin());

-- Sem DELETE: sugestao recusada continua na lista, com a resposta.
--
-- revoke antes dos grants, pelo mesmo motivo da 0013: o Supabase concede tudo
-- a anon e authenticated em tabela nova, e grant so soma. Os grants por coluna
-- fazem o banco recusar mudar texto, autor ou modulo - ate para o admin.
revoke all on public.sugestao from anon, authenticated;
grant select on public.sugestao to authenticated;
grant insert (modulo, pagina, texto) on public.sugestao to authenticated;
grant update (situacao, resposta) on public.sugestao to authenticated;
