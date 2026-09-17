-- ============================================================================
-- 0013 - FOTO DO MOTORISTA
--
-- A portaria confere o rosto de quem entra: foto pela webcam do balcao ou
-- anexada de um arquivo, no proprio formulario de entrada.
--
-- A foto e do CADASTRO da pessoa, nao do acesso. O mesmo motorista volta toda
-- semana; fotografar a cada entrada gastaria ~18 MB/dia de Storage para guardar
-- o mesmo rosto.
--
-- Mas o acesso e documento historico (PROJETO-WEB 6.3). Se a foto nova
-- substituisse a antiga, a entrada do ano passado passaria a mostrar o rosto de
-- hoje. Entao:
--
--   * foto nao se edita nem se apaga - foto nova e linha nova;
--   * a vigente e a mais recente da pessoa;
--   * cada acesso grava `pessoa_foto_id`: a foto que valia quando entrou.
--
-- Opcional: webcam quebrada ou permissao negada nao param o portao.
-- ============================================================================

create table if not exists public.portaria_pessoa_foto (
    id            bigint generated always as identity primary key,
    pessoa_id     bigint not null references public.portaria_pessoa(id),
    -- caminho dentro do bucket: pessoas/<pessoa_id>/<uuid>.webp
    caminho       text not null unique,
    origem        text not null check (origem in ('WEBCAM', 'ARQUIVO')),
    bytes         int,
    largura       int,
    altura        int,
    usuario_id    uuid references public.profiles(id),
    usuario_login text,
    criado_em     timestamptz not null default now()
);

-- "a vigente" e sempre esta consulta: a mais recente da pessoa
create index if not exists ix_portaria_pessoa_foto_vigente
    on public.portaria_pessoa_foto (pessoa_id, criado_em desc, id desc);

alter table public.portaria_pessoa_foto enable row level security;

drop policy if exists portaria_pessoa_foto_select on public.portaria_pessoa_foto;
create policy portaria_pessoa_foto_select on public.portaria_pessoa_foto
    for select to authenticated
    using (public.has_department('portaria'));

drop policy if exists portaria_pessoa_foto_insert on public.portaria_pessoa_foto;
create policy portaria_pessoa_foto_insert on public.portaria_pessoa_foto
    for insert to authenticated
    with check (public.has_department('portaria'));

-- Sem UPDATE e sem DELETE, de proposito. A foto de mercadoria se apaga (0009)
-- porque nada aponta para ela; esta e referenciada pelos acessos, e apagar
-- quebraria o historico. Foto errada se corrige tirando outra.
--
-- O revoke vem ANTES do grant. O Supabase concede tudo a anon e authenticated
-- em tabela nova do schema public (default privileges), e grant so soma: sem o
-- revoke, a unica barreira seria a falta de policy - e TRUNCATE nem passa por
-- RLS.
revoke all on public.portaria_pessoa_foto from anon, authenticated;
grant select, insert on public.portaria_pessoa_foto to authenticated;

-- O arquivo vai para o mesmo bucket privado das mercadorias. As policies de
-- storage.objects da 0008 valem para o bucket inteiro e ja cobrem pessoas/.

-- ---------------------------------------------------------------------------
-- A foto que valia na entrada
-- ---------------------------------------------------------------------------
alter table public.portaria_acesso
    add column if not exists pessoa_foto_id bigint
        references public.portaria_pessoa_foto(id);

comment on column public.portaria_acesso.pessoa_foto_id is
    'Foto do cadastro vigente quando a pessoa entrou. Snapshot, como nome_snapshot.';

-- Gatilho, e nao uma copia inteira de portaria_registrar_entrada nesta
-- migration: vale para qualquer insert em portaria_acesso sem reescrever a
-- funcao de entrada.
create or replace function public.portaria_acesso_vincular_foto()
returns trigger language plpgsql as $fn$
begin
    if new.pessoa_foto_id is null then
        select f.id into new.pessoa_foto_id
          from public.portaria_pessoa_foto f
         where f.pessoa_id = new.pessoa_id
         order by f.criado_em desc, f.id desc
         limit 1;
    end if;
    return new;
end;
$fn$;

drop trigger if exists trg_portaria_acesso_vincular_foto on public.portaria_acesso;
create trigger trg_portaria_acesso_vincular_foto
    before insert on public.portaria_acesso
    for each row execute function public.portaria_acesso_vincular_foto();

-- ---------------------------------------------------------------------------
-- Registrar foto nova. O arquivo ja subiu do navegador direto para o Storage;
-- aqui entram a linha, o vinculo com a entrada e a auditoria - numa transacao.
--
-- SECURITY INVOKER (o padrao): o RLS da portaria vale para o insert e para o
-- update do acesso. Update barrado pelo RLS nao levanta erro, so nao encontra
-- linha - por isso o `if not found`, que desfaz a foto junto.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_pessoa_foto_registrar(
    p_pessoa_id bigint,
    p_caminho   text,
    p_origem    text,
    p_bytes     int    default null,
    p_largura   int    default null,
    p_altura    int    default null,
    p_acesso_id bigint default null
) returns bigint language plpgsql as $fn$
declare
    v_pessoa public.portaria_pessoa%rowtype;
    v_login  text;
    v_foto   bigint;
begin
    select * into v_pessoa from public.portaria_pessoa where id = p_pessoa_id;
    if not found then
        raise exception 'Pessoa % nao encontrada', p_pessoa_id using errcode = 'no_data_found';
    end if;

    -- o caminho e montado pelo cliente: confirma que aponta para esta pessoa
    if coalesce(p_caminho, '') not like 'pessoas/' || p_pessoa_id || '/%' then
        raise exception 'Caminho de arquivo invalido' using errcode = 'check_violation';
    end if;

    select p.login into v_login from public.profiles p where p.id = auth.uid();

    insert into public.portaria_pessoa_foto
        (pessoa_id, caminho, origem, bytes, largura, altura, usuario_id, usuario_login)
    values
        -- largura/altura 0 = a compressao nao rolou no navegador: desconhecido
        (p_pessoa_id, p_caminho, p_origem, p_bytes,
         nullif(p_largura, 0), nullif(p_altura, 0), auth.uid(), v_login)
    returning id into v_foto;

    if p_acesso_id is not null then
        update public.portaria_acesso
           set pessoa_foto_id = v_foto
         where id = p_acesso_id
           and pessoa_id = p_pessoa_id;
        if not found then
            raise exception 'Entrada % nao e desta pessoa ou nao pode ser alterada', p_acesso_id
                using errcode = 'check_violation';
        end if;
    end if;

    perform public.portaria_log(
        'VEICULO', 'FOTO DO MOTORISTA',
        v_pessoa.documento,
        v_pessoa.nome,
        jsonb_build_object('pessoa_id', p_pessoa_id, 'foto_id', v_foto,
                           'acesso_id', p_acesso_id, 'origem', p_origem,
                           'caminho', p_caminho)
    );

    return v_foto;
end;
$fn$;
