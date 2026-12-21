-- Fase 2.5b1 · Funil de implantação (plano v6 aprovado pelo Codex em 21/12/2026; decisões D8, D9,
-- D10, D12 e D13 do Rafael). Migração ADITIVA: tabelas e colunas novas, funções novas e três
-- funções da 2.5a recriadas (criar_entidade, painel_implantacao e campos_registro). As regras de
-- acesso dos integrantes continuam as de hoje: nada aqui muda o que cada perfil vê ou faz num
-- processo (isso é a 2.5b2).
--
-- Conteúdo:
--   1. plataforma (ambiente e domínios de teste) e ajudantes;
--   2. entidade: CNPJ, última etapa usada e Diretoria Executiva;
--   3. unidades com diretoria;
--   4. cargos (catálogo padrão + cargos da entidade);
--   5. pessoas (pré-cadastro, CPF cifrado com chave no Vault);
--   6. temas (destino e acompanhamento) e a regra única do destino;
--   7. convites em lote, aceite e confirmação do administrador;
--   8. painel (requisitos de ativação revistos, B2), resumo e registro.

-- ================================================================ 1. plataforma

create table public.plataforma_config (
  id             boolean primary key default true check (id),
  ambiente       text not null check (ambiente in ('homologacao', 'producao')),
  dominios_teste text[] not null default '{liame.test}',
  atualizado_em  timestamptz not null default now()
);
comment on table public.plataforma_config is
  'Configuração da plataforma (uma linha). Só muda por SQL, pelo Rafael. Na homologação, só e-mails de domínios de teste.';
insert into public.plataforma_config (ambiente) values ('homologacao');
alter table public.plataforma_config enable row level security;
-- Sem políticas: lida só pelas funções abaixo.

create function privado.e_homologacao() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.ambiente = 'homologacao' from public.plataforma_config c), false)
$$;

-- E-mail de um domínio de teste (o próprio domínio ou um subdomínio dele).
create function privado.email_de_teste(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.plataforma_config c, unnest(c.dominios_teste) d
    where split_part(lower(p_email), '@', 2) = lower(d) or split_part(lower(p_email), '@', 2) like '%.' || lower(d)
  )
$$;

-- Na homologação, só e-mails de teste; fora dela, qualquer e-mail válido.
create function privado.email_permitido(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not privado.e_homologacao() or privado.email_de_teste(p_email)
$$;

-- E-mail mascarado para telas e registro (nunca o completo): j***@hmtj.liame.test.
create function privado.mascara_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select case when p_email is null or position('@' in p_email) = 0 then null
              else left(p_email, 1) || '***@' || split_part(p_email, '@', 2) end
$$;

-- Equipe (com segundo fator) ou administração da entidade: configuram a implantação.
create function privado.pode_configurar(p_entidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select privado.e_equipe_liame() or privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[])
$$;

revoke all on function privado.e_homologacao(), privado.email_de_teste(text), privado.email_permitido(text),
  privado.mascara_email(text), privado.pode_configurar(uuid) from public;
-- Usada nas políticas de leitura (como privado.tem_papel).
grant execute on function privado.pode_configurar(uuid) to authenticated;

-- ================================================================ 2. entidade

alter table public.entidade add column cnpj text check (cnpj is null or cnpj ~ '^[0-9]{14}$');
alter table public.entidade add column implantacao_etapa smallint not null default 1
  check (implantacao_etapa between 1 and 7);
comment on column public.entidade.implantacao_etapa is 'Última etapa do passo a passo usada (S1): ao voltar, a tela abre nela.';

alter table public.area add column e_diretoria_executiva boolean not null default false;
alter table public.area add constraint area_dex_corporativa check (not e_diretoria_executiva or unidade_id is null);
alter table public.area add constraint area_dex_nao_diretoria check (not (e_diretoria_executiva and e_diretoria));
create unique index area_uma_dex_ativa on public.area (entidade_id) where e_diretoria_executiva and ativa;
comment on column public.area.e_diretoria_executiva is 'Diretoria Executiva (Corporativo). Nasce com a entidade; fica no topo do organograma.';

-- A Diretoria Executiva fica no topo (não se liga a outra caixa).
create function privado.dex_no_topo() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.e_diretoria_executiva and new.ligada_a_id is not null then
    raise exception 'A Diretoria Executiva fica no topo do organograma' using errcode = 'check_violation', hint = 'organograma_dex';
  end if;
  return new;
end $$;
create trigger area_dex_no_topo before insert or update of ligada_a_id, e_diretoria_executiva on public.area
  for each row execute function privado.dex_no_topo();

-- Criar entidade (2.5a) passa a criar junto o Corporativo com a Diretoria Executiva.
create or replace function public.criar_entidade(p_sigla text, p_nome text, p_justificativa text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'entidade.criar', 'sem_permissao');
  end if;
  perform privado.exige_justificativa(p_justificativa);
  insert into public.entidade (sigla, nome, situacao) values (upper(btrim(p_sigla)), btrim(p_nome), 'implantacao')
  returning id into v_id;
  insert into public.area (entidade_id, unidade_id, sigla, nome, e_diretoria_executiva)
  values (v_id, null, 'DEX', 'Diretoria Executiva', true);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Entidades que já existiam (I4 da auditoria do PR #11): reconhece a Diretoria Executiva sem
-- adivinhar e sem rodar o seed de novo. Só marca quando há exatamente uma candidata segura: caixa
-- ativa do Corporativo, no topo do organograma e que não é diretoria. Sem candidata ou com mais de
-- uma, não muda nada: o painel mostra a Diretoria Executiva pendente e a equipe resolve pelo
-- procedimento guiado do README. A marcação vai para o registro administrativo (autor "sistema").
create function privado.reconhecer_dex(p_entidade uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  if exists (select 1 from public.area a where a.entidade_id = p_entidade and a.e_diretoria_executiva) then
    return 'ja_tinha';
  end if;
  v_ids := array(select a.id from public.area a
                 where a.entidade_id = p_entidade and a.unidade_id is null and a.ativa and a.ligada_a_id is null and not a.e_diretoria);
  if cardinality(v_ids) <> 1 then
    return case when cardinality(v_ids) = 0 then 'sem_candidata' else 'ambigua' end;
  end if;
  update public.area set e_diretoria_executiva = true where id = v_ids[1];
  perform privado.registrar_admin(p_entidade, 'area.reconhecer_dex', 'area', v_ids[1], null,
    jsonb_build_object('e_diretoria_executiva', true), 'sucesso', 'Transição da Fase 2.5b1: única caixa no topo do Corporativo.');
  return 'marcada';
end $$;
revoke all on function privado.reconhecer_dex(uuid) from public;
select privado.reconhecer_dex(e.id) from public.entidade e;

-- Etapa 1: nome e CNPJ (a sigla não muda). Equipe ou administração.
create function public.salvar_entidade(p_entidade uuid, p_nome text, p_cnpj text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cnpj text := nullif(regexp_replace(coalesce(p_cnpj, ''), '[^0-9]', '', 'g'), '');
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'entidade.salvar', 'sem_permissao');
  end if;
  if v_cnpj is not null and not privado.cnpj_valido(v_cnpj) then
    raise exception 'CNPJ inválido' using errcode = 'check_violation', hint = 'cnpj_invalido';
  end if;
  update public.entidade set nome = btrim(p_nome), cnpj = v_cnpj where id = p_entidade;
  if not found then
    raise exception 'Entidade não encontrada' using errcode = 'no_data_found', hint = 'nao_encontrado';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Guarda a última etapa usada (S1). Não vai para o registro (é navegação, não alteração).
create function public.marcar_etapa(p_entidade uuid, p_etapa integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_etapa between 1 and 7 and privado.pode_configurar(p_entidade) then
    update public.entidade set implantacao_etapa = p_etapa where id = p_entidade and implantacao_etapa <> p_etapa;
  end if;
end $$;

-- Dígitos verificadores do CNPJ.
create function privado.cnpj_valido(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  d int[];
  pesos1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  s int := 0;
  r int;
begin
  if p is null or p !~ '^[0-9]{14}$' or p ~ '^(.)\1{13}$' then
    return false;
  end if;
  d := array(select substr(p, i, 1)::int from generate_series(1, 14) i);
  for i in 1..12 loop s := s + d[i] * pesos1[i]; end loop;
  r := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  if r <> d[13] then return false; end if;
  s := 0;
  for i in 1..13 loop s := s + d[i] * pesos2[i]; end loop;
  r := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  return r = d[14];
end $$;
revoke all on function privado.cnpj_valido(text) from public;

-- ================================================================ 3. unidades com diretoria

-- Etapa 2: a unidade nasce com a caixa Diretoria, na mesma transação.
create function public.criar_unidade(p_entidade uuid, p_sigla text, p_nome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'unidade.criar', 'sem_permissao');
  end if;
  insert into public.unidade (entidade_id, sigla, nome) values (p_entidade, upper(btrim(p_sigla)), btrim(p_nome))
  returning id into v_id;
  insert into public.area (entidade_id, unidade_id, sigla, nome, e_diretoria)
  values (p_entidade, v_id, 'DIR', 'Diretoria', true);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Excluir unidade cadastrada por engano: só em implantação e só se estiver vazia (apenas a
-- diretoria criada junto, sem pessoas, perfis, processos, temas ou caixas abaixo). O resto desativa.
create function public.excluir_unidade(p_unidade uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.unidade%rowtype;
begin
  select * into v from public.unidade where id = p_unidade;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'unidade.excluir', 'sem_permissao');
  end if;
  perform privado.trava_estrutura(v.entidade_id);
  if not exists (select 1 from public.entidade e where e.id = v.entidade_id and e.situacao = 'implantacao')
     or exists (select 1 from public.area a where a.unidade_id = v.id and not a.e_diretoria)
     or exists (select 1 from public.area a where a.ligada_a_id in (select id from public.area where unidade_id = v.id))
     or exists (select 1 from public.perfil p where p.unidade_id = v.id)
     or exists (select 1 from public.pessoa pe join public.area a on a.id = pe.area_id where a.unidade_id = v.id)
     or exists (select 1 from public.processo pr where pr.unidade_id = v.id)
     or exists (select 1 from public.tema_destino t where t.unidade_id = v.id)
     or exists (select 1 from public.tema_acompanhamento t where t.unidade_id = v.id)
     or exists (select 1 from public.cargo c where c.unidade_id = v.id)
     or exists (select 1 from public.monitor_unidade m where m.unidade_id = v.id) then
    raise exception 'A unidade não está vazia: desative-a' using errcode = 'check_violation', hint = 'unidade_nao_vazia';
  end if;
  delete from public.area where unidade_id = v.id;
  delete from public.unidade where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'unidade.excluir', 'unidade', v.id,
    jsonb_build_object('sigla', v.sigla, 'nome', v.nome), null);
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ 4. cargos

create table public.cargo_padrao (
  id    uuid primary key default gen_random_uuid(),
  nome  text not null unique check (char_length(btrim(nome)) between 2 and 80),
  ordem integer not null default 100,
  ativo boolean not null default true
);
comment on table public.cargo_padrao is 'Catálogo padrão de cargos do Liame (igual para todas as entidades). O cargo não dá permissão.';
insert into public.cargo_padrao (nome, ordem) values
  ('Diretor(a) Executivo(a)', 10), ('Diretor(a)', 20), ('Diretor(a) Técnico(a)', 25), ('Superintendente', 30),
  ('Gerente', 40), ('Coordenador(a)', 50), ('Supervisor(a)', 60), ('Assessor(a)', 70), ('Analista', 80),
  ('Assistente administrativo(a)', 90), ('Técnico(a)', 100), ('Secretário(a)', 110);
alter table public.cargo_padrao enable row level security;
create policy cargo_padrao_ler on public.cargo_padrao for select to authenticated using (true);

create table public.cargo (
  id              uuid primary key default gen_random_uuid(),
  entidade_id     uuid not null references public.entidade (id),
  unidade_id      uuid,
  nome            text not null check (char_length(btrim(nome)) between 2 and 80),
  cargo_padrao_id uuid references public.cargo_padrao (id),
  ativo           boolean not null default true,
  criado_em       timestamptz not null default now(),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  unique (id, entidade_id)
);
comment on table public.cargo is 'Cargo da entidade (unidade nula = vale para a entidade toda). Não muda o que a pessoa vê nem onde atua.';
create unique index cargo_nome_unico on public.cargo (entidade_id, unidade_id, lower(btrim(nome))) nulls not distinct;
create trigger cargo_entidade_fixa before update on public.cargo
  for each row execute function privado.impede_troca_de_entidade();
alter table public.cargo enable row level security;
create policy cargo_ler on public.cargo for select to authenticated
  using (privado.e_equipe_liame() or entidade_id in (select privado.entidades_do_usuario()));

-- Importa cargos do catálogo para a entidade toda (os que já existem com o mesmo nome ficam).
create function public.importar_cargos(p_entidade uuid, p_padroes uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'cargo.importar', 'sem_permissao');
  end if;
  insert into public.cargo (entidade_id, unidade_id, nome, cargo_padrao_id)
  select p_entidade, null, cp.nome, cp.id from public.cargo_padrao cp
  where cp.id = any (coalesce(p_padroes, '{}')) and cp.ativo
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'importados', v_n);
end $$;

-- Cria (p_id nulo) ou renomeia um cargo. Unidade nula = entidade toda.
create function public.salvar_cargo(p_id uuid, p_entidade uuid, p_unidade uuid, p_nome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'cargo.salvar', 'sem_permissao');
  end if;
  if p_id is null then
    insert into public.cargo (entidade_id, unidade_id, nome) values (p_entidade, p_unidade, btrim(p_nome)) returning id into v_id;
  else
    update public.cargo set nome = btrim(p_nome), ativo = true where id = p_id and entidade_id = p_entidade returning id into v_id;
    if v_id is null then
      raise exception 'Cargo não encontrado' using errcode = 'no_data_found', hint = 'nao_encontrado';
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Sem ninguém, exclui; em uso, desativa (R1).
create function public.remover_cargo(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.cargo%rowtype;
begin
  select * into v from public.cargo where id = p_id;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'cargo.remover', 'sem_permissao');
  end if;
  if exists (select 1 from public.pessoa pe where pe.cargo_id = v.id) then
    update public.cargo set ativo = false where id = v.id;
    return jsonb_build_object('ok', true, 'acao', 'desativado');
  end if;
  delete from public.cargo where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'cargo.excluir', 'cargo', v.id, jsonb_build_object('nome', v.nome), null);
  return jsonb_build_object('ok', true, 'acao', 'excluido');
end $$;

-- ================================================================ 5. pessoas e CPF

-- Chaves no Vault do Supabase (cifradas por uma chave mestra fora do banco). Geradas aqui, no
-- próprio banco: nunca passam pelo repositório nem pelo app. Cifra e HMAC usam chaves separadas.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'liame_cpf_cifra_v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'liame_cpf_cifra_v1', 'Liame: cifra do CPF (versão 1)');
  end if;
  if not exists (select 1 from vault.secrets where name = 'liame_cpf_hmac_v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'liame_cpf_hmac_v1', 'Liame: HMAC do CPF (versão 1)');
  end if;
end $$;

create function privado.segredo(p_nome text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v text;
begin
  select s.decrypted_secret into v from vault.decrypted_secrets s where s.name = p_nome;
  if v is null then
    raise exception 'Chave indisponível' using errcode = 'insufficient_privilege', hint = 'chave_indisponivel';
  end if;
  return v;
end $$;

-- CPF: 11 dígitos, não repetidos, dígitos verificadores corretos.
create function privado.cpf_valido(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  d int[];
  s int;
  r int;
begin
  if p is null or p !~ '^[0-9]{11}$' or p ~ '^(.)\1{10}$' then
    return false;
  end if;
  d := array(select substr(p, i, 1)::int from generate_series(1, 11) i);
  s := 0;
  for i in 1..9 loop s := s + d[i] * (11 - i); end loop;
  r := (s * 10) % 11 % 10;
  if r <> d[10] then return false; end if;
  s := 0;
  for i in 1..10 loop s := s + d[i] * (12 - i); end loop;
  r := (s * 10) % 11 % 10;
  return r = d[11];
end $$;

create function privado.cpf_mascara(p text) returns text
language sql immutable set search_path = '' as $$
  select '***.' || substr(p, 4, 3) || '.' || substr(p, 7, 3) || '-**'
$$;

-- HMAC por entidade: o mesmo CPF dá resultados diferentes em entidades diferentes (sem cruzamento).
create function privado.cpf_hmac(p_entidade uuid, p_cpf text) returns bytea
language sql stable security definer set search_path = '' as $$
  select extensions.hmac(convert_to(p_entidade::text || ':' || p_cpf, 'UTF8'),
                         convert_to(privado.segredo('liame_cpf_hmac_v1'), 'UTF8'), 'sha256')
$$;

create function privado.cpf_cifrar(p_cpf text) returns bytea
language sql stable security definer set search_path = '' as $$
  select extensions.pgp_sym_encrypt(p_cpf, privado.segredo('liame_cpf_cifra_v1'), 'cipher-algo=aes256')
$$;

revoke all on function privado.segredo(text), privado.cpf_valido(text), privado.cpf_mascara(text),
  privado.cpf_hmac(uuid, text), privado.cpf_cifrar(text) from public;

create table public.pessoa (
  id            uuid primary key default gen_random_uuid(),
  entidade_id   uuid not null references public.entidade (id),
  nome          text not null check (char_length(btrim(nome)) between 2 and 120),
  email         text check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  cpf_cifrado   bytea,
  cpf_hmac      bytea,
  cpf_mascarado text,
  chave_versao  smallint,
  cargo_id      uuid,
  area_id       uuid,
  administrador boolean not null default false,
  situacao      text not null default 'rascunho'
                check (situacao in ('rascunho', 'a_convidar', 'convidada', 'ativa', 'desligada')),
  user_id       uuid references auth.users (id) on delete set null,
  criado_por    uuid,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (cargo_id, entidade_id) references public.cargo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  unique (id, entidade_id),
  constraint pessoa_cpf_completo check ((cpf_cifrado is null) = (cpf_hmac is null) and (cpf_hmac is null) = (cpf_mascarado is null))
);
comment on table public.pessoa is
  'Pré-cadastro de pessoas na implantação (R2). "A convidar" não tem acesso, token nem conta. CPF só cifrado (D13).';
comment on column public.pessoa.cpf_cifrado is 'CPF cifrado (pgp, AES-256) com chave do Vault. Nunca em log, erro, URL ou registro.';
comment on column public.pessoa.cpf_hmac is 'HMAC do CPF por entidade (chave própria): unicidade sem decifrar e sem cruzar entidades.';
create unique index pessoa_cpf_unico on public.pessoa (entidade_id, cpf_hmac) where cpf_hmac is not null;
create unique index pessoa_email_unico on public.pessoa (entidade_id, email) where email is not null and situacao <> 'desligada';
create index pessoa_area on public.pessoa (area_id) where area_id is not null;
create index pessoa_entidade on public.pessoa (entidade_id, nome, id);
create trigger pessoa_entidade_fixa before update on public.pessoa
  for each row execute function privado.impede_troca_de_entidade();
alter table public.pessoa enable row level security;
create policy pessoa_ler on public.pessoa for select to authenticated
  using (privado.pode_configurar(entidade_id));

-- Cria (p_id nulo) ou altera uma pessoa. Com dado faltando fica "rascunho" (D10); completa fica
-- "a convidar". CPF em branco na alteração mantém o atual. Depois de convidada, mudar e-mail,
-- caixa ou administração revoga o convite pendente e volta a "a convidar".
create function public.salvar_pessoa(
  p_id uuid, p_entidade uuid, p_nome text, p_email text, p_cpf text, p_cargo uuid, p_area uuid, p_administrador boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_atual public.pessoa%rowtype;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_cpf text := nullif(regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g'), '');
  v_hmac bytea;
  v_cif bytea;
  v_masc text;
  v_situacao text;
  v_incompleto boolean;
  v_id uuid;
  v_area public.area%rowtype;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'pessoa.salvar', 'sem_permissao');
  end if;
  if p_id is not null then
    select * into v_atual from public.pessoa where id = p_id and entidade_id = p_entidade for update;
    if not found then
      raise exception 'Pessoa não encontrada' using errcode = 'no_data_found', hint = 'nao_encontrado';
    end if;
    if v_atual.situacao in ('ativa', 'desligada') and (
         v_email is distinct from v_atual.email or p_area is distinct from v_atual.area_id
         or coalesce(p_administrador, false) <> v_atual.administrador or v_cpf is not null) then
      raise exception 'Esta pessoa já entrou no Liame: e-mail, CPF, caixa e administração mudam pela administração da entidade'
        using errcode = 'check_violation', hint = 'pessoa_ativa';
    end if;
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido' using errcode = 'check_violation', hint = 'email_invalido';
  end if;
  if v_email is not null and not privado.email_permitido(v_email) then
    raise exception 'Na homologação, só e-mails de teste (ex.: nome@entidade.liame.test)'
      using errcode = 'check_violation', hint = 'email_fora_do_teste';
  end if;
  if v_cpf is not null then
    if not privado.cpf_valido(v_cpf) then
      raise exception 'CPF inválido' using errcode = 'check_violation', hint = 'cpf_invalido';
    end if;
    v_hmac := privado.cpf_hmac(p_entidade, v_cpf);
    v_cif := privado.cpf_cifrar(v_cpf);
    v_masc := privado.cpf_mascara(v_cpf);
  elsif p_id is not null then
    v_hmac := v_atual.cpf_hmac; v_cif := v_atual.cpf_cifrado; v_masc := v_atual.cpf_mascarado;
  end if;
  if p_area is not null then
    select * into v_area from public.area where id = p_area and entidade_id = p_entidade;
    if not found or not v_area.ativa then
      raise exception 'Caixa inválida ou desativada' using errcode = 'check_violation', hint = 'area_invalida';
    end if;
  end if;
  if p_cargo is not null and not exists (select 1 from public.cargo c where c.id = p_cargo and c.entidade_id = p_entidade and c.ativo
                                         and (c.unidade_id is null or c.unidade_id is not distinct from v_area.unidade_id)) then
    raise exception 'Cargo inválido para esta caixa' using errcode = 'check_violation', hint = 'cargo_invalido';
  end if;

  v_situacao := case
    when p_id is not null and v_atual.situacao in ('ativa', 'desligada') then v_atual.situacao
    when v_email is null or v_hmac is null or p_cargo is null or (p_area is null and not coalesce(p_administrador, false)) then 'rascunho'
    else 'a_convidar'
  end;

  if p_id is null then
    insert into public.pessoa (entidade_id, nome, email, cpf_cifrado, cpf_hmac, cpf_mascarado, chave_versao, cargo_id, area_id,
                               administrador, situacao, criado_por)
    values (p_entidade, btrim(p_nome), v_email, v_cif, v_hmac, v_masc, case when v_hmac is not null then 1 end, p_cargo, p_area,
            coalesce(p_administrador, false), v_situacao, (select auth.uid()))
    returning id into v_id;
  else
    -- Pedido de administração aguardando confirmação (B1 da 2ª auditoria do PR #11): cai se mudar o
    -- e-mail, a indicação de administrador ou se o cadastro ficar incompleto. Os vínculos de lotação
    -- já criados no aceite continuam; o motivo vai para o registro.
    v_incompleto := v_email is null or v_hmac is null or p_cargo is null or (p_area is null and not coalesce(p_administrador, false));
    if v_email is distinct from v_atual.email or coalesce(p_administrador, false) <> v_atual.administrador or v_incompleto then
      perform privado.revogar_convites(array(select c.id from public.convite c
                                             where c.pessoa_id = v_atual.id and c.situacao = 'aguardando_confirmacao'),
                                       case when v_incompleto then 'cadastro_incompleto' else 'dados_alterados' end);
    end if;
    -- Convidada com dado de acesso mudado, ou que ficou incompleta (I6 da auditoria do PR #11):
    -- o convite pendente deixa de valer e ela volta a rascunho ou a convidar.
    if v_atual.situacao = 'convidada' and (v_email is distinct from v_atual.email or p_area is distinct from v_atual.area_id
                                           or coalesce(p_administrador, false) <> v_atual.administrador
                                           or v_situacao = 'rascunho') then
      update public.convite set situacao = 'revogado',
        motivo = case when v_situacao = 'rascunho' then 'cadastro_incompleto' else 'dados_alterados' end,
        revogado_por = (select auth.uid()), revogado_em = now()
      where pessoa_id = v_atual.id and situacao = 'pendente';
    elsif v_atual.situacao = 'convidada' then
      v_situacao := 'convidada';
    end if;
    update public.pessoa set nome = btrim(p_nome), email = v_email, cpf_cifrado = v_cif, cpf_hmac = v_hmac, cpf_mascarado = v_masc,
      chave_versao = case when v_cpf is not null then 1 else chave_versao end,
      cargo_id = p_cargo, area_id = p_area, administrador = coalesce(p_administrador, false), situacao = v_situacao, atualizado_em = now()
    where id = v_atual.id
    returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'situacao', v_situacao);
exception
  when unique_violation then
    -- Só da própria entidade (o HMAC e o índice são por entidade): nada sobre outras.
    raise exception 'Já existe uma pessoa com este CPF ou e-mail nesta entidade'
      using errcode = 'unique_violation', hint = 'pessoa_duplicada';
end $$;

-- Pessoa cadastrada por engano (I4): só enquanto nunca teve acesso. O registro guarda só o fato,
-- com CPF e e-mail mascarados.
create function public.excluir_pessoa(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.pessoa%rowtype;
begin
  select * into v from public.pessoa where id = p_id for update;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'pessoa.excluir', 'sem_permissao');
  end if;
  if v.situacao not in ('rascunho', 'a_convidar', 'convidada') or v.user_id is not null
     or exists (select 1 from public.convite c where c.pessoa_id = v.id and c.situacao in ('aceito', 'aguardando_confirmacao')) then
    raise exception 'Esta pessoa já entrou no Liame: não pode ser excluída, só desligada pela administração'
      using errcode = 'check_violation', hint = 'pessoa_com_acesso';
  end if;
  delete from public.convite_vinculo where convite_id in (select id from public.convite where pessoa_id = v.id);
  delete from public.convite where pessoa_id = v.id;
  delete from public.pessoa where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'pessoa.excluir', 'pessoa', v.id, privado.campos_registro('pessoa', to_jsonb(v)), null);
  return jsonb_build_object('ok', true);
end $$;

-- CPF completo: só a administração da entidade, e cada consulta vai para o registro (A7).
create function public.ver_cpf(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.pessoa%rowtype;
begin
  select * into v from public.pessoa where id = p_id;
  if not found or not privado.tem_papel(v.entidade_id, array['admin_entidade']::public.papel[]) then
    perform privado.recusar(v.entidade_id, 'pessoa.ver_cpf', 'sem_permissao');
    return null;
  end if;
  if v.cpf_cifrado is null then
    return null;
  end if;
  perform privado.registrar_admin(v.entidade_id, 'pessoa.ver_cpf', 'pessoa', v.id, null,
    jsonb_build_object('pessoa', v.nome, 'cpf', v.cpf_mascarado));
  return extensions.pgp_sym_decrypt(v.cpf_cifrado, privado.segredo('liame_cpf_cifra_v' || v.chave_versao));
end $$;

-- ================================================================ 6. temas

create table public.tema_destino (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null references public.entidade (id),
  unidade_id       uuid,
  especialidade_id uuid not null references public.especialidade (id),
  area_id          uuid not null,
  criado_em        timestamptz not null default now(),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  unique nulls not distinct (entidade_id, unidade_id, especialidade_id)
);
comment on table public.tema_destino is
  'Caixa que recebe o tema na unidade (unidade nula = Corporativo). Fonte única do destino (A6, I3).';
create index tema_destino_area on public.tema_destino (area_id);

create table public.tema_acompanhamento (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null references public.entidade (id),
  unidade_id       uuid,
  especialidade_id uuid not null references public.especialidade (id),
  area_id          uuid not null,
  criado_em        timestamptz not null default now(),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  unique nulls not distinct (entidade_id, unidade_id, especialidade_id, area_id)
);
comment on table public.tema_acompanhamento is
  'Caixas que acompanham o tema. Só configuração na 2.5b1; o efeito (consulta) entra na 2.5b2. Nunca dá atuação.';
create index tema_acompanhamento_area on public.tema_acompanhamento (area_id);

create function privado.valida_tema() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_area public.area%rowtype;
begin
  perform privado.trava_estrutura(new.entidade_id);
  select * into v_area from public.area where id = new.area_id;
  if not v_area.ativa then
    raise exception 'A caixa está desativada' using errcode = 'check_violation', hint = 'area_invalida';
  end if;
  if v_area.unidade_id is distinct from new.unidade_id then
    raise exception 'A caixa precisa ser da mesma unidade (ou do Corporativo, para o tema do Corporativo)'
      using errcode = 'check_violation', hint = 'tema_outra_unidade';
  end if;
  if not exists (select 1 from public.especialidade e where e.id = new.especialidade_id and e.ativa) then
    raise exception 'Tema inexistente ou desativado' using errcode = 'check_violation', hint = 'especialidade_invalida';
  end if;
  return new;
end $$;
create trigger tema_destino_valida before insert or update on public.tema_destino
  for each row execute function privado.valida_tema();
create trigger tema_acompanhamento_valida before insert or update on public.tema_acompanhamento
  for each row execute function privado.valida_tema();
create trigger tema_destino_entidade_fixa before update on public.tema_destino
  for each row execute function privado.impede_troca_de_entidade();
create trigger tema_acompanhamento_entidade_fixa before update on public.tema_acompanhamento
  for each row execute function privado.impede_troca_de_entidade();

alter table public.tema_destino enable row level security;
alter table public.tema_acompanhamento enable row level security;
create policy tema_destino_ler on public.tema_destino for select to authenticated
  using (privado.e_equipe_liame() or entidade_id in (select privado.entidades_do_usuario()));
create policy tema_acompanhamento_ler on public.tema_acompanhamento for select to authenticated
  using (privado.e_equipe_liame() or entidade_id in (select privado.entidades_do_usuario()));

-- Caixa que recebe um tema não é desativada sem substituto (A6): use public.desativar_caixa.
create function privado.destino_nao_some() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativa and not new.ativa and exists (select 1 from public.tema_destino t where t.area_id = new.id) then
    raise exception 'Esta caixa recebe temas: escolha a caixa que passa a recebê-los'
      using errcode = 'check_violation', hint = 'area_recebe_tema';
  end if;
  return new;
end $$;
create trigger area_destino_nao_some before update of ativa on public.area
  for each row execute function privado.destino_nao_some();

-- Etapa 5: define a caixa que recebe (nula = sem destino próprio) e as que acompanham.
create function public.definir_tema(p_entidade uuid, p_unidade uuid, p_tema uuid, p_destino uuid, p_acompanham uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'tema.definir', 'sem_permissao');
  end if;
  if p_destino is null then
    delete from public.tema_destino where entidade_id = p_entidade and unidade_id is not distinct from p_unidade and especialidade_id = p_tema;
  else
    insert into public.tema_destino (entidade_id, unidade_id, especialidade_id, area_id)
    values (p_entidade, p_unidade, p_tema, p_destino)
    on conflict (entidade_id, unidade_id, especialidade_id) do update set area_id = excluded.area_id
      where public.tema_destino.area_id is distinct from excluded.area_id;
  end if;
  delete from public.tema_acompanhamento
  where entidade_id = p_entidade and unidade_id is not distinct from p_unidade and especialidade_id = p_tema
    and area_id <> all (coalesce(p_acompanham, '{}'));
  insert into public.tema_acompanhamento (entidade_id, unidade_id, especialidade_id, area_id)
  select p_entidade, p_unidade, p_tema, x from unnest(coalesce(p_acompanham, '{}')) x
  where x is distinct from p_destino
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- Desativar caixa: se recebe temas, eles passam à substituta na mesma transação (A6). As caixas
-- que acompanham deixam de acompanhar.
create function public.desativar_caixa(p_area uuid, p_substituta uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.area%rowtype;
begin
  select * into v from public.area where id = p_area;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'area.desativar', 'sem_permissao');
  end if;
  perform privado.trava_estrutura(v.entidade_id);
  if exists (select 1 from public.tema_destino t where t.area_id = v.id) then
    if p_substituta is null or p_substituta = v.id then
      raise exception 'Esta caixa recebe temas: escolha a caixa que passa a recebê-los'
        using errcode = 'check_violation', hint = 'area_recebe_tema';
    end if;
    update public.tema_destino set area_id = p_substituta where area_id = v.id;
  end if;
  delete from public.tema_acompanhamento where area_id = v.id;
  update public.area set ativa = false where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

-- Regra ÚNICA do destino (I3): o "Iniciar processo" e o Testar chamam esta função.
--   1. a caixa que recebe o tema na unidade;
--   2. sem ela, a caixa do Corporativo que recebe o tema;
--   3. sem nenhuma, a diretoria da unidade (no Corporativo, a Diretoria Executiva).
create function privado.destino_sugerido(p_entidade uuid, p_unidade uuid, p_tema uuid)
returns table (area_id uuid, motivo text)
language sql stable security definer set search_path = '' as $$
  select x.area_id, x.motivo from (
    select t.area_id, 'destino_unidade'::text as motivo, 1 as ordem
    from public.tema_destino t join public.area a on a.id = t.area_id and a.ativa
    where t.entidade_id = p_entidade and p_unidade is not null and t.unidade_id = p_unidade and t.especialidade_id = p_tema
    union all
    select t.area_id, 'destino_corporativo', 2
    from public.tema_destino t join public.area a on a.id = t.area_id and a.ativa
    where t.entidade_id = p_entidade and t.unidade_id is null and t.especialidade_id = p_tema
    union all
    select a.id, 'diretoria_unidade', 3 from public.area a
    where a.entidade_id = p_entidade and p_unidade is not null and a.unidade_id = p_unidade and a.e_diretoria and a.ativa
    union all
    select a.id, 'diretoria_executiva', 4 from public.area a
    where a.entidade_id = p_entidade and p_unidade is null and a.e_diretoria_executiva and a.ativa
  ) x
  order by x.ordem
  limit 1
$$;
revoke all on function privado.destino_sugerido(uuid, uuid, uuid) from public;

-- Todos os destinos (unidades ativas + Corporativo × temas ativos), pela regra única. Para o
-- Testar (equipe e administração) e para o "Iniciar processo" (quem trabalha na entidade).
-- Destinos de UMA unidade (nula = Corporativo), uma linha por tema ativo. I3 da auditoria do
-- PR #11: por unidade, para nunca bater no limite de linhas da API (unidades × temas) e trafegar só
-- o que a tela usa. Testar e Iniciar processo chamam esta função.
create function public.destinos_sugeridos(p_entidade uuid, p_unidade uuid)
returns table (unidade_id uuid, especialidade_id uuid, area_id uuid, motivo text)
language sql stable security definer set search_path = '' as $$
  select p_unidade, e.id, d.area_id, coalesce(d.motivo, 'sem_destino')
  from public.especialidade e
  left join lateral privado.destino_sugerido(p_entidade, p_unidade, e.id) d on true
  where e.ativa
    and (p_unidade is null or exists (select 1 from public.unidade un where un.id = p_unidade and un.entidade_id = p_entidade and un.ativa))
    and (privado.pode_configurar(p_entidade)
         or exists (select 1 from public.perfil p where p.user_id = (select auth.uid()) and p.entidade_id = p_entidade
                    and privado.perfil_vigente(p, 'operacao')))
$$;

-- ================================================================ 7. convites

create table public.lote_convite (
  id            uuid primary key default gen_random_uuid(),
  entidade_id   uuid not null references public.entidade (id),
  chave         uuid not null unique,
  criado_por    uuid not null,
  justificativa text,
  total         integer not null,
  criado_em     timestamptz not null default now()
);
comment on table public.lote_convite is 'Lote de convites (idempotente pela chave): repetir o envio devolve o resultado, sem duplicar.';

create table public.convite (
  id              uuid primary key default gen_random_uuid(),
  entidade_id     uuid not null references public.entidade (id),
  pessoa_id       uuid not null,
  lote_id         uuid references public.lote_convite (id),
  email           text not null,
  nome            text not null,
  token_hash      bytea not null unique,
  expira_em       timestamptz not null,
  situacao        text not null default 'pendente'
                  check (situacao in ('pendente', 'aceito', 'aguardando_confirmacao', 'revogado', 'substituido')),
  motivo          text,
  criado_por      uuid not null,
  criado_por_tipo text not null check (criado_por_tipo in ('equipe', 'administracao')),
  criado_em       timestamptz not null default now(),
  aceito_por      uuid,
  aceito_em       timestamptz,
  confirmado_por  uuid,
  confirmado_em   timestamptz,
  justificativa_confirmacao text,
  revogado_por    uuid,
  revogado_em     timestamptz,
  substituido_por uuid,
  foreign key (pessoa_id, entidade_id) references public.pessoa (id, entidade_id)
);
comment on table public.convite is
  'Convite individual, uso único, 72 horas. O link (256 bits) não é guardado: só o SHA-256. Vencido = pendente e expira_em < agora.';
create unique index convite_um_pendente on public.convite (entidade_id, email) where situacao = 'pendente';
create index convite_pessoa on public.convite (pessoa_id, criado_em desc);
create index convite_lote on public.convite (lote_id);

create table public.convite_vinculo (
  convite_id  uuid not null references public.convite (id),
  entidade_id uuid not null references public.entidade (id),
  papel       public.papel not null check (papel in ('admin_entidade', 'diretor', 'area')),
  unidade_id  uuid,
  area_id     uuid,
  retirado_em     timestamptz,
  retirado_motivo text check (retirado_motivo in ('area_desativada', 'unidade_desativada')),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  unique nulls not distinct (convite_id, papel, unidade_id, area_id)
);
comment on table public.convite_vinculo is 'Perfis que o aceite cria (o de administração só na confirmação da equipe).';

alter table public.lote_convite enable row level security;
alter table public.convite enable row level security;
alter table public.convite_vinculo enable row level security;
create policy lote_convite_ler on public.lote_convite for select to authenticated using (privado.pode_configurar(entidade_id));
create policy convite_ler on public.convite for select to authenticated using (privado.pode_configurar(entidade_id));
create policy convite_vinculo_ler on public.convite_vinculo for select to authenticated using (privado.pode_configurar(entidade_id));

-- Pessoa já ativa (com lotação) cujo pedido de administração venceu sem confirmação (I5 da
-- auditoria do PR #11): pode receber convite novo só com o vínculo de administração.
create function privado.admin_a_renovar(p public.pessoa) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.situacao = 'ativa' and p.administrador and p.user_id is not null
     and not exists (select 1 from public.perfil pf where pf.user_id = p.user_id and pf.entidade_id = p.entidade_id
                     and pf.papel = 'admin_entidade' and pf.ativo)
$$;
revoke all on function privado.admin_a_renovar(public.pessoa) from public;

-- Cadastro completo (D10): e-mail, CPF, cargo e caixa (ou administração). Emissão e aceite conferem.
create function privado.pessoa_completa(p public.pessoa) returns boolean
language sql immutable set search_path = '' as $$
  select p.email is not null and p.cpf_hmac is not null and p.cargo_id is not null and (p.area_id is not null or p.administrador)
$$;
revoke all on function privado.pessoa_completa(public.pessoa) from public;

-- Link: 32 bytes aleatórios em base64url (sem "="). Só o SHA-256 vai para o banco.
create function privado.novo_token() returns text
language sql volatile set search_path = '' as $$
  select rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=')
$$;
create function privado.hash_token(p_token text) returns bytea
language sql immutable set search_path = '' as $$
  select extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256')
$$;
revoke all on function privado.novo_token(), privado.hash_token(text) from public;

-- Emissão em lote (A8, I1, D9 com B1). Transacional e idempotente pela chave:
--   * em implantação, só a equipe Liame emite, com justificativa por lote (D9; B1 da auditoria
--     do PR #11: a administração já confirmada não emite antes da ativação);
--   * depois da ativação, só a administração da entidade emite, sem justificativa;
--   * ninguém convida a própria conta (sem autoconcessão: pela conta e pelo e-mail);
--   * a chave é conferida dentro da trava da estrutura (I1 da auditoria do PR #11): dois envios
--     simultâneos da mesma chave dão um lote só, e o segundo recebe o resultado do primeiro;
--   * um item inválido não emite nenhum e devolve a lista do que corrigir;
--   * repetir a mesma chave devolve o resultado do lote, SEM links (o link só aparece uma vez);
--   * pessoa já convidada recebe link novo e o anterior fica substituído ("Gerar links de novo").
create function public.emitir_convites(p_entidade uuid, p_pessoas uuid[], p_chave uuid, p_justificativa text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ent public.entidade%rowtype;
  v_equipe boolean := privado.e_equipe_liame();
  v_admin boolean := privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[]);
  v_lote public.lote_convite%rowtype;
  v_invalidos jsonb := '[]'::jsonb;
  v_saida jsonb := '[]'::jsonb;
  v_pessoa public.pessoa%rowtype;
  v_area public.area%rowtype;
  v_token text;
  v_convite uuid;
  v_anterior uuid;
  v_ids uuid[];
  v_uid uuid := (select auth.uid());
  v_meu_email text;
begin
  select * into v_ent from public.entidade where id = p_entidade;
  if not found or not ((v_equipe and v_ent.situacao = 'implantacao') or (v_admin and not v_equipe and v_ent.situacao = 'ativa')) then
    return privado.recusar(p_entidade, 'convite.emitir', 'sem_permissao');
  end if;
  if p_chave is null then
    raise exception 'Pedido sem chave' using errcode = 'check_violation', hint = 'pedido_invalido';
  end if;
  if v_equipe then
    perform privado.exige_justificativa(p_justificativa);
  end if;
  perform privado.trava_estrutura(p_entidade);
  -- I1 da 2ª auditoria do PR #11: a ativação usa a mesma trava. Depois dela, situação e autorização
  -- são lidas de novo: quem esperou uma ativação vê a entidade já ativa (e a equipe é recusada).
  select * into v_ent from public.entidade where id = p_entidade;
  v_equipe := privado.e_equipe_liame();
  v_admin := privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[]);
  if not ((v_equipe and v_ent.situacao = 'implantacao') or (v_admin and not v_equipe and v_ent.situacao = 'ativa')) then
    return privado.recusar(p_entidade, 'convite.emitir', 'sem_permissao');
  end if;

  -- Repetição do mesmo envio (ex.: a conexão caiu antes de mostrar os links): devolve o resultado.
  select * into v_lote from public.lote_convite where chave = p_chave;
  if found then
    if v_lote.entidade_id <> p_entidade then
      return privado.recusar(p_entidade, 'convite.emitir', 'pedido_invalido');
    end if;
    return jsonb_build_object('ok', true, 'repetido', true, 'lote_id', v_lote.id, 'convites', (
      select coalesce(jsonb_agg(jsonb_build_object('convite_id', c.id, 'pessoa_id', c.pessoa_id, 'nome', c.nome,
        'email', privado.mascara_email(c.email), 'situacao', c.situacao, 'expira_em', c.expira_em) order by c.nome), '[]')
      from public.convite c where c.lote_id = v_lote.id));
  end if;

  select lower(u.email) into v_meu_email from auth.users u where u.id = v_uid;
  v_ids := array(select distinct x from unnest(coalesce(p_pessoas, '{}')) x where x is not null);
  if cardinality(v_ids) = 0 then
    raise exception 'Escolha quem convidar' using errcode = 'check_violation', hint = 'pedido_invalido';
  end if;

  for v_pessoa in select * from public.pessoa where id = any (v_ids) order by nome for update loop
    if v_pessoa.entidade_id <> p_entidade then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'motivo', 'outra_entidade');
    elsif exists (select 1 from public.convite c where c.pessoa_id = v_pessoa.id and c.situacao = 'aguardando_confirmacao'
                  and c.aceito_em >= now() - interval '7 days') then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome, 'motivo', 'aguarda_confirmacao');
    elsif v_pessoa.situacao not in ('a_convidar', 'convidada') and not privado.admin_a_renovar(v_pessoa) then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome,
        'motivo', case v_pessoa.situacao when 'rascunho' then 'cadastro_incompleto' when 'ativa' then 'ja_ativa' else 'desligada' end);
    elsif v_pessoa.user_id = v_uid or v_pessoa.email = v_meu_email then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome, 'motivo', 'autoconcessao');
    elsif not privado.pessoa_completa(v_pessoa) then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome, 'motivo', 'cadastro_incompleto');
    elsif not privado.email_permitido(v_pessoa.email) then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome, 'motivo', 'email_fora_do_teste');
    elsif v_pessoa.area_id is not null and not exists (
            select 1 from public.area a left join public.unidade un on un.id = a.unidade_id
            where a.id = v_pessoa.area_id and a.ativa and (a.unidade_id is null or un.ativa)) then
      v_invalidos := v_invalidos || jsonb_build_object('pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome, 'motivo', 'caixa_desativada');
    end if;
  end loop;
  if cardinality(v_ids) <> (select count(*) from public.pessoa where id = any (v_ids)) then
    v_invalidos := v_invalidos || jsonb_build_object('motivo', 'pessoa_inexistente');
  end if;
  if jsonb_array_length(v_invalidos) > 0 then
    return jsonb_build_object('ok', false, 'erro', 'itens_invalidos', 'invalidos', v_invalidos);
  end if;

  insert into public.lote_convite (entidade_id, chave, criado_por, justificativa, total)
  values (p_entidade, p_chave, (select auth.uid()), privado.justificativa_em_curso(), cardinality(v_ids))
  returning * into v_lote;

  for v_pessoa in select * from public.pessoa where id = any (v_ids) order by nome loop
    -- Convite pendente anterior (mesmo vencido) fica substituído.
    select c.id into v_anterior from public.convite c where c.pessoa_id = v_pessoa.id and c.situacao = 'pendente';
    if v_anterior is not null then
      update public.convite set situacao = 'substituido', motivo = 'substituido' where id = v_anterior;
    end if;
    v_token := privado.novo_token();
    insert into public.convite (entidade_id, pessoa_id, lote_id, email, nome, token_hash, expira_em, criado_por, criado_por_tipo, motivo)
    values (p_entidade, v_pessoa.id, v_lote.id, v_pessoa.email, v_pessoa.nome, privado.hash_token(v_token), now() + interval '72 hours',
            v_uid, case when v_equipe then 'equipe' else 'administracao' end, null)
    returning id into v_convite;
    if v_anterior is not null then
      update public.convite set substituido_por = v_convite where id = v_anterior;
    end if;
    -- Pedido de administração vencido (I5 da auditoria do PR #11) fica substituído pelo novo.
    update public.convite set situacao = 'substituido', motivo = 'vencido', substituido_por = v_convite
    where pessoa_id = v_pessoa.id and situacao = 'aguardando_confirmacao';
    if v_pessoa.area_id is not null and v_pessoa.situacao <> 'ativa' then
      select * into v_area from public.area where id = v_pessoa.area_id;
      insert into public.convite_vinculo (convite_id, entidade_id, papel, unidade_id, area_id)
      values (v_convite, p_entidade, case when v_area.e_diretoria then 'diretor' else 'area' end::public.papel, v_area.unidade_id, v_area.id);
    end if;
    if v_pessoa.administrador then
      insert into public.convite_vinculo (convite_id, entidade_id, papel) values (v_convite, p_entidade, 'admin_entidade');
    end if;
    update public.pessoa set situacao = 'convidada', atualizado_em = now() where id = v_pessoa.id and situacao <> 'ativa';
    v_saida := v_saida || jsonb_build_object('convite_id', v_convite, 'pessoa_id', v_pessoa.id, 'nome', v_pessoa.nome,
      'email', privado.mascara_email(v_pessoa.email), 'token', v_token, 'situacao', 'pendente', 'expira_em', now() + interval '72 hours');
  end loop;

  perform privado.registrar_admin(p_entidade, 'convite.emitir_lote', 'lote_convite', v_lote.id, null,
    jsonb_build_object('convites', cardinality(v_ids)));
  return jsonb_build_object('ok', true, 'repetido', false, 'lote_id', v_lote.id, 'convites', v_saida);
end $$;

-- Revogar convite pendente (equipe em implantação ou administração).
create function public.revogar_convite(p_convite uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.convite%rowtype;
begin
  select * into v from public.convite where id = p_convite for update;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'convite.revogar', 'sem_permissao');
  end if;
  if v.situacao not in ('pendente', 'aguardando_confirmacao') then
    raise exception 'Este convite não está pendente' using errcode = 'check_violation', hint = 'convite_nao_pendente';
  end if;
  update public.convite set situacao = 'revogado', motivo = 'manual', revogado_por = (select auth.uid()), revogado_em = now()
  where id = v.id;
  update public.pessoa set situacao = 'a_convidar', atualizado_em = now()
  where id = v.pessoa_id and situacao = 'convidada';
  perform privado.registrar_admin(v.entidade_id, 'convite.revogar', 'convite', v.id, null,
    jsonb_build_object('email', privado.mascara_email(v.email)));
  return jsonb_build_object('ok', true);
end $$;

-- Página do convite (antes de entrar): só a entidade e o e-mail mascarado. Com p_email, diz se é o
-- e-mail do convite (a pessoa digita o próprio e-mail; o banco nunca o revela). Link inválido,
-- vencido, usado, revogado ou substituído: a mesma resposta.
create function public.consultar_convite(p_token text, p_email text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.convite%rowtype;
  v_ent text;
begin
  select * into v from public.convite where token_hash = privado.hash_token(p_token);
  if not found or v.situacao <> 'pendente' or v.expira_em < now()
     or not exists (select 1 from public.entidade e where e.id = v.entidade_id and e.situacao in ('implantacao', 'ativa')) then
    return jsonb_build_object('valido', false);
  end if;
  select e.nome into v_ent from public.entidade e where e.id = v.entidade_id;
  return jsonb_build_object(
    'valido', true, 'entidade', v_ent, 'email', privado.mascara_email(v.email),
    'email_confere', case when p_email is null then null else lower(btrim(p_email)) = v.email end,
    'pode_criar_conta', privado.e_homologacao() and privado.email_de_teste(v.email));
end $$;

-- Aceite (já autenticado com a conta do e-mail do convite). Trava o convite, revalida tudo e cria
-- os perfis numa transação. O perfil de administração só nasce na confirmação da equipe.
-- Revalidação (v4 + B1): a autorização de quem emitiu é a do momento da emissão; a ativação da
-- entidade, sozinha, não invalida o convite. Confere-se que quem emitiu não foi desligado.
create function public.aceitar_convite(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v public.convite%rowtype;
  v_pessoa public.pessoa%rowtype;
  v_vinc public.convite_vinculo%rowtype;
  v_motivo text;
  v_criados integer := 0;
  v_pulados integer := 0;
  v_admin boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'erro', 'sem_sessao');
  end if;
  select * into v from public.convite where token_hash = privado.hash_token(p_token) for update;
  if not found then
    return privado.recusar(null, 'convite.aceitar', 'convite_invalido');
  end if;
  if v.situacao in ('aceito', 'aguardando_confirmacao') then
    return jsonb_build_object('ok', false, 'erro', 'convite_utilizado');
  end if;
  if v.situacao <> 'pendente' or v.expira_em < now() then
    return privado.recusar(v.entidade_id, 'convite.aceitar', 'convite_invalido');
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid;
  select * into v_pessoa from public.pessoa where id = v.pessoa_id for update;

  v_motivo := case
    when v_email is distinct from v.email then 'email_diferente'
    when exists (select 1 from public.equipe_liame e where e.user_id = v_uid) then 'conta_da_equipe'
    when not exists (select 1 from public.entidade e where e.id = v.entidade_id and e.situacao in ('implantacao', 'ativa')) then 'entidade_indisponivel'
    when v_pessoa.situacao = 'desligada' then 'desligamento'
    when privado.desligado_depois(v.entidade_id, v.pessoa_id, v_uid, v.criado_em) then 'desligamento'
    when v.criado_por = v_uid then 'autoconcessao'
    when not privado.pessoa_completa(v_pessoa) then 'cadastro_incompleto'
    when v.criado_por_tipo = 'equipe' and not exists (select 1 from public.equipe_liame e where e.user_id = v.criado_por and e.ativo) then 'emissor_sem_permissao'
    when v.criado_por_tipo = 'administracao' and not exists (
           select 1 from public.perfil p where p.user_id = v.criado_por and p.entidade_id = v.entidade_id
             and p.papel = 'admin_entidade' and privado.perfil_vigente(p, 'estrutura')) then 'emissor_sem_permissao'
  end;
  if v_motivo = 'email_diferente' then
    -- Outra conta com o link: recusa sem gastar o convite.
    return privado.recusar(v.entidade_id, 'convite.aceitar', 'convite_invalido');
  end if;
  if v_motivo is not null then
    update public.convite set situacao = 'revogado', motivo = v_motivo, revogado_em = now() where id = v.id;
    perform privado.registrar_admin(v.entidade_id, 'convite.aceitar', 'convite', v.id, null, jsonb_build_object('motivo', v_motivo), 'recusa');
    return jsonb_build_object('ok', false, 'erro', 'convite_invalido');
  end if;

  for v_vinc in select * from public.convite_vinculo where convite_id = v.id loop
    if v_vinc.papel = 'admin_entidade' then
      v_admin := true;
      continue;
    end if;
    -- Só os vínculos que ainda valem: área e unidade ativas, não retirados depois da emissão e sem
    -- perfil igual desativado depois da emissão (concessão retirada não volta por convite antigo).
    if v_vinc.retirado_em is not null
       or not exists (select 1 from public.area a where a.id = v_vinc.area_id and a.ativa)
       or (v_vinc.unidade_id is not null and not exists (select 1 from public.unidade un where un.id = v_vinc.unidade_id and un.ativa))
       or exists (select 1 from privado.desligamento d
                  where d.entidade_id = v.entidade_id and d.user_id = v_uid and d.em > v.criado_em and d.papel = v_vinc.papel
                    and d.unidade_id is not distinct from v_vinc.unidade_id and d.area_id is not distinct from v_vinc.area_id) then
      v_pulados := v_pulados + 1;
      continue;
    end if;
    insert into public.perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao)
    values (v_uid, v.entidade_id, v_vinc.papel, v_vinc.unidade_id, v_vinc.area_id, v.nome)
    on conflict (user_id, entidade_id, papel, unidade_id, area_id, orgao_id) do update set ativo = true;
    v_criados := v_criados + 1;
  end loop;
  if v_criados = 0 and not v_admin then
    update public.convite set situacao = 'revogado', motivo = 'sem_vinculo_valido', revogado_em = now() where id = v.id;
    return privado.recusar(v.entidade_id, 'convite.aceitar', 'convite_invalido');
  end if;

  update public.convite set situacao = case when v_admin then 'aguardando_confirmacao' else 'aceito' end,
    aceito_por = v_uid, aceito_em = now()
  where id = v.id;
  update public.pessoa set user_id = v_uid, situacao = case when v_criados > 0 then 'ativa' else situacao end, atualizado_em = now()
  where id = v_pessoa.id;
  perform privado.registrar_admin(v.entidade_id, 'convite.aceitar', 'convite', v.id, null,
    jsonb_build_object('perfis', v_criados, 'nao_criados', v_pulados, 'aguarda_confirmacao', v_admin));
  return jsonb_build_object('ok', true, 'perfis', v_criados, 'nao_criados', v_pulados, 'aguarda_confirmacao', v_admin,
    'entidade_ativa', exists (select 1 from public.entidade e where e.id = v.entidade_id and e.situacao = 'ativa'));
end $$;

-- Confirmação do administrador pela equipe (v4, I2): cria o perfil de administração. Uma vez só,
-- até 7 dias depois do aceite, com justificativa e revalidação. B2 da auditoria do PR #11: quem
-- solicitou (emitiu o convite) continua com permissão — a equipe continua ativa (vale também
-- depois da ativação normal, B1); a administração continua administradora —, ninguém confirma
-- concessão a si mesmo e a pessoa não foi desligada depois do aceite. Tudo com o convite travado:
-- confirmar e desligar ao mesmo tempo dá um resultado só.
create function public.confirmar_administrador(p_convite uuid, p_justificativa text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.convite%rowtype;
  v_email text;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'convite.confirmar_administrador', 'sem_permissao');
  end if;
  perform privado.exige_justificativa(p_justificativa);
  select * into v from public.convite where id = p_convite for update;
  if not found then
    raise exception 'Convite não encontrado' using errcode = 'no_data_found', hint = 'nao_encontrado';
  end if;
  if v.situacao = 'aceito' and v.confirmado_em is not null then
    return jsonb_build_object('ok', false, 'erro', 'ja_confirmado');
  end if;
  if v.situacao <> 'aguardando_confirmacao' or v.aceito_em < now() - interval '7 days' then
    raise exception 'Este convite não aguarda confirmação (ou passou de 7 dias)' using errcode = 'check_violation', hint = 'convite_nao_pendente';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v.aceito_por;
  if v_email is distinct from v.email or v.aceito_por = (select auth.uid())
     or exists (select 1 from public.equipe_liame e where e.user_id = v.aceito_por)
     or v.aceito_por = v.criado_por
     -- B1 da 2ª auditoria: o cadastro atual ainda indica administração, com o mesmo e-mail, a mesma
     -- conta e completo (um pedido antigo não vale para um cadastro que mudou).
     or not exists (select 1 from public.pessoa pe
                    where pe.id = v.pessoa_id and pe.administrador and pe.email = v.email
                      and pe.user_id = v.aceito_por and privado.pessoa_completa(pe))
     or exists (select 1 from public.pessoa pe where pe.id = v.pessoa_id and pe.situacao = 'desligada')
     or privado.desligado_depois(v.entidade_id, v.pessoa_id, v.aceito_por, v.aceito_em)
     or (v.criado_por_tipo = 'equipe' and not exists (select 1 from public.equipe_liame e where e.user_id = v.criado_por and e.ativo))
     or (v.criado_por_tipo = 'administracao' and not exists (
           select 1 from public.perfil p where p.user_id = v.criado_por and p.entidade_id = v.entidade_id
             and p.papel = 'admin_entidade' and privado.perfil_vigente(p, 'estrutura')))
     or not exists (select 1 from public.entidade e where e.id = v.entidade_id and e.situacao in ('implantacao', 'ativa')) then
    raise exception 'A conta do convite não pode ser confirmada' using errcode = 'check_violation', hint = 'confirmacao_invalida';
  end if;
  insert into public.perfil (user_id, entidade_id, papel, nome_exibicao)
  values (v.aceito_por, v.entidade_id, 'admin_entidade', v.nome)
  on conflict (user_id, entidade_id, papel, unidade_id, area_id, orgao_id) do update set ativo = true;
  update public.convite set situacao = 'aceito', confirmado_por = (select auth.uid()), confirmado_em = now(),
    justificativa_confirmacao = privado.justificativa_em_curso()
  where id = v.id;
  update public.pessoa set situacao = 'ativa', atualizado_em = now() where id = v.pessoa_id;
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ 7b. retirada de acesso (B3 da auditoria do PR #11)
-- Automática, no banco, sem etapa nova para o usuário:
--   * desligar a pessoa (ou desativar o último perfil dela na entidade) revoga os convites pendentes
--     e o pedido de administração, com motivo "desligamento";
--   * a administradora que perde a administração: os convites que ela emitiu e ainda não foram
--     aceitos/confirmados são revogados ("emissor_sem_permissao"); o mesmo para quem sai da equipe;
--   * desativar área ou unidade retira o vínculo dos convites pendentes; o convite que fica sem
--     vínculo nenhum é revogado ("area_desativada"/"unidade_desativada"); os demais vínculos valem;
--   * cada retirada fica anotada (privado.desligamento) e o aceite recusa convite emitido antes dela.

create table privado.desligamento (
  id          bigint generated always as identity primary key,
  entidade_id uuid not null,
  pessoa_id   uuid,
  user_id     uuid,
  papel       public.papel,
  unidade_id  uuid,
  area_id     uuid,
  total       boolean not null,
  motivo      text not null,
  em          timestamptz not null default clock_timestamp()
);
comment on table privado.desligamento is
  'Retiradas de acesso (total = a pessoa saiu da entidade; senão, um perfil). O aceite recusa convite emitido antes.';
create index desligamento_pessoa on privado.desligamento (entidade_id, pessoa_id);
create index desligamento_usuario on privado.desligamento (entidade_id, user_id);
revoke all on table privado.desligamento from public;

create function privado.desligado_depois(p_entidade uuid, p_pessoa uuid, p_user uuid, p_desde timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.desligamento d
                 where d.entidade_id = p_entidade and d.total and d.em > p_desde
                   and (d.pessoa_id = p_pessoa or (p_user is not null and d.user_id = p_user)))
$$;
revoke all on function privado.desligado_depois(uuid, uuid, uuid, timestamptz) from public;

-- Revoga convites ainda não concluídos, com motivo, e registra cada um.
create function privado.revogar_convites(p_ids uuid[], p_motivo text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  n integer := 0;
begin
  for v in
    update public.convite set situacao = 'revogado', motivo = p_motivo, revogado_por = (select auth.uid()), revogado_em = now()
    where id = any (coalesce(p_ids, '{}')) and situacao in ('pendente', 'aguardando_confirmacao')
    returning id, entidade_id, pessoa_id, email
  loop
    update public.pessoa set situacao = 'a_convidar', atualizado_em = now() where id = v.pessoa_id and situacao = 'convidada';
    perform privado.registrar_admin(v.entidade_id, 'convite.revogar_automatico', 'convite', v.id, null,
      jsonb_build_object('motivo', p_motivo, 'email', privado.mascara_email(v.email)));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function privado.revogar_convites(uuid[], text) from public;

create function privado.ao_desligar_pessoa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao = 'desligada' and old.situacao <> 'desligada' then
    insert into privado.desligamento (entidade_id, pessoa_id, user_id, total, motivo)
    values (new.entidade_id, new.id, new.user_id, true, 'desligamento');
    perform privado.revogar_convites(array(select c.id from public.convite c where c.pessoa_id = new.id), 'desligamento');
    -- I2 da 2ª auditoria: os perfis da pessoa nesta entidade (lotação e administração) saem juntos.
    -- Outras entidades não mudam; a proteção do último administrador continua valendo (recusa tudo).
    if new.user_id is not null then
      update public.perfil set ativo = false where user_id = new.user_id and entidade_id = new.entidade_id and ativo;
    end if;
  end if;
  return null;
end $$;
create trigger pessoa_desligada after update of situacao on public.pessoa
  for each row execute function privado.ao_desligar_pessoa();

create function privado.ao_desativar_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_total boolean;
begin
  if not (old.ativo and not new.ativo) or new.entidade_id is null then
    return null;
  end if;
  v_total := not exists (select 1 from public.perfil p where p.user_id = new.user_id and p.entidade_id = new.entidade_id and p.ativo);
  insert into privado.desligamento (entidade_id, pessoa_id, user_id, papel, unidade_id, area_id, total, motivo)
  values (new.entidade_id,
          (select pe.id from public.pessoa pe where pe.entidade_id = new.entidade_id and pe.user_id = new.user_id limit 1),
          new.user_id, new.papel, new.unidade_id, new.area_id, v_total, 'perfil_desativado');
  if v_total then
    perform privado.revogar_convites(array(
      select c.id from public.convite c join public.pessoa pe on pe.id = c.pessoa_id
      where c.entidade_id = new.entidade_id and pe.user_id = new.user_id), 'desligamento');
  end if;
  if new.papel = 'admin_entidade' and not exists (
       select 1 from public.perfil p where p.user_id = new.user_id and p.entidade_id = new.entidade_id
         and p.papel = 'admin_entidade' and p.ativo) then
    perform privado.revogar_convites(array(
      select c.id from public.convite c
      where c.entidade_id = new.entidade_id and c.criado_por = new.user_id and c.criado_por_tipo = 'administracao'), 'emissor_sem_permissao');
  end if;
  return null;
end $$;
create trigger perfil_desativado after update of ativo on public.perfil
  for each row execute function privado.ao_desativar_perfil();

create function privado.ao_sair_da_equipe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativo and not new.ativo then
    perform privado.revogar_convites(array(
      select c.id from public.convite c where c.criado_por = new.user_id and c.criado_por_tipo = 'equipe'), 'emissor_sem_permissao');
  end if;
  return null;
end $$;
create trigger equipe_saiu after update of ativo on public.equipe_liame
  for each row execute function privado.ao_sair_da_equipe();

-- Área ou unidade desativada (o id de uma nunca coincide com o da outra: a mesma função serve).
create function privado.ao_desativar_estrutura() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := case tg_table_name when 'area' then 'area_desativada' else 'unidade_desativada' end;
  v_convites uuid[];
begin
  if not (old.ativa and not new.ativa) then
    return null;
  end if;
  with retirados as (
    update public.convite_vinculo cv set retirado_em = now(), retirado_motivo = v_motivo
    from public.convite c
    where c.id = cv.convite_id and c.entidade_id = new.entidade_id and c.situacao = 'pendente'
      and cv.retirado_em is null and cv.papel <> 'admin_entidade' and (cv.area_id = new.id or cv.unidade_id = new.id)
    returning cv.convite_id
  )
  select array_agg(distinct convite_id) into v_convites from retirados;
  perform privado.revogar_convites(array(
    select x from unnest(coalesce(v_convites, '{}')) x
    where not exists (select 1 from public.convite_vinculo cv where cv.convite_id = x and cv.retirado_em is null)), v_motivo);
  return null;
end $$;
create trigger area_desativada after update of ativa on public.area
  for each row execute function privado.ao_desativar_estrutura();
create trigger unidade_desativada after update of ativa on public.unidade
  for each row execute function privado.ao_desativar_estrutura();

-- ================================================================ 8. painel, resumo e registro

-- Requisitos de ativação revistos (B2): só os quatro obrigatórios travam; o resto é aviso.
-- Mesma assinatura da 2.5a (mudar_situacao_entidade e entidades_liame continuam usando).
create or replace function public.painel_implantacao(p_entidade uuid)
returns table (etapa text, rotulo text, ok boolean, obrigatoria boolean, detalhe text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.pode_configurar(p_entidade) then
    return;
  end if;
  return query
  with
    ent as (select e.id, e.nome, e.sigla from public.entidade e where e.id = p_entidade),
    u as (select count(*) filter (where ativa) as ativas from public.unidade where entidade_id = p_entidade),
    sem_dir as (
      select count(*) as n from public.unidade un
      where un.entidade_id = p_entidade and un.ativa
        and not exists (select 1 from public.area a where a.unidade_id = un.id and a.e_diretoria and a.ativa)
    ),
    dex as (select count(*) as n from public.area a where a.entidade_id = p_entidade and a.e_diretoria_executiva and a.ativa),
    adm as (select count(*) as n from public.perfil
            where entidade_id = p_entidade and papel = 'admin_entidade' and ativo),
    soltas as (select count(*) as n from public.area a
               where a.entidade_id = p_entidade and a.ativa and a.ligada_a_id is null
                 and not a.e_diretoria and not a.e_diretoria_executiva),
    vazias as (select count(*) as n from public.area a
               where a.entidade_id = p_entidade and a.ativa
                 and not exists (select 1 from public.pessoa pe where pe.area_id = a.id and pe.situacao <> 'desligada')
                 and not exists (select 1 from public.perfil p where p.area_id = a.id and p.ativo)),
    sem_tema as (select count(*) as n
                 from public.unidade un cross join public.especialidade e
                 left join lateral privado.destino_sugerido(p_entidade, un.id, e.id) d on true
                 where un.entidade_id = p_entidade and un.ativa and e.ativa and coalesce(d.motivo, '') <> 'destino_unidade'),
    incompletas as (select count(*) as n from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao = 'rascunho'),
    pendentes as (select count(*) as n from public.convite c
                  where c.entidade_id = p_entidade and c.situacao in ('pendente', 'aguardando_confirmacao'))
  select 'entidade', 'Cadastro da entidade', true, true, null::text from ent
  union all select 'dex', 'Diretoria Executiva', dex.n > 0, true, null from dex
  union all select 'diretorias', 'Unidade com diretoria', u.ativas > 0 and sem_dir.n = 0, true,
                   case when u.ativas = 0 then 'nenhuma unidade' when sem_dir.n > 0 then sem_dir.n || ' sem diretoria' end from u, sem_dir
  union all select 'administrador', 'Administrador confirmado', adm.n > 0, true,
                   case when adm.n = 0 then 'pendente' when adm.n = 1 then 'só 1 (recomendado: 2)' else adm.n || ' confirmados' end from adm
  union all select 'caixas_soltas', 'Caixas sem lugar no organograma', soltas.n = 0, false,
                   case when soltas.n > 0 then soltas.n || ' solta(s)' end from soltas
  union all select 'caixas_vazias', 'Caixas sem ninguém', vazias.n = 0, false,
                   case when vazias.n > 0 then vazias.n || ' sem ninguém' end from vazias
  union all select 'temas', 'Temas com caixa na unidade', sem_tema.n = 0, false,
                   case when sem_tema.n > 0 then sem_tema.n || ' vão para o Corporativo ou a diretoria' end from sem_tema
  union all select 'pessoas', 'Cadastros completos', incompletas.n = 0, false,
                   case when incompletas.n > 0 then incompletas.n || ' incompleto(s), fora do envio' end from incompletas
  union all select 'convites', 'Convites aceitos', pendentes.n = 0, false,
                   case when pendentes.n > 0 then pendentes.n || ' aguardando (não bloqueia)' end from pendentes;
end $$;

-- Resumo da implantação (S2), com indicadores que levam à etapa de correção.
create function public.resumo_implantacao(p_entidade uuid)
returns table (unidades integer, caixas integer, cargos integer, pessoas integer, prontas integer, incompletas integer,
               convidadas integer, ativas integer, caixas_sem_ninguem integer, temas_configurados integer)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::integer from public.unidade un where un.entidade_id = p_entidade and un.ativa),
    (select count(*)::integer from public.area a where a.entidade_id = p_entidade and a.ativa),
    (select count(*)::integer from public.cargo c where c.entidade_id = p_entidade and c.ativo),
    (select count(*)::integer from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao <> 'desligada'),
    (select count(*)::integer from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao = 'a_convidar'),
    (select count(*)::integer from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao = 'rascunho'),
    (select count(*)::integer from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao = 'convidada'),
    (select count(*)::integer from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao = 'ativa'),
    (select count(*)::integer from public.area a where a.entidade_id = p_entidade and a.ativa
       and not exists (select 1 from public.pessoa pe where pe.area_id = a.id and pe.situacao <> 'desligada')
       and not exists (select 1 from public.perfil p where p.area_id = a.id and p.ativo)),
    (select count(*)::integer from public.tema_destino t where t.entidade_id = p_entidade)
  where privado.pode_configurar(p_entidade)
$$;

-- Registro: campos permitidos das tabelas novas (CPF e e-mail só mascarados).
create or replace function privado.campos_registro(p_tabela text, p_linha jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_tabela
    when 'entidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'situacao', p_linha->'situacao',
      'cnpj', p_linha->'cnpj')
    when 'unidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'ativa', p_linha->'ativa')
    when 'area' then jsonb_build_object(
      'unidade_id', p_linha->'unidade_id', 'sigla', p_linha->'sigla', 'nome', p_linha->'nome',
      'e_diretoria', p_linha->'e_diretoria', 'recebe_ciencia', p_linha->'recebe_ciencia', 'ativa', p_linha->'ativa',
      'especialidade_id', p_linha->'especialidade_id', 'ligada_a_id', p_linha->'ligada_a_id',
      'e_diretoria_executiva', p_linha->'e_diretoria_executiva')
    when 'perfil' then jsonb_build_object(
      'user_id', p_linha->'user_id', 'papel', p_linha->'papel', 'unidade_id', p_linha->'unidade_id',
      'area_id', p_linha->'area_id', 'ativo', p_linha->'ativo')
    when 'orgao_externo' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'ativo', p_linha->'ativo')
    when 'monitor_unidade' then jsonb_build_object('perfil_id', p_linha->'perfil_id', 'unidade_id', p_linha->'unidade_id')
    when 'especialidade' then jsonb_build_object('codigo', p_linha->'codigo', 'nome', p_linha->'nome', 'ativa', p_linha->'ativa')
    when 'pedido_especialidade' then jsonb_build_object('nome', p_linha->'nome', 'situacao', p_linha->'situacao',
      'especialidade_id', p_linha->'especialidade_id')
    when 'equipe_liame' then jsonb_build_object('user_id', p_linha->'user_id', 'ativo', p_linha->'ativo')
    when 'cargo' then jsonb_build_object('nome', p_linha->'nome', 'unidade_id', p_linha->'unidade_id', 'ativo', p_linha->'ativo')
    when 'pessoa' then jsonb_build_object('nome', p_linha->'nome',
      'email', privado.mascara_email(p_linha->>'email'), 'cpf', p_linha->'cpf_mascarado',
      'cargo_id', p_linha->'cargo_id', 'area_id', p_linha->'area_id', 'administrador', p_linha->'administrador',
      'situacao', p_linha->'situacao')
    when 'tema_destino' then jsonb_build_object('unidade_id', p_linha->'unidade_id', 'especialidade_id', p_linha->'especialidade_id',
      'area_id', p_linha->'area_id')
    when 'tema_acompanhamento' then jsonb_build_object('unidade_id', p_linha->'unidade_id',
      'especialidade_id', p_linha->'especialidade_id', 'area_id', p_linha->'area_id')
    else '{}'::jsonb
  end
$$;

create trigger cargo_registra after insert or update on public.cargo
  for each row execute function privado.registra_alteracao();
create trigger pessoa_registra after insert or update on public.pessoa
  for each row execute function privado.registra_alteracao();
create trigger tema_destino_registra after insert or update on public.tema_destino
  for each row execute function privado.registra_alteracao();
create trigger tema_acompanhamento_registra after insert or update on public.tema_acompanhamento
  for each row execute function privado.registra_alteracao();

-- ---------------------------------------------------------------- acesso

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.salvar_entidade(uuid, text, text)',
    'public.marcar_etapa(uuid, integer)',
    'public.criar_unidade(uuid, text, text)',
    'public.excluir_unidade(uuid)',
    'public.importar_cargos(uuid, uuid[])',
    'public.salvar_cargo(uuid, uuid, uuid, text)',
    'public.remover_cargo(uuid)',
    'public.salvar_pessoa(uuid, uuid, text, text, text, uuid, uuid, boolean)',
    'public.excluir_pessoa(uuid)',
    'public.ver_cpf(uuid)',
    'public.definir_tema(uuid, uuid, uuid, uuid, uuid[])',
    'public.desativar_caixa(uuid, uuid)',
    'public.destinos_sugeridos(uuid, uuid)',
    'public.emitir_convites(uuid, uuid[], uuid, text)',
    'public.revogar_convite(uuid)',
    'public.aceitar_convite(text)',
    'public.confirmar_administrador(uuid, text)',
    'public.resumo_implantacao(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- Única função para quem ainda não entrou: a página do convite (protegida pelo link de 256 bits).
revoke all on function public.consultar_convite(text, text) from public;
grant execute on function public.consultar_convite(text, text) to anon, authenticated;

revoke all on table public.plataforma_config, public.cargo_padrao, public.cargo, public.pessoa, public.tema_destino,
  public.tema_acompanhamento, public.lote_convite, public.convite, public.convite_vinculo from public, anon, authenticated;
grant select on table public.cargo_padrao, public.cargo, public.tema_destino, public.tema_acompanhamento,
  public.lote_convite, public.convite_vinculo to authenticated;
-- Colunas sensíveis fora da API: CPF cifrado e HMAC (pessoa) e o resumo do link (convite).
grant select (id, entidade_id, nome, email, cpf_mascarado, cargo_id, area_id, administrador, situacao, user_id, criado_em, atualizado_em)
  on public.pessoa to authenticated;
grant select (id, entidade_id, pessoa_id, lote_id, email, nome, expira_em, situacao, motivo, criado_por_tipo, criado_em,
              aceito_em, confirmado_em, revogado_em, substituido_por)
  on public.convite to authenticated;
