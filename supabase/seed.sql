-- Dados FICTÍCIOS de demonstração (baseados no protótipo). Nunca use dados reais aqui.
-- Roda só no ambiente local (supabase db reset). Senha de todos os usuários: LiameDemo2026

-- ---------------------------------------------------------------- entidades
-- Já em uso (Fase 2.5a: entidade nova nasce em implantação; estas são as de demonstração).
insert into public.entidade (id, sigla, nome, situacao) values
  ('10000000-0000-4000-8000-000000000001', 'HMTJ', 'Instituto Horizonte de Saúde (fictício)', 'ativa'),
  ('10000000-0000-4000-8000-000000000002', 'FAUR', 'Fundação Aurora (fictícia)', 'ativa');

-- ---------------------------------------------------------------- unidades
insert into public.unidade (id, entidade_id, sigla, nome) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'HEAL', 'Hospital Estadual Alto Lago'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'HCRI', 'Hospital Cristal'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 'UPAN', 'UPA Norte'),
  -- Unidade da HMTJ que a monitora NÃO acompanha (testa o escopo do monitor).
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'UPAS', 'UPA Sul');

-- ---------------------------------------------------------------- áreas
insert into public.area (id, entidade_id, unidade_id, sigla, nome, e_diretoria, recebe_ciencia) values
  -- HMTJ (nível da entidade)
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', null, 'DIREX', 'Diretoria Executiva da Entidade', false, false),
  -- HMTJ/HEAL
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'DIR',   'Diretoria Geral', true, true),
  ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'DITEC', 'Diretoria Técnica', false, false),
  ('30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'GEMOD', 'Gerência de Monitoramento e Desempenho', false, false),
  ('30000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'GEFIN', 'Gerência Financeira', false, false),
  ('30000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'GEPES', 'Gerência de Pessoas', false, false),
  ('30000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'GAS',   'Gerência de Apoio e Suporte', false, true),
  -- HMTJ/HCRI
  ('30000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'DIR',   'Diretoria Geral', true, true),
  ('30000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'GEMOD', 'Gerência de Monitoramento e Desempenho', false, false),
  ('30000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'GEFIN', 'Gerência Financeira', false, false),
  ('30000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'GAS',   'Gerência de Apoio e Suporte', false, true),
  -- FAUR/UPAN
  ('30000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003', 'DIR',   'Diretoria da UPA', true, true),
  ('30000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003', 'GEFIN', 'Gerência Financeira', false, false),
  -- HMTJ/UPAS
  ('30000000-0000-4000-8000-000000000014', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004', 'DIR',   'Diretoria da UPA', true, true);

-- ---------------------------------------------------------------- órgãos externos
insert into public.orgao_externo (id, entidade_id, sigla, nome) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'SES/SUPLAN', 'Superintendência de Planejamento'),
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'SES/GEMOD',  'Gerência de Monitoramento dos Contratos'),
  ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'SES/GERAT',  'Gerência de Atenção Hospitalar'),
  ('40000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'SES/COFIN',  'Coordenação Financeira'),
  ('40000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 'SMS/CONT',   'Controle de Contratos da Secretaria Municipal');

-- ---------------------------------------------------------------- usuários (auth)
with u (id, email, nome) as (values
  ('50000000-0000-4000-8000-000000000001'::uuid, 'marta@hmtj.liame.test',    'Marta Ribeiro'),
  ('50000000-0000-4000-8000-000000000002'::uuid, 'carlos@hmtj.liame.test',   'Carlos Mendes'),
  ('50000000-0000-4000-8000-000000000003'::uuid, 'juliana@hmtj.liame.test',  'Juliana Costa'),
  ('50000000-0000-4000-8000-000000000004'::uuid, 'roberto@hmtj.liame.test',  'Roberto Lima'),
  ('50000000-0000-4000-8000-000000000005'::uuid, 'bianca@liame.test',        'Bianca (monitora Liame)'),
  ('50000000-0000-4000-8000-000000000006'::uuid, 'cofin@ses.liame.test',     'Atendimento SES/COFIN'),
  ('50000000-0000-4000-8000-000000000007'::uuid, 'helena@faur.liame.test',   'Helena Duarte'),
  -- Usuário sem perfil ativo (testa o aviso de "sem perfil" no login).
  ('50000000-0000-4000-8000-000000000008'::uuid, 'semperfil@liame.test',     'Usuário sem perfil'),
  -- Equipe Liame (Fase 2.5): conta administrativa separada, sem perfil de cliente.
  ('50000000-0000-4000-8000-000000000009'::uuid, 'implantacao@liame.test',   'Equipe de Implantação (fictícia)')
), ins as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  )
  select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
         extensions.crypt('LiameDemo2026', extensions.gen_salt('bf')), now(),
         '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nome', nome),
         now(), now(), '', '', '', ''
  from u
  returning id, email
)
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text,
       jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
       'email', now(), now(), now()
from ins;

-- ---------------------------------------------------------------- perfis
insert into public.perfil (id, user_id, entidade_id, papel, unidade_id, area_id, orgao_id, nome_exibicao) values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'admin_entidade', null, null, null, 'Marta Ribeiro'),
  ('60000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'diretor', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', null, 'Carlos Mendes'),
  ('60000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'area', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', null, 'Juliana Costa'),
  ('60000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'area', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000005', null, 'Roberto Lima'),
  ('60000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'monitor_liame', null, null, null, 'Bianca (monitora Liame)'),
  ('60000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', 'ente_publico', null, null, '40000000-0000-4000-8000-000000000004', 'Atendimento SES/COFIN'),
  ('60000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002', 'admin_entidade', null, null, null, 'Helena Duarte'),
  -- Fase 2.1: para agir num processo é preciso estar numa área. Marta também atua na DIREX.
  ('60000000-0000-4000-8000-000000000008', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'area', null, '30000000-0000-4000-8000-000000000001', null, 'Marta Ribeiro');

-- Caixa sem ninguém (2027): caixa sem pessoa habilitada não recebe processos. Para o seed continuar
-- mostrando a tramitação entre áreas, cada área tem uma pessoa fictícia (os testes criam as caixas
-- vazias de que precisam).
with u (id, email, nome) as (values
  ('50000000-0000-4000-8000-000000000010'::uuid, 'ditec.heal@hmtj.liame.test', 'Paula Nunes (fictícia)'),
  ('50000000-0000-4000-8000-000000000011'::uuid, 'gepes.heal@hmtj.liame.test', 'Sérgio Alves (fictício)'),
  ('50000000-0000-4000-8000-000000000012'::uuid, 'gas.heal@hmtj.liame.test',   'Tânia Rocha (fictícia)'),
  ('50000000-0000-4000-8000-000000000013'::uuid, 'dir.hcri@hmtj.liame.test',   'Otávio Prado (fictício)'),
  ('50000000-0000-4000-8000-000000000014'::uuid, 'gemod.hcri@hmtj.liame.test', 'Lívia Matos (fictícia)'),
  ('50000000-0000-4000-8000-000000000015'::uuid, 'gefin.hcri@hmtj.liame.test', 'Renan Dias (fictício)'),
  ('50000000-0000-4000-8000-000000000016'::uuid, 'gas.hcri@hmtj.liame.test',   'Clara Veiga (fictícia)'),
  ('50000000-0000-4000-8000-000000000017'::uuid, 'dir.upas@hmtj.liame.test',   'Igor Pires (fictício)'),
  ('50000000-0000-4000-8000-000000000018'::uuid, 'dir.upan@faur.liame.test',   'Nádia Freitas (fictícia)'),
  ('50000000-0000-4000-8000-000000000019'::uuid, 'gefin.upan@faur.liame.test', 'Davi Moreira (fictício)')
), ins as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  )
  select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
         extensions.crypt('LiameDemo2026', extensions.gen_salt('bf')), now(),
         '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nome', nome),
         now(), now(), '', '', '', ''
  from u
  returning id, email
)
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text,
       jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
       'email', now(), now(), now()
from ins;

insert into public.perfil (id, user_id, entidade_id, papel, unidade_id, area_id, orgao_id, nome_exibicao) values
  ('60000000-0000-4000-8000-000000000010', '50000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001', 'area',    '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003', null, 'Paula Nunes (fictícia)'),
  ('60000000-0000-4000-8000-000000000011', '50000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001', 'area',    '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000006', null, 'Sérgio Alves (fictício)'),
  ('60000000-0000-4000-8000-000000000012', '50000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000001', 'area',    '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000007', null, 'Tânia Rocha (fictícia)'),
  ('60000000-0000-4000-8000-000000000013', '50000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000001', 'diretor', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000008', null, 'Otávio Prado (fictício)'),
  ('60000000-0000-4000-8000-000000000014', '50000000-0000-4000-8000-000000000014', '10000000-0000-4000-8000-000000000001', 'area',    '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000009', null, 'Lívia Matos (fictícia)'),
  ('60000000-0000-4000-8000-000000000015', '50000000-0000-4000-8000-000000000015', '10000000-0000-4000-8000-000000000001', 'area',    '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000010', null, 'Renan Dias (fictício)'),
  ('60000000-0000-4000-8000-000000000016', '50000000-0000-4000-8000-000000000016', '10000000-0000-4000-8000-000000000001', 'area',    '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000011', null, 'Clara Veiga (fictícia)'),
  ('60000000-0000-4000-8000-000000000017', '50000000-0000-4000-8000-000000000017', '10000000-0000-4000-8000-000000000001', 'diretor', '20000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000014', null, 'Igor Pires (fictício)'),
  ('60000000-0000-4000-8000-000000000018', '50000000-0000-4000-8000-000000000018', '10000000-0000-4000-8000-000000000002', 'diretor', '20000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000012', null, 'Nádia Freitas (fictícia)'),
  ('60000000-0000-4000-8000-000000000019', '50000000-0000-4000-8000-000000000019', '10000000-0000-4000-8000-000000000002', 'area',    '20000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000013', null, 'Davi Moreira (fictício)');

insert into public.monitor_unidade (perfil_id, unidade_id, entidade_id) values
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001'),
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001');

-- ---------------------------------------------------------------- feriados da entidade (fictício)
insert into public.feriado (entidade_id, data, descricao) values
  ('10000000-0000-4000-8000-000000000001', '2027-03-15', 'Aniversário do município (fictício)');

-- ---------------------------------------------------------------- processos (Fase 2)
-- Datas relativas ao dia do seed, para a caixa sempre ter vencidos, em risco e no prazo.
create function pg_temp.dia(n integer) returns date language sql as $$ select privado.hoje() + n $$;
create function pg_temp.em(n integer, h text default '09:00') returns timestamptz language sql as $$
  select ((privado.hoje() + n) + h::time) at time zone 'America/Sao_Paulo' $$;
create function pg_temp.nup(n integer) returns text language sql as $$
  select format('LIA-%s.%s', extract(year from privado.hoje())::integer, lpad(n::text, 6, '0')) $$;

insert into public.processo (id, entidade_id, nup, tipo, assunto, objeto, numero_documento, orgao_id, unidade_id,
                             recebido_em, prazo, prazo_tipo, prazo_dias, risco, concluido_em, criado_em) values
  ('70000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', pg_temp.nup(412), 'Solicitação de informações',
   'Relatório de metas quantitativas do 3º trimestre', 'Relatório consolidado das metas do 3º trimestre, com justificativa dos indicadores abaixo de 90%.',
   'Ofício nº 2.184/2026', '40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001',
   pg_temp.dia(-12), pg_temp.dia(-2), 'data_fixa', null, null, null, pg_temp.em(-12)),
  ('70000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', pg_temp.nup(431), 'Prestação de contas',
   'Esclarecimentos sobre despesas com manutenção predial', 'Notas fiscais, contratos e justificativa técnica das despesas de manutenção.',
   'Ofício nº 977/2026', '40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001',
   pg_temp.dia(-6), pg_temp.dia(2), 'data_fixa', null, null, null, pg_temp.em(-6)),
  ('70000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', pg_temp.nup(437), 'Solicitação de informações',
   'Escala médica da UTI adulto e cobertura de plantões', 'Escala dos últimos 60 dias e plano de cobertura de plantões descobertos.',
   'Ofício nº 1.502/2026', '40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001',
   pg_temp.dia(-4), pg_temp.dia(6), 'data_fixa', null, null, null, pg_temp.em(-4)),
  ('70000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', pg_temp.nup(440), 'Notificação',
   'Pendência no envio de dados ao sistema de regulação', 'Manifestação sobre a ausência de atualização diária de leitos.',
   'Ofício nº 3.310/2026', '40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
   pg_temp.dia(-9), pg_temp.dia(-1), 'data_fixa', null, 'Desconto no repasse em caso de reincidência.', null, pg_temp.em(-9)),
  ('70000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', pg_temp.nup(446), 'Solicitação de informações',
   'Plano de ação para redução do tempo de permanência', null,
   'Ofício nº 1.533/2026', '40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002',
   pg_temp.dia(-3), pg_temp.dia(12), 'data_fixa', null, null, null, pg_temp.em(-3)),
  ('70000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', pg_temp.nup(449), 'Solicitação de informações',
   'Inventário de equipamentos de imagem', null,
   'Ofício nº 3.355/2026', '40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   pg_temp.dia(-1), pg_temp.dia(14), 'data_fixa', null, null, null, pg_temp.em(-1)),
  ('70000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', pg_temp.nup(398), 'Prestação de contas',
   'Comprovação de aplicação do repasse de custeio', null,
   'Ofício nº 901/2026', '40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001',
   pg_temp.dia(-25), pg_temp.dia(-15), 'data_fixa', null, null, pg_temp.dia(-17), pg_temp.em(-25)),
  ('70000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000001', pg_temp.nup(385), 'Solicitação de informações',
   'Indicadores de infecção hospitalar do 2º trimestre', null,
   'Ofício nº 1.390/2026', '40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002',
   pg_temp.dia(-30), pg_temp.dia(-20), 'data_fixa', null, null, pg_temp.dia(-18), pg_temp.em(-30)),
  -- HMTJ/UPAS: unidade que a monitora não acompanha.
  ('70000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000001', pg_temp.nup(452), 'Solicitação de informações',
   'Fluxo de classificação de risco da UPA Sul', null,
   'Ofício nº 3.401/2026', '40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004',
   pg_temp.dia(-12), pg_temp.dia(-2), 'data_fixa', null, null, pg_temp.dia(-3), pg_temp.em(-12)),
  -- FAUR: outra entidade (isolamento).
  ('70000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000002', pg_temp.nup(3), 'Prestação de contas',
   'Relatório mensal de produção da UPA Norte', null,
   'Ofício nº 77/2026', '40000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000003',
   pg_temp.dia(-5), pg_temp.dia(5), 'data_fixa', null, null, null, pg_temp.em(-5));

insert into privado.sequencia (entidade_id, tipo, ano, ultimo) values
  ('10000000-0000-4000-8000-000000000001', 'processo', extract(year from privado.hoje())::integer, 452),
  ('10000000-0000-4000-8000-000000000001', 'oficio_resposta', extract(year from privado.hoje())::integer, 118),
  ('10000000-0000-4000-8000-000000000002', 'processo', extract(year from privado.hoje())::integer, 3);

-- Documentos recebidos (texto fictício).
insert into public.documento (id, entidade_id, processo_id, tipo, titulo, autor_orgao_id, autor_caminho, texto, criado_em)
select ('71000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, p.entidade_id, p.id, 'oficio_recebido',
       p.numero_documento, p.orgao_id, o.sigla, t.texto, p.criado_em
from (values
  (1,  '70000000-0000-4000-8000-000000000001', E'Senhor Diretor,\n\nSolicitamos o envio do relatório consolidado das metas quantitativas do 3º trimestre do Contrato de Gestão, com justificativa para os indicadores abaixo de 90% de cumprimento.\n\nPrazo: 10 (dez) dias corridos a partir do recebimento.\n\nAtenciosamente,\nGerência de Monitoramento dos Contratos'),
  (2,  '70000000-0000-4000-8000-000000000002', E'Prezados,\n\nNa análise da prestação de contas de setembro, identificamos despesas de manutenção predial acima da média histórica. Solicitamos notas fiscais, contratos e justificativa técnica.\n\nPrazo de 5 (cinco) dias úteis.\n\nCoordenação Financeira'),
  (3,  '70000000-0000-4000-8000-000000000003', E'Solicitamos a escala médica da UTI adulto dos últimos 60 dias e o plano de cobertura de plantões descobertos.\n\nPrazo: 10 dias corridos.'),
  (4,  '70000000-0000-4000-8000-000000000004', E'Notificamos a ausência de atualização diária de leitos no sistema de regulação nos dias indicados em anexo. A reincidência poderá implicar desconto no repasse.\n\nPrazo para manifestação: 8 dias.'),
  (5,  '70000000-0000-4000-8000-000000000005', E'Solicitamos plano de ação com metas e responsáveis para redução do tempo médio de permanência.\n\nPrazo: 15 dias.'),
  (6,  '70000000-0000-4000-8000-000000000006', E'Solicitamos inventário atualizado dos equipamentos de diagnóstico por imagem, com situação de manutenção.\n\nPrazo: 15 dias.'),
  (7,  '70000000-0000-4000-8000-000000000007', E'Solicitamos comprovação da aplicação do repasse de custeio de agosto.'),
  (8,  '70000000-0000-4000-8000-000000000008', E'Solicitamos os indicadores de infecção hospitalar do 2º trimestre.'),
  (9,  '70000000-0000-4000-8000-000000000009', E'Solicitamos o fluxo atualizado de classificação de risco da UPA Sul.\n\nPrazo: 10 dias.'),
  (10, '70000000-0000-4000-8000-000000000010', E'Solicitamos o relatório mensal de produção da UPA Norte.\n\nPrazo: 10 dias.')
) as t (n, processo_id, texto)
join public.processo p on p.id = t.processo_id::uuid
join public.orgao_externo o on o.id = p.orgao_id;

-- Despacho e respostas.
insert into public.documento (id, entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_em) values
  ('71000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', 'despacho',
   'Despacho de encaminhamento', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes',
   E'À HMTJ/HEAL/GEMOD,\n\nPara elaboração do relatório e das justificativas. Atenção ao indicador de cirurgias eletivas.\n\nCarlos Mendes · HMTJ/HEAL/DIR', pg_temp.em(-11)),
  ('71000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000007', 'oficio_resposta',
   'Ofício nº 117/2026 · HMTJ/HEAL', '30000000-0000-4000-8000-000000000005', 'HMTJ/HEAL/GEFIN', 'Roberto Lima',
   E'Encaminhamos demonstrativos e extratos conforme solicitado.', pg_temp.em(-17)),
  ('71000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000008', 'oficio_resposta',
   'Ofício nº 118/2026 · HMTJ/HCRI', '30000000-0000-4000-8000-000000000009', 'HMTJ/HCRI/GEMOD', null,
   E'Encaminhamos os indicadores de infecção hospitalar do 2º trimestre.', pg_temp.em(-18));

-- Com quem está (abertas) e participações encerradas.
insert into public.processo_area (processo_id, entidade_id, area_id, papel, aberta, aberta_em, fechada_em)
select t.processo_id::uuid, '10000000-0000-4000-8000-000000000001', t.area_id::uuid, t.papel::public.papel_processo,
       t.fechada is null, pg_temp.em(t.aberta), case when t.fechada is null then null else pg_temp.em(t.fechada, '15:00') end
from (values
  ('70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', 'providencias', -12, null::integer), -- HEAL/GEMOD
  ('70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 'conhecimento', -12, -11),          -- HEAL/DIR (ciência)
  ('70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000007', 'conhecimento', -12, null),         -- HEAL/GAS
  ('70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000005', 'providencias', -6, null),          -- HEAL/GEFIN
  ('70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'providencias', -6, null),          -- HEAL/DIR
  ('70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000007', 'conhecimento', -6, null),
  ('70000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', 'providencias', -4, null),          -- HEAL/DITEC
  ('70000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000006', 'providencias', -4, null),          -- HEAL/GEPES
  ('70000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000002', 'conhecimento', -4, null),
  ('70000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000007', 'conhecimento', -4, null),
  ('70000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000009', 'providencias', -8, null),          -- HCRI/GEMOD
  ('70000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000008', 'conhecimento', -9, null),
  ('70000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000011', 'conhecimento', -9, null),
  ('70000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000008', 'providencias', -3, null),          -- HCRI/DIR
  ('70000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000011', 'conhecimento', -3, null),
  ('70000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000002', 'providencias', -1, null),          -- HEAL/DIR
  ('70000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000007', 'conhecimento', -1, null),
  ('70000000-0000-4000-8000-000000000007', '30000000-0000-4000-8000-000000000005', 'providencias', -24, -17),          -- respondido
  ('70000000-0000-4000-8000-000000000008', '30000000-0000-4000-8000-000000000009', 'providencias', -29, -18),
  ('70000000-0000-4000-8000-000000000009', '30000000-0000-4000-8000-000000000014', 'providencias', -12, -3)           -- UPAS/DIR (respondido)
) as t (processo_id, area_id, papel, aberta, fechada);

insert into public.processo_area (processo_id, entidade_id, area_id, papel, aberta_em) values
  ('70000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000013', 'providencias', pg_temp.em(-5));

-- Andamento (histórico). Carlos (HEAL/DIR) autuou os da HEAL; os demais aparecem pela área.
insert into public.andamento (entidade_id, processo_id, ator, user_id, area_id, ator_rotulo, usuario_nome, acao, detalhe, criado_em)
select '10000000-0000-4000-8000-000000000001', t.processo_id::uuid, 'usuario', t.user_id::uuid, t.area_id::uuid, t.rotulo, t.nome,
       t.acao::public.acao_andamento,
       replace(replace(t.detalhe, '"@retorno+1"', to_json(pg_temp.dia(1))::text), '"@retorno-1"', to_json(pg_temp.dia(-1))::text)::jsonb,
       pg_temp.em(t.dia, t.hora)
from (values
  ('70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'autuado', '{"orgao":"SES/GEMOD"}', -12, '09:00'),
  ('70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'encaminhado', '{"providencias":["HMTJ/HEAL/GEMOD"],"conhecimento":["HMTJ/HEAL/DIR","HMTJ/HEAL/GAS"]}', -12, '09:01'),
  ('70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'despacho', '{"documento_id":"71000000-0000-4000-8000-000000000011"}', -11, '10:00'),
  ('70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'ciencia', '{}', -11, '10:05'),
  ('70000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'autuado', '{"orgao":"SES/COFIN"}', -6, '09:00'),
  ('70000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'encaminhado', '{"providencias":["HMTJ/HEAL/DIR"],"conhecimento":["HMTJ/HEAL/GAS"]}', -6, '09:01'),
  ('70000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'tramitado', '{"destinos":["HMTJ/HEAL/GEFIN"],"manteve_aberto":true,"retorno":"@retorno+1"}', -6, '11:00'),
  ('70000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000005', 'HMTJ/HEAL/GEFIN', 'Roberto Lima', 'despacho', '{}', -2, '14:00'),
  ('70000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'autuado', '{"orgao":"SES/GERAT"}', -4, '09:00'),
  ('70000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'encaminhado', '{"providencias":["HMTJ/HEAL/DITEC","HMTJ/HEAL/GEPES"],"conhecimento":["HMTJ/HEAL/DIR","HMTJ/HEAL/GAS"]}', -4, '09:01'),
  ('70000000-0000-4000-8000-000000000004', null, '30000000-0000-4000-8000-000000000008', 'HMTJ/HCRI/DIR', null, 'autuado', '{"orgao":"SES/SUPLAN"}', -9, '09:00'),
  ('70000000-0000-4000-8000-000000000004', null, '30000000-0000-4000-8000-000000000008', 'HMTJ/HCRI/DIR', null, 'encaminhado', '{"providencias":["HMTJ/HCRI/DIR"],"conhecimento":["HMTJ/HCRI/GAS"]}', -9, '09:01'),
  ('70000000-0000-4000-8000-000000000004', null, '30000000-0000-4000-8000-000000000008', 'HMTJ/HCRI/DIR', null, 'tramitado', '{"destinos":["HMTJ/HCRI/GEMOD"],"manteve_aberto":false,"retorno":"@retorno-1"}', -8, '10:00'),
  ('70000000-0000-4000-8000-000000000005', null, '30000000-0000-4000-8000-000000000008', 'HMTJ/HCRI/DIR', null, 'autuado', '{"orgao":"SES/GERAT"}', -3, '09:00'),
  ('70000000-0000-4000-8000-000000000005', null, '30000000-0000-4000-8000-000000000008', 'HMTJ/HCRI/DIR', null, 'encaminhado', '{"providencias":["HMTJ/HCRI/DIR"],"conhecimento":["HMTJ/HCRI/GAS"]}', -3, '09:01'),
  ('70000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'autuado', '{"orgao":"SES/SUPLAN"}', -1, '09:00'),
  ('70000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'encaminhado', '{"providencias":["HMTJ/HEAL/DIR"],"conhecimento":["HMTJ/HEAL/GAS"]}', -1, '09:01'),
  ('70000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'autuado', '{"orgao":"SES/COFIN"}', -25, '09:00'),
  ('70000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 'HMTJ/HEAL/DIR', 'Carlos Mendes', 'tramitado', '{"destinos":["HMTJ/HEAL/GEFIN"],"manteve_aberto":false}', -24, '09:00'),
  ('70000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000005', 'HMTJ/HEAL/GEFIN', 'Roberto Lima', 'respondido', '{"orgao":"SES/COFIN","no_prazo":true,"atraso_dias":0,"documento_id":"71000000-0000-4000-8000-000000000012"}', -17, '15:00'),
  ('70000000-0000-4000-8000-000000000008', null, '30000000-0000-4000-8000-000000000008', 'HMTJ/HCRI/DIR', null, 'autuado', '{"orgao":"SES/GERAT"}', -30, '09:00'),
  ('70000000-0000-4000-8000-000000000008', null, '30000000-0000-4000-8000-000000000009', 'HMTJ/HCRI/GEMOD', null, 'respondido', '{"orgao":"SES/GERAT","no_prazo":false,"atraso_dias":2,"documento_id":"71000000-0000-4000-8000-000000000013"}', -18, '15:00'),
  ('70000000-0000-4000-8000-000000000009', null, '30000000-0000-4000-8000-000000000014', 'HMTJ/UPAS/DIR', null, 'autuado', '{"orgao":"SES/SUPLAN"}', -12, '09:00'),
  ('70000000-0000-4000-8000-000000000009', null, '30000000-0000-4000-8000-000000000014', 'HMTJ/UPAS/DIR', null, 'respondido', '{"orgao":"SES/SUPLAN","no_prazo":false,"atraso_dias":1}', -3, '15:00')
) as t (processo_id, user_id, area_id, rotulo, nome, acao, detalhe, dia, hora);

insert into public.andamento (entidade_id, processo_id, ator, area_id, ator_rotulo, acao, detalhe, criado_em) values
  ('10000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000010', 'usuario', '30000000-0000-4000-8000-000000000012',
   'FAUR/UPAN/DIR', 'autuado', '{"orgao":"SMS/CONT"}', pg_temp.em(-5));

-- ---------------------------------------------------------------- lógica do SEI (Fase 2.1)
-- Recebimento (fictício): as linhas abertas foram vistas por alguém da área na hora em que
-- chegaram (a pessoa lotada nela, se houver), menos a ESCALA nas áreas que ainda não abriram
-- (vermelho). Um único update, para o histórico de passagens (evento_area) sair coerente.
update public.processo_area pa
set recebida_em = pa.aberta_em,
    recebida_por = (select p.user_id from public.perfil p where p.area_id = pa.area_id and p.ativo order by p.criado_em limit 1)
where pa.aberta
  and not (pa.processo_id = '70000000-0000-4000-8000-000000000003'
           and pa.area_id in ('30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000007'));
-- Gerados: a diretoria que autuou.
update public.processo_area pa set origem = 'gerado'
where exists (select 1 from public.andamento a where a.processo_id = pa.processo_id and a.acao = 'autuado' and a.area_id = pa.area_id);
-- Atribuições.
update public.processo_area pa set atribuida_a = t.usuario::uuid, atribuida_nome = t.nome, atribuida_em = pg_temp.em(t.dia, '10:00')
from (values
  ('70000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000003', 'Juliana Costa', -11),
  ('70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000004', 'Roberto Lima', -5),
  ('70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 'Carlos Mendes', -6),
  ('70000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 'Carlos Mendes', -1)
) as t (processo_id, area_id, usuario, nome, dia)
where pa.processo_id = t.processo_id::uuid and pa.area_id = t.area_id::uuid;
-- Retornos programados: um vencendo amanhã (GEFIN deve à diretoria) e um vencido (HCRI/GEMOD).
insert into public.retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data, criado_em, criado_por) values
  ('10000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002',
   '30000000-0000-4000-8000-000000000005', pg_temp.dia(1), pg_temp.em(-6, '11:00'), '50000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000008',
   '30000000-0000-4000-8000-000000000009', pg_temp.dia(-1), pg_temp.em(-8, '10:00'), null);

-- ---------------------------------------------------------------- ferramentas da área (Fase 2.2)
-- Modelos da entidade (fictícios, sem dados pessoais): um de despacho e um de ofício de resposta.
insert into public.modelo_documento (id, entidade_id, area_id, tipo, nome, criado_por, atualizado_por) values
  ('72000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', null, 'despacho',
   'Encaminhamento para providências', '50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001'),
  ('72000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', null, 'oficio_resposta',
   'Resposta ao órgão', '50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001');
insert into public.modelo_documento_versao (entidade_id, modelo_id, versao, nome, texto, criado_por, criado_nome) values
  ('10000000-0000-4000-8000-000000000001', '72000000-0000-4000-8000-000000000001', 1, 'Encaminhamento para providências',
   E'Em atenção ao {{numero_documento}} ({{orgao}}), processo {{nup}}, a {{area}} informa as providências adotadas até {{data}}.\n\n{{responsavel}}',
   '50000000-0000-4000-8000-000000000001', 'Marta Ribeiro'),
  ('10000000-0000-4000-8000-000000000001', '72000000-0000-4000-8000-000000000002', 1, 'Resposta ao órgão',
   E'Senhor(a),\n\nEm atenção ao {{numero_documento}}, referente a {{assunto}}, encaminhamos as informações solicitadas dentro do prazo de {{prazo}}.\n\nColocamo-nos à disposição.\n\n{{responsavel}} · {{area}}',
   '50000000-0000-4000-8000-000000000001', 'Marta Ribeiro');

-- ---------------------------------------------------------------- implantação (Fase 2.5a)
-- Conta da equipe Liame (fictícia). O segundo fator é cadastrado no primeiro acesso.
-- Fase 2.5b1: a DIREX da HMTJ é a Diretoria Executiva (topo do Corporativo).
update public.area set e_diretoria_executiva = true where id = '30000000-0000-4000-8000-000000000001';

insert into public.equipe_liame (user_id, nome) values
  ('50000000-0000-4000-8000-000000000009', 'Equipe de Implantação (fictícia)');

-- Catálogo de especialidades (exemplo; o código é permanente).
insert into public.especialidade (id, codigo, nome, descricao) values
  ('80000000-0000-4000-8000-000000000001', 'FIN', 'Financeiro', 'Finanças, prestação de contas e pagamentos.'),
  ('80000000-0000-4000-8000-000000000002', 'ASS', 'Assistencial', 'Assistência à saúde e qualidade do cuidado.'),
  ('80000000-0000-4000-8000-000000000003', 'PLA', 'Planejamento', 'Metas, indicadores e planejamento.'),
  ('80000000-0000-4000-8000-000000000004', 'JUR', 'Jurídico', 'Pareceres, contratos e demandas jurídicas.'),
  ('80000000-0000-4000-8000-000000000005', 'ENG', 'Engenharia', 'Obras, manutenção e infraestrutura.'),
  ('80000000-0000-4000-8000-000000000006', 'RH', 'Gestão de Pessoas', 'Pessoal, escalas e residência.'),
  ('80000000-0000-4000-8000-000000000007', 'GLO', 'Glosas', 'Glosas e faturamento.'),
  ('80000000-0000-4000-8000-000000000008', 'GER', 'Gestão', 'Direção e coordenação geral.');

-- Algumas áreas do HMTJ já com especialidade; as demais ficam "A definir".
update public.area set especialidade_id = '80000000-0000-4000-8000-000000000001'
  where id in ('30000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000010');
update public.area set especialidade_id = '80000000-0000-4000-8000-000000000003'
  where id in ('30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000009');
update public.area set especialidade_id = '80000000-0000-4000-8000-000000000006'
  where id = '30000000-0000-4000-8000-000000000006';
update public.area set especialidade_id = '80000000-0000-4000-8000-000000000008'
  where id = '30000000-0000-4000-8000-000000000001';

-- Entrada simulada (docs/PLANO-entrada-simulada.md): ligada só no ambiente local e, com OK do Rafael,
-- na homologação. Ausente = desligada.
insert into privado.configuracao (chave, valor) values ('entrada_simulada', 'true');

-- Ente público fictício com organograma (mega pacote): as unidades da HMTJ enviam ofícios a ele.
insert into public.ente_publico (id, sigla, nome) values
  ('80000000-0000-4000-8000-000000000001', 'SESF', 'Secretaria Fictícia de Saúde');
insert into public.ente_setor (id, ente_id, superior_id, sigla, nome) values
  ('81000000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-000000000001', null, 'GAB', 'Gabinete do Secretário'),
  ('81000000-0000-4000-8000-000000000002', '80000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 'SUPLAN', 'Superintendência de Planejamento'),
  ('81000000-0000-4000-8000-000000000003', '80000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000002', 'COFIN', 'Coordenação de Finanças'),
  ('81000000-0000-4000-8000-000000000004', '80000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 'SUPCON', 'Superintendência de Contratos de Gestão');
update public.unidade set ente_id = '80000000-0000-4000-8000-000000000001'
  where entidade_id = '10000000-0000-4000-8000-000000000001';
