-- ============================================================================
-- 0027 - FILTROS PERSONALIZADOS NA PESQUISA DE FORNECEDORES
--
-- Pedido: pesquisar a base de fornecedores (Recebimento, Agendamento e
-- Administracao) por mais do que o texto livre e as abas de acesso. A busca
-- e paginada no banco, entao os filtros tambem precisam ser: filtrar so a
-- pagina que chegou na tela esconderia fornecedores das outras paginas.
--
-- recebimento_fornecedores ganha, todos opcionais (null = sem filtro):
--   p_uf, p_ramo, p_situacao  - igualdade com o que veio do ERP;
--   p_cidade                  - parte do nome;
--   p_email                   - COM / SEM e-mail de contato;
--   p_uso                     - NUNCA entrou no portal, entrou nos ultimos
--                               7D / 30D, ou PARADO30 (ultimo acesso ha mais
--                               de 30 dias);
--   p_ordem                   - NOME (padrao), CODIGO, CIDADE, ULTIMO_ACESSO,
--                               ENVIO.
-- p_filtro aceita tambem DESATIVADOS (tem acesso, mas desligado).
--
-- A assinatura antiga e removida antes: com create or replace sobrariam duas
-- funcoes de mesmo nome e a chamada por nome do PostgREST ficaria ambigua.
-- Quem chama so com os quatro parametros antigos (o codigo ja em producao)
-- continua funcionando, porque os novos tem default.
--
-- recebimento_fornecedores_opcoes devolve os valores distintos de UF, ramo e
-- situacao para as listas da tela.
-- ============================================================================

drop function if exists public.recebimento_fornecedores(text, text, int, int);

create or replace function public.recebimento_fornecedores(
    p_busca    text default null,
    p_filtro   text default 'TODOS',
    p_limite   int  default 25,
    p_offset   int  default 0,
    p_uf       text default null,
    p_cidade   text default null,
    p_ramo     text default null,
    p_situacao text default null,
    p_email    text default null,
    p_uso      text default null,
    p_ordem    text default 'NOME'
) returns table (
    id                bigint,
    codigo_erp        text,
    razao_social      text,
    nome_fantasia     text,
    cnpj              text,
    ie                text,
    cidade            text,
    uf                text,
    ramo              text,
    situacao_erp      text,
    com_acesso        boolean,
    acesso_ativo      boolean,
    email_contato     text,
    enviado_em        timestamptz,
    enviado_por_login text,
    ultimo_acesso_em  timestamptz,
    total             bigint
)
language sql stable set search_path = public
as $fn$
    with termo as (
        select nullif(btrim(coalesce(p_busca, '')), '') as t,
               nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '') as digitos,
               nullif(upper(btrim(coalesce(p_uf, ''))), '') as uf,
               nullif(btrim(coalesce(p_cidade, '')), '') as cidade,
               nullif(upper(btrim(coalesce(p_ramo, ''))), '') as ramo,
               nullif(upper(btrim(coalesce(p_situacao, ''))), '') as situacao,
               upper(coalesce(p_email, '')) as email,
               upper(coalesce(p_uso, '')) as uso,
               upper(coalesce(p_ordem, 'NOME')) as ordem
    )
    select f.id, f.codigo_erp, f.razao_social, f.nome_fantasia, f.cnpj, f.ie,
           f.cidade, f.uf, f.ramo, f.situacao_erp,
           a.user_id is not null, coalesce(a.ativo, false), a.email_contato,
           a.enviado_em, a.enviado_por_login, a.ultimo_acesso_em,
           count(*) over ()
      from public.recebimento_fornecedor f
      left join public.recebimento_fornecedor_acesso a on a.fornecedor_id = f.id
     cross join termo
     where (termo.t is null
            or f.razao_social ilike '%' || termo.t || '%'
            or f.nome_fantasia ilike '%' || termo.t || '%'
            or f.cidade ilike '%' || termo.t || '%'
            or f.codigo_erp = termo.t
            or (termo.digitos is not null and length(termo.digitos) >= 4
                and f.cnpj like '%' || termo.digitos || '%'))
       and case upper(coalesce(p_filtro, 'TODOS'))
               when 'PENDENTES' then a.user_id is null
               when 'COM_ACESSO' then a.user_id is not null
               when 'DESATIVADOS' then a.user_id is not null and not a.ativo
               else true
           end
       and (termo.uf is null or upper(f.uf) = termo.uf)
       and (termo.cidade is null or f.cidade ilike '%' || termo.cidade || '%')
       and (termo.ramo is null or upper(f.ramo) = termo.ramo)
       and (termo.situacao is null or upper(f.situacao_erp) = termo.situacao)
       and case termo.email
               when 'COM' then coalesce(btrim(a.email_contato), '') <> ''
               when 'SEM' then coalesce(btrim(a.email_contato), '') = ''
               else true
           end
       and case termo.uso
               when 'NUNCA' then a.user_id is not null and a.ultimo_acesso_em is null
               when '7D' then a.ultimo_acesso_em >= now() - interval '7 days'
               when '30D' then a.ultimo_acesso_em >= now() - interval '30 days'
               when 'PARADO30' then a.ultimo_acesso_em < now() - interval '30 days'
               else true
           end
     order by
           -- codigo do ERP e numerico guardado como texto: sem o lpad, 10 vem antes de 9
           case when termo.ordem = 'CODIGO' then lpad(f.codigo_erp, 20, '0') end,
           case when termo.ordem = 'CIDADE' then f.cidade end nulls last,
           case when termo.ordem = 'ULTIMO_ACESSO' then a.ultimo_acesso_em end desc nulls last,
           case when termo.ordem = 'ENVIO' then a.enviado_em end desc nulls last,
           f.razao_social
     limit greatest(least(p_limite, 200), 1)
    offset greatest(p_offset, 0);
$fn$;

create or replace function public.recebimento_fornecedores_opcoes()
returns jsonb
language sql stable set search_path = public
as $fn$
    select jsonb_build_object(
        'ufs', coalesce((select jsonb_agg(distinct upper(f.uf) order by upper(f.uf))
                           from public.recebimento_fornecedor f
                          where nullif(btrim(f.uf), '') is not null), '[]'::jsonb),
        'ramos', coalesce((select jsonb_agg(distinct upper(f.ramo) order by upper(f.ramo))
                             from public.recebimento_fornecedor f
                            where nullif(btrim(f.ramo), '') is not null), '[]'::jsonb),
        'situacoes', coalesce((select jsonb_agg(distinct upper(f.situacao_erp) order by upper(f.situacao_erp))
                                 from public.recebimento_fornecedor f
                                where nullif(btrim(f.situacao_erp), '') is not null), '[]'::jsonb)
    );
$fn$;

revoke execute on function public.recebimento_fornecedores(text, text, int, int, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.recebimento_fornecedores(text, text, int, int, text, text, text, text, text, text, text) to authenticated;
revoke execute on function public.recebimento_fornecedores_opcoes() from public, anon;
grant execute on function public.recebimento_fornecedores_opcoes() to authenticated;
