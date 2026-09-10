-- ============================================================================
-- 0005 - SEED: departamentos e tipos de veiculo
-- ============================================================================

insert into public.departments (slug, name, description, icone, ordem, active) values
    ('portaria',    'Portaria',    'Controle de acesso de veiculos e pessoas, mercadorias e relatorios', 'portaria',    1, true),
    ('compras',     'Compras',     'Requisicoes, cotacoes e pedidos de compra',                          'compras',     2, true),
    ('rh',          'RH',          'Pessoal, ponto e documentos',                                        'rh',          3, true),
    ('ti',          'TI',          'Chamados, ativos e acessos',                                         'ti',          4, true),
    ('financeiro',  'Financeiro',  'Contas a pagar e a receber',                                         'financeiro',  5, true),
    ('estoque',     'Estoque',     'Entradas, saidas e inventario',                                      'estoque',     6, true),
    ('agendamento', 'Agendamento', 'Agenda de visitas e entregas',                                       'agendamento', 7, true)
on conflict (slug) do update
    set name        = excluded.name,
        description = excluded.description,
        icone       = excluded.icone,
        ordem       = excluded.ordem;

-- ---------------------------------------------------------------------------
-- Tipos de veiculo: os 17 do top-18 da base do desktop (com '3/4' ja
-- consolidando as tres grafias) mais 4 que faltavam para o dia a dia
-- (VAN, MOTO, CARRO, CAMINHONETE, VUC, BITREM).
-- PROJETO-WEB 3.7 mede o problema: '3/4', '3/4.' e a fracao unicode sao o mesmo
-- tipo escrito de tres formas. A revisao final da lista e humana (decisao 6).
-- ---------------------------------------------------------------------------
insert into public.portaria_tipo_veiculo (nome) values
    ('FIORINO'), ('HR'), ('DAILY'), ('TRUCK'), ('DUCATO'), ('DOBLO'),
    ('TOCO'), ('3/4'), ('CARRETA'), ('MASTER'), ('IVECO'), ('SPRINTER'),
    ('KOMBI'), ('SAVEIRO'), ('TRANSIT'), ('VUC'), ('BITREM'), ('MOTO'),
    ('CARRO'), ('VAN'), ('CAMINHONETE')
on conflict (nome) do nothing;

-- de-para. A normalizacao de texto ja resolve espaco sobrando e caixa;
-- estes sao os casos que ela nao pega sozinha.
insert into public.portaria_tipo_veiculo_alias (alias, tipo_id)
select v.alias, t.id
  from (values
        ('3/4.',      '3/4'),
        ('3/4,',      '3/4'),
        (chr(190),    '3/4'),      -- fracao unicode gravada pelo desktop
        ('TRES QUARTOS', '3/4'),
        ('DOBLO CARGO', 'DOBLO'),
        ('FIORINO FURGAO', 'FIORINO'),
        ('MOTOCICLETA', 'MOTO'),
        ('AUTOMOVEL',  'CARRO'),
        ('PASSEIO',    'CARRO')
       ) as v(alias, tipo)
  join public.portaria_tipo_veiculo t on t.nome = v.tipo
on conflict (alias) do nothing;
