-- ============================================================================
-- 0008 - FOTO DA MERCADORIA
--
-- PROJETO-WEB 5.2 lista foto como ganho que so a web viabiliza; o prompt de
-- migracao autoriza o Storage "somente se realmente necessario". Aqui e: foto
-- de encomenda e prova do que chegou e do estado em que chegou.
--
-- Colecao, nao coluna: uma encomenda rende a foto do volume, a da etiqueta e,
-- as vezes, a da avaria. Mesmo principio de portaria_acesso_acompanhante.
-- ============================================================================

create table if not exists public.portaria_mercadoria_foto (
    id            bigint generated always as identity primary key,
    mercadoria_id bigint not null
                  references public.portaria_mercadoria(id) on delete cascade,
    -- caminho dentro do bucket: mercadorias/<mercadoria_id>/<uuid>.jpg
    caminho       text not null unique,
    bytes         int,
    largura       int,
    altura        int,
    usuario_id    uuid references public.profiles(id),
    usuario_login text,
    criado_em     timestamptz not null default now()
);

create index if not exists ix_portaria_foto_mercadoria
    on public.portaria_mercadoria_foto (mercadoria_id, criado_em);

alter table public.portaria_mercadoria_foto enable row level security;

drop policy if exists portaria_foto_select on public.portaria_mercadoria_foto;
create policy portaria_foto_select on public.portaria_mercadoria_foto
    for select to authenticated
    using (public.has_department('portaria'));

drop policy if exists portaria_foto_insert on public.portaria_mercadoria_foto;
create policy portaria_foto_insert on public.portaria_mercadoria_foto
    for insert to authenticated
    with check (public.has_department('portaria'));

-- Foto e prova: apagar e privilegio de nivel 1, e fica na auditoria.
-- Nao existe policy de UPDATE - foto nao se edita, se substitui.
drop policy if exists portaria_foto_delete on public.portaria_mercadoria_foto;
create policy portaria_foto_delete on public.portaria_mercadoria_foto
    for delete to authenticated
    using (public.is_department_admin('portaria'));

grant select, insert, delete on public.portaria_mercadoria_foto to authenticated;
revoke all on public.portaria_mercadoria_foto from anon;

-- ---------------------------------------------------------------------------
-- Bucket PRIVADO. Nada de bucket publico: a etiqueta do volume costuma trazer
-- nome e endereco de funcionario, que e dado pessoal (LGPD, PROJETO-WEB 10).
-- O acesso e sempre por URL assinada de curta duracao.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'portaria-fotos', 'portaria-fotos', false,
    10485760,                                   -- 10 MB: o original de iPhone cabe
    -- heic/heif entram porque nem todo navegador decodifica esse formato para
    -- comprimir; nesse caso o original sobe como veio, e melhor aceitar
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do update
    set public             = false,
        file_size_limit    = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "portaria fotos leitura" on storage.objects;
create policy "portaria fotos leitura" on storage.objects
    for select to authenticated
    using (bucket_id = 'portaria-fotos' and public.has_department('portaria'));

drop policy if exists "portaria fotos envio" on storage.objects;
create policy "portaria fotos envio" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'portaria-fotos' and public.has_department('portaria'));

drop policy if exists "portaria fotos exclusao" on storage.objects;
create policy "portaria fotos exclusao" on storage.objects
    for delete to authenticated
    using (bucket_id = 'portaria-fotos' and public.is_department_admin('portaria'));

-- Realtime: o computador do balcao acende "1 foto recebida" assim que o
-- celular termina o envio, sem ninguem recarregar nada.
do $do$
begin
    begin
        alter publication supabase_realtime add table public.portaria_mercadoria_foto;
    exception when duplicate_object then null;
    end;
exception when undefined_object then
    raise notice 'publication supabase_realtime inexistente - ignorado';
end;
$do$;
