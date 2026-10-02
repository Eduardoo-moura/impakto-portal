-- ============================================================================
-- 0020 - RETIRAR A FOTO DO CADASTRO DO MOTORISTA
--
-- A 0013 deixou a foto sem UPDATE nem DELETE: foto errada se corrigia tirando
-- outra. A operacao pediu para RETIRAR a foto do cadastro - foto de outra
-- pessoa, foto ruim sem webcam a mao para substituir, motorista que pediu.
--
-- Retirar nao e apagar. Os acessos antigos apontam para a foto por
-- `pessoa_foto_id`, e o acesso e documento historico (PROJETO-WEB 6.3): a
-- entrada do mes passado continua mostrando o rosto que foi conferido no
-- portao. Entao:
--
--   * a foto ganha `retirada_em`, e a linha e o arquivo ficam;
--   * a vigente passa a ser a mais recente NAO retirada - se havia uma
--     anterior, ela volta a valer; retirar de novo tira tambem essa;
--   * entrada nova nao se vincula a foto retirada (gatilho reescrito abaixo).
--
-- Continua sem policy de UPDATE na tabela. A retirada passa por esta funcao,
-- que e a unica porta e sempre audita. Qualquer porteiro pode, como apagar foto
-- de mercadoria (0009) e como tirar foto nova, que ja substitui a vigente:
-- quem responde pelo ato e a trilha.
-- ============================================================================

alter table public.portaria_pessoa_foto
    add column if not exists retirada_em         timestamptz,
    add column if not exists retirada_por_id     uuid references public.profiles(id),
    add column if not exists retirada_por_login  text;

comment on column public.portaria_pessoa_foto.retirada_em is
    'Foto retirada do cadastro: deixa de ser a vigente, mas os acessos que ja apontam para ela continuam mostrando-a.';

-- "a vigente" agora so olha as nao retiradas
drop index if exists public.ix_portaria_pessoa_foto_vigente;
create index if not exists ix_portaria_pessoa_foto_vigente
    on public.portaria_pessoa_foto (pessoa_id, criado_em desc, id desc)
    where retirada_em is null;

-- ---------------------------------------------------------------------------
-- Entrada nova aponta para a vigente: a mais recente nao retirada
-- ---------------------------------------------------------------------------
create or replace function public.portaria_acesso_vincular_foto()
returns trigger language plpgsql as $fn$
begin
    if new.pessoa_foto_id is null then
        select f.id into new.pessoa_foto_id
          from public.portaria_pessoa_foto f
         where f.pessoa_id = new.pessoa_id
           and f.retirada_em is null
         order by f.criado_em desc, f.id desc
         limit 1;
    end if;
    return new;
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Retirar. SECURITY DEFINER porque a tabela nao tem UPDATE para ninguem; a
-- checagem de departamento e feita aqui dentro.
-- ---------------------------------------------------------------------------
create or replace function public.portaria_pessoa_foto_retirar(
    p_foto_id bigint
) returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
    v_foto   public.portaria_pessoa_foto%rowtype;
    v_pessoa public.portaria_pessoa%rowtype;
    v_login  text;
begin
    if not public.has_department('portaria') then
        raise exception 'Sem acesso a portaria'
            using errcode = 'insufficient_privilege';
    end if;

    select * into v_foto from public.portaria_pessoa_foto where id = p_foto_id for update;
    if not found then
        raise exception 'Foto % nao encontrada', p_foto_id using errcode = 'no_data_found';
    end if;
    if v_foto.retirada_em is not null then
        raise exception 'Esta foto ja foi retirada do cadastro' using errcode = 'check_violation';
    end if;

    select * into v_pessoa from public.portaria_pessoa where id = v_foto.pessoa_id;
    select p.login into v_login from public.profiles p where p.id = auth.uid();

    update public.portaria_pessoa_foto
       set retirada_em        = now(),
           retirada_por_id    = auth.uid(),
           retirada_por_login = v_login
     where id = p_foto_id;

    perform public.portaria_log(
        'VEICULO', 'FOTO DO MOTORISTA RETIRADA',
        v_pessoa.documento,
        v_pessoa.nome,
        jsonb_build_object('pessoa_id', v_foto.pessoa_id, 'foto_id', p_foto_id,
                           'caminho', v_foto.caminho, 'criada_em', v_foto.criado_em,
                           'criada_por', v_foto.usuario_login)
    );
end;
$fn$;

revoke execute on function public.portaria_pessoa_foto_retirar(bigint) from public, anon;
grant execute on function public.portaria_pessoa_foto_retirar(bigint) to authenticated;
