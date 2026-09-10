-- ============================================================================
-- 0004 - MODULO PORTARIA (RLS e privilegios)
--
-- Regra geral: quem tem o departamento 'portaria' opera; quem e admin do
-- departamento (nivel 1 do desktop) tambem le a auditoria e administra gente.
-- Esconder o botao nao e autorizacao (PROJETO-WEB 4.9): a barreira e aqui.
-- ============================================================================

alter table public.portaria_empresa              enable row level security;
alter table public.portaria_pessoa               enable row level security;
alter table public.portaria_tipo_veiculo         enable row level security;
alter table public.portaria_tipo_veiculo_alias   enable row level security;
alter table public.portaria_veiculo              enable row level security;
alter table public.portaria_acesso               enable row level security;
alter table public.portaria_acesso_acompanhante  enable row level security;
alter table public.portaria_mercadoria           enable row level security;
alter table public.portaria_auditoria            enable row level security;

-- ---------------------------------------------------------------------------
-- Cadastro e movimento: leitura e escrita para o time da portaria.
-- Nao existe policy de DELETE em acesso/mercadoria: registro de portaria e
-- documento historico, se corrige por novo evento, nao por exclusao.
-- ---------------------------------------------------------------------------
do $do$
declare
    t text;
begin
    foreach t in array array[
        'portaria_empresa', 'portaria_pessoa', 'portaria_tipo_veiculo',
        'portaria_tipo_veiculo_alias', 'portaria_veiculo', 'portaria_acesso',
        'portaria_acesso_acompanhante', 'portaria_mercadoria'
    ] loop
        execute format('drop policy if exists %I_select on public.%I', t, t);
        execute format($p$create policy %I_select on public.%I
                            for select to authenticated
                            using (public.has_department('portaria'))$p$, t, t);

        execute format('drop policy if exists %I_insert on public.%I', t, t);
        execute format($p$create policy %I_insert on public.%I
                            for insert to authenticated
                            with check (public.has_department('portaria'))$p$, t, t);

        execute format('drop policy if exists %I_update on public.%I', t, t);
        execute format($p$create policy %I_update on public.%I
                            for update to authenticated
                            using (public.has_department('portaria'))
                            with check (public.has_department('portaria'))$p$, t, t);
    end loop;
end;
$do$;

-- Manutencao de cadastro (corrigir tipo de veiculo, consolidar empresa) so
-- para o admin do departamento.
drop policy if exists portaria_tipo_veiculo_delete on public.portaria_tipo_veiculo;
create policy portaria_tipo_veiculo_delete on public.portaria_tipo_veiculo
    for delete to authenticated using (public.is_department_admin('portaria'));

drop policy if exists portaria_tipo_veiculo_alias_delete on public.portaria_tipo_veiculo_alias;
create policy portaria_tipo_veiculo_alias_delete on public.portaria_tipo_veiculo_alias
    for delete to authenticated using (public.is_department_admin('portaria'));

-- Acompanhante pode sumir junto com o acesso (cascade) e ser corrigido pelo
-- admin enquanto o acesso esta aberto.
drop policy if exists portaria_acompanhante_delete on public.portaria_acesso_acompanhante;
create policy portaria_acompanhante_delete on public.portaria_acesso_acompanhante
    for delete to authenticated using (public.is_department_admin('portaria'));

-- ---------------------------------------------------------------------------
-- Auditoria: append-only. Todo mundo do departamento grava (via portaria_log),
-- so o nivel 1 le. Sem policy de UPDATE nem DELETE - nem o admin apaga trilha.
-- ---------------------------------------------------------------------------
-- Qualquer autenticado consegue APENDAR (o login e auditado antes de o usuario
-- ter departamento resolvido). Ninguem le sem ser nivel 1, ninguem altera.
drop policy if exists portaria_auditoria_insert on public.portaria_auditoria;
create policy portaria_auditoria_insert on public.portaria_auditoria
    for insert to authenticated
    with check (usuario_id is null or usuario_id = auth.uid());

drop policy if exists portaria_auditoria_select on public.portaria_auditoria;
create policy portaria_auditoria_select on public.portaria_auditoria
    for select to authenticated
    using (public.is_department_admin('portaria'));

-- ---------------------------------------------------------------------------
-- Privilegios de tabela (o RLS so filtra o que o GRANT ja permitiu)
-- ---------------------------------------------------------------------------
grant select, insert, update on
    public.portaria_empresa, public.portaria_pessoa, public.portaria_tipo_veiculo,
    public.portaria_tipo_veiculo_alias, public.portaria_veiculo, public.portaria_acesso,
    public.portaria_acesso_acompanhante, public.portaria_mercadoria
    to authenticated;

grant delete on
    public.portaria_tipo_veiculo, public.portaria_tipo_veiculo_alias,
    public.portaria_acesso_acompanhante
    to authenticated;

grant select, insert on public.portaria_auditoria to authenticated;
grant select on public.departments, public.profiles, public.user_departments to authenticated;
grant update on public.profiles to authenticated;

revoke all on public.portaria_auditoria from anon;
revoke all on public.portaria_acesso   from anon;
revoke all on public.portaria_pessoa   from anon;
revoke all on public.portaria_mercadoria from anon;
