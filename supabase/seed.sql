-- Dados FICTÍCIOS de demonstração (baseados no protótipo). Nunca use dados reais aqui.
-- Roda só no ambiente local (supabase db reset). Senha de todos os usuários: LiameDemo2026

-- ---------------------------------------------------------------- entidades
insert into public.entidade (id, sigla, nome) values
  ('10000000-0000-4000-8000-000000000001', 'HMTJ', 'Instituto Horizonte de Saúde (fictício)'),
  ('10000000-0000-4000-8000-000000000002', 'FAUR', 'Fundação Aurora (fictícia)');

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
  ('50000000-0000-4000-8000-000000000008'::uuid, 'semperfil@liame.test',     'Usuário sem perfil')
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
  ('60000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002', 'admin_entidade', null, null, null, 'Helena Duarte');

insert into public.monitor_unidade (perfil_id, unidade_id, entidade_id) values
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001'),
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001');
