-- ============================================================================
-- 0010 - CORRIGE O GATILHO DE atualizado_em DA AGENDA
--
-- A 0007 reaproveitou `touch_updated_at()`, escrita para `profiles`, onde a
-- coluna se chama `updated_at`. A tabela `agendamento` usa `atualizado_em`, e
-- o gatilho quebrava com:
--
--     record "new" has no field "updated_at"
--
-- Consequencia: TODO update na agenda falhava - a baixa de chegada e o
-- cancelamento inclusive. O erro so aparecia no retorno da funcao, que o front
-- engolia, entao a visita ficava "AGENDADO" para sempre sem ninguem entender.
--
-- Licao registrada: funcao de gatilho generica so serve para tabelas que
-- concordam no nome da coluna. Como o resto do schema e em portugues, a versao
-- em portugues passa a ser a padrao para as tabelas novas.
-- ============================================================================

create or replace function public.touch_atualizado_em()
returns trigger language plpgsql as $fn$
begin
    new.atualizado_em = now();
    return new;
end;
$fn$;

drop trigger if exists trg_agendamento_atualizado on public.agendamento;
create trigger trg_agendamento_atualizado
    before update on public.agendamento
    for each row execute function public.touch_atualizado_em();
