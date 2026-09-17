-- ============================================================================
-- 0016 - "DENTRO AGORA" PASSA A CONTAR SO O DIA DE HOJE
--
-- O contador do topo da portaria somava toda entrada sem saida, de qualquer
-- data. Com a migracao do desktop entraram 1.416 acessos antigos que nunca
-- tiveram saida registrada, e o numero deixou de dizer quanta gente esta na
-- planta agora - que e para isso que o porteiro olha.
--
-- Agora conta quem entrou HOJE (no fuso da portaria) e ainda nao saiu. O que
-- ficou aberto de outro dia nao some do sistema: continua na grade, em ambar,
-- como pendencia de dia anterior (DIAS_PENDENCIA_NA_GRADE), e nos relatorios.
--
-- `entradas_hoje` e `mercadorias_pendentes` nao mudam.
-- ============================================================================

create or replace function public.portaria_resumo(p_fuso text default 'America/Sao_Paulo')
returns jsonb language sql stable as $fn$
    select jsonb_build_object(
        'entradas_hoje', (
            select count(*) from public.portaria_acesso a
             where (a.entrada_em at time zone p_fuso)::date = (now() at time zone p_fuso)::date),
        'dentro_agora', (
            select count(*) from public.portaria_acesso a
             where a.saida_em is null
               and a.entrada_em is not null
               and (a.entrada_em at time zone p_fuso)::date = (now() at time zone p_fuso)::date),
        'mercadorias_pendentes', (
            select count(*) from public.portaria_mercadoria m where m.entregue_em is null)
    );
$fn$;
