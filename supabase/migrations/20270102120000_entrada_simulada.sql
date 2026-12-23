-- Caixa de entrada simulada (docs/PLANO-entrada-simulada.md v2, aprovado pelo Codex em 7fb91e4).
-- O documento "chega" como chegaria por e-mail, o protocolo central da entidade confere e inicia o
-- processo (ou marca "não é processo"), e o fluxo segue. Só onde o banco liga a simulação: sem a
-- configuração, tudo é recusado. Sem e-mail real, sem IA, sem anexo, só dados fictícios.

-- ================================================================ 1. configuração (ausente = desligada)

create table privado.configuracao (
  chave         text primary key check (chave in ('entrada_simulada', 'troca_de_usuario')),
  valor         jsonb not null,
  atualizado_em timestamptz not null default now()
);
revoke all on privado.configuracao from public, anon, authenticated;
comment on table privado.configuracao is
  'Recursos de homologação. Chave ausente = recurso desligado. Nunca ligar em produção.';

create function privado.recurso_ligado(p_chave text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.valor = 'true'::jsonb from privado.configuracao c where c.chave = p_chave), false)
$$;
revoke all on function privado.recurso_ligado(text) from public;

create function privado.exige_simulacao() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.recurso_ligado('entrada_simulada') then
    raise exception 'A entrada simulada não está ligada neste ambiente' using errcode = 'insufficient_privilege', hint = 'simulacao_desligada';
  end if;
end $$;
revoke all on function privado.exige_simulacao() from public;

-- ================================================================ 2. caixa do protocolo

alter table public.entidade add column caixa_protocolo_id uuid;
alter table public.entidade add constraint entidade_caixa_protocolo_fk
  foreign key (caixa_protocolo_id, id) references public.area (id, entidade_id);
comment on column public.entidade.caixa_protocolo_id is
  'Caixa do Corporativo que confere a Entrada (protocolo central). Nula = Diretoria Executiva.';

create function privado.valida_caixa_protocolo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.area%rowtype;
begin
  if tg_op = 'INSERT' and new.caixa_protocolo_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.caixa_protocolo_id is not distinct from old.caixa_protocolo_id then
    return new;
  end if;
  -- Só por definir_caixa_protocolo (fora das requisições, migrações e seed passam).
  if coalesce(current_setting('liame.definindo_caixa_protocolo', true), '') <> '1'
     and current_setting('role') in ('authenticated', 'anon') then
    raise exception 'A caixa do protocolo só é alterada pela configuração própria' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if new.caixa_protocolo_id is null then
    return new;
  end if;
  select * into v from public.area where id = new.caixa_protocolo_id;
  if not v.ativa then
    raise exception 'A caixa do protocolo precisa estar ativa' using errcode = 'check_violation', hint = 'caixa_protocolo_inativa';
  end if;
  if v.unidade_id is not null then
    raise exception 'A caixa do protocolo é do Corporativo' using errcode = 'check_violation', hint = 'caixa_protocolo_corporativo';
  end if;
  return new;
end $$;
create trigger entidade_caixa_protocolo before insert or update of caixa_protocolo_id on public.entidade
  for each row execute function privado.valida_caixa_protocolo();

-- Mesmas regras da caixa máxima: implantação, equipe; ativa, administração; suspensa, ninguém.
create function public.definir_caixa_protocolo(p_entidade uuid, p_area uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_area uuid := p_area;
  v_situacao public.situacao_entidade;
begin
  -- Configuração de homologação: só existe com a simulação ligada (I2 da auditoria do PR #20).
  perform privado.exige_simulacao();
  select e.situacao into v_situacao from public.entidade e where e.id = p_entidade for no key update;
  if v_situacao is null or not privado.pode_definir_caixa_maxima(p_entidade, v_situacao) then
    return privado.recusar(p_entidade, 'caixa_protocolo.definir',
                           case when v_situacao in ('implantacao', 'ativa') or v_situacao is null then 'sem_permissao'
                                else 'entidade_suspensa' end);
  end if;
  if v_area is not null and not exists (select 1 from public.area a where a.id = v_area and a.entidade_id = p_entidade) then
    raise exception 'Caixa inválida' using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
  if exists (select 1 from public.area a where a.id = v_area and a.e_diretoria_executiva) then
    v_area := null;
  end if;
  perform set_config('liame.definindo_caixa_protocolo', '1', true);
  update public.entidade set caixa_protocolo_id = v_area where id = p_entidade;
  perform set_config('liame.definindo_caixa_protocolo', '', true);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.definir_caixa_protocolo(uuid, uuid) from public, anon;
grant execute on function public.definir_caixa_protocolo(uuid, uuid) to authenticated;

create or replace function privado.campos_registro(p_tabela text, p_linha jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_tabela
    when 'entidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'situacao', p_linha->'situacao',
      'cnpj', p_linha->'cnpj', 'caixa_maxima_id', p_linha->'caixa_maxima_id',
      'caixa_protocolo_id', p_linha->'caixa_protocolo_id')
    when 'unidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'ativa', p_linha->'ativa',
      'caixa_maxima_id', p_linha->'caixa_maxima_id')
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
    when 'cargo' then jsonb_build_object('nome', p_linha->'nome', 'unidade_id', p_linha->'unidade_id',
      'corporativo', p_linha->'corporativo', 'ativo', p_linha->'ativo')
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

-- A caixa que confere agora: a configurada (ou a Diretoria Executiva) e, se estiver sem usuários
-- habilitados, a que recebe por ela (regra da caixa sem ninguém). Calculada na hora: trocar o
-- protocolo passa as mensagens novas ao novo responsável.
create function privado.caixa_do_protocolo(p_entidade uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.efetiva
  from privado.resolver_caixas(p_entidade, array[coalesce(
    (select e.caixa_protocolo_id from public.entidade e where e.id = p_entidade),
    (select a.id from public.area a where a.entidade_id = p_entidade and a.e_diretoria_executiva and a.ativa))]) r
$$;
revoke all on function privado.caixa_do_protocolo(uuid) from public;

-- Quem confere: perfil vigente (operação) da administração da entidade ou lotado na caixa do
-- protocolo. Monitora e equipe Liame nunca (B1 da auditoria do PR #18). Diretoria e área precisam de
-- área: sem protocolo efetivo (cadeia toda sem usuários habilitados), ninguém lotado confere, e um
-- perfil sem área nunca "coincide" com o nulo (B1 da auditoria do PR #20).
create function privado.pode_conferir_perfil(p public.perfil) returns boolean
language sql stable security definer set search_path = '' as $$
  -- coalesce: sem protocolo efetivo, a comparação dá NULL, e quem testa com "if not" deixaria passar
  -- (B1 da reauditoria do PR #20). O resultado é sempre true ou false.
  select coalesce(privado.perfil_vigente(p, 'operacao')
     and (p.papel = 'admin_entidade'
          or (p.papel in ('diretor', 'area') and p.area_id is not null
              and p.area_id = privado.caixa_do_protocolo(p.entidade_id))), false)
$$;
revoke all on function privado.pode_conferir_perfil(public.perfil) from public;

-- Leitura da Entrada só pelo perfil em uso (regra da Fase 2.2), nunca pela soma dos perfis (B2 da
-- auditoria do PR #20): quem está na GEMOD não vê a Entrada por ter também um perfil no protocolo.
create function privado.pode_conferir(p_entidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select privado.pode_conferir_perfil(p) from public.perfil p
                   where p.id = privado.perfil_em_uso() and p.user_id = (select auth.uid())
                     and p.entidade_id = p_entidade), false)
$$;
revoke all on function privado.pode_conferir(uuid) from public;

-- Perfis da própria pessoa que conferem a Entrada (sem dado de mensagem): o menu mostra a Entrada
-- quando a tela está num deles e leva o perfil no endereço. Os com área primeiro.
create function public.entrada_perfis(p_entidade uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when privado.recurso_ligado('entrada_simulada') then
    (select coalesce(array_agg(p.id order by (p.area_id is null), p.id), '{}'::uuid[]) from public.perfil p
     where p.user_id = (select auth.uid()) and p.entidade_id = p_entidade and privado.pode_conferir_perfil(p))
  end
$$;
revoke all on function public.entrada_perfis(uuid) from public, anon;
grant execute on function public.entrada_perfis(uuid) to authenticated;

-- A tela sabe se a simulação está ligada (seletores e telas de homologação somem sem ela).
create function public.entrada_simulada_ligada() returns boolean
language sql stable security definer set search_path = '' as $$
  select privado.recurso_ligado('entrada_simulada')
$$;
revoke all on function public.entrada_simulada_ligada() from public, anon;
grant execute on function public.entrada_simulada_ligada() to authenticated;

-- ================================================================ 3. mensagens

create type public.situacao_mensagem as enum ('nova', 'iniciada', 'nao_processo');
create type public.motivo_nao_processo as enum ('duplicada', 'nao_pertence', 'sem_documento', 'outro');

create table public.mensagem_entrada (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null references public.entidade (id),
  para_unidade_id  uuid,          -- "para" informado pelo órgão; nula = não informado
  orgao_id         uuid not null,
  remetente_nome   text not null check (char_length(btrim(remetente_nome)) between 2 and 120),
  remetente_email  text not null check (char_length(remetente_email) <= 200 and remetente_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Mesmos limites do Iniciar processo (I1 da auditoria do PR #20): nada é cortado ao iniciar.
  assunto          text not null check (char_length(btrim(assunto)) between 3 and 200),
  numero_documento text check (numero_documento is null or char_length(numero_documento) <= 80),
  texto            text not null check (char_length(btrim(texto)) between 10 and 100000),
  recebida_em      timestamptz not null default now(),
  simulada         boolean not null default true check (simulada),
  criado_por       uuid not null references auth.users (id),
  situacao         public.situacao_mensagem not null default 'nova',
  processo_id      uuid,
  motivo           public.motivo_nao_processo,
  tratada_por      uuid references auth.users (id),
  tratada_em       timestamptz,
  ordem            bigint generated always as identity,
  unique (id, entidade_id),
  foreign key (para_unidade_id, entidade_id) references public.unidade (id, entidade_id),
  foreign key (orgao_id, entidade_id) references public.orgao_externo (id, entidade_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  constraint mensagem_tratamento check (
    (situacao = 'nova' and processo_id is null and motivo is null and tratada_por is null and tratada_em is null)
    or (situacao = 'iniciada' and processo_id is not null and motivo is null and tratada_por is not null and tratada_em is not null)
    or (situacao = 'nao_processo' and processo_id is null and motivo is not null and tratada_por is not null and tratada_em is not null))
);
create index mensagem_entrada_lista on public.mensagem_entrada (entidade_id, situacao, recebida_em desc, ordem desc);
create unique index mensagem_entrada_processo on public.mensagem_entrada (processo_id) where processo_id is not null;
alter table public.mensagem_entrada enable row level security;
revoke all on public.mensagem_entrada from public, anon, authenticated; -- só pelas funções
comment on table public.mensagem_entrada is
  'Entrada simulada: mensagens fictícias de órgãos. Conteúdo original imutável; o tratamento muda uma vez.';

create table public.acesso_mensagem (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null,
  mensagem_id uuid not null,
  user_id     uuid not null references auth.users (id),
  criado_em   timestamptz not null default now(),
  foreign key (mensagem_id, entidade_id) references public.mensagem_entrada (id, entidade_id)
);
create index acesso_mensagem_msg on public.acesso_mensagem (mensagem_id, criado_em);
alter table public.acesso_mensagem enable row level security;
revoke all on public.acesso_mensagem from public, anon, authenticated;
comment on table public.acesso_mensagem is 'Registro de acesso ao texto das mensagens da Entrada (LGPD).';

-- Conteúdo original imutável; tratamento uma vez só; nada é apagado (I1).
create function privado.protege_mensagem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Mensagens não são apagadas' using errcode = 'insufficient_privilege', hint = 'imutavel';
  end if;
  if (new.id, new.entidade_id, new.para_unidade_id, new.orgao_id, new.remetente_nome, new.remetente_email,
      new.assunto, new.numero_documento, new.texto, new.recebida_em, new.simulada, new.criado_por, new.ordem)
     is distinct from
     (old.id, old.entidade_id, old.para_unidade_id, old.orgao_id, old.remetente_nome, old.remetente_email,
      old.assunto, old.numero_documento, old.texto, old.recebida_em, old.simulada, old.criado_por, old.ordem) then
    raise exception 'O conteúdo da mensagem não pode ser alterado' using errcode = 'insufficient_privilege', hint = 'imutavel';
  end if;
  if old.situacao <> 'nova' then
    raise exception 'Esta mensagem já foi tratada' using errcode = 'check_violation', hint = 'mensagem_ja_tratada';
  end if;
  return new;
end $$;
create trigger mensagem_entrada_protege before update or delete on public.mensagem_entrada
  for each row execute function privado.protege_mensagem();

create function privado.protege_acesso_mensagem() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'O registro de acesso não pode ser alterado' using errcode = 'insufficient_privilege', hint = 'imutavel';
end $$;
create trigger acesso_mensagem_protege before update or delete on public.acesso_mensagem
  for each row execute function privado.protege_acesso_mensagem();

-- ================================================================ 4. funções

-- Simular o envio do órgão: administração da entidade ou equipe Liame. A equipe não vê a Entrada.
create function public.simular_mensagem(
  p_entidade uuid, p_para_unidade uuid, p_orgao uuid, p_remetente_nome text, p_remetente_email text,
  p_assunto text, p_numero_documento text, p_texto text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_situacao public.situacao_entidade;
begin
  perform privado.exige_simulacao();
  select e.situacao into v_situacao from public.entidade e where e.id = p_entidade;
  if v_situacao is null or v_situacao = 'suspensa'
     or not (privado.e_equipe_liame() or privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[])) then
    raise exception 'Sem permissão para simular' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if not exists (select 1 from public.orgao_externo o where o.id = p_orgao and o.entidade_id = p_entidade and o.ativo) then
    raise exception 'Órgão inválido ou inativo' using errcode = 'check_violation', hint = 'orgao_invalido';
  end if;
  if p_para_unidade is not null
     and not exists (select 1 from public.unidade u where u.id = p_para_unidade and u.entidade_id = p_entidade and u.ativa) then
    raise exception 'Unidade inválida ou inativa' using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  insert into public.mensagem_entrada (entidade_id, para_unidade_id, orgao_id, remetente_nome, remetente_email,
                                       assunto, numero_documento, texto, criado_por)
  values (p_entidade, p_para_unidade, p_orgao, btrim(p_remetente_nome), lower(btrim(p_remetente_email)),
          btrim(p_assunto), nullif(btrim(p_numero_documento), ''), p_texto, (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.simular_mensagem(uuid, uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.simular_mensagem(uuid, uuid, uuid, text, text, text, text, text) to authenticated;

create function privado.retrato_mensagem(m public.mensagem_entrada) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'recebida_em', m.recebida_em, 'remetente_nome', m.remetente_nome, 'remetente_email', m.remetente_email,
    'assunto', m.assunto, 'numero_documento', m.numero_documento, 'situacao', m.situacao, 'motivo', m.motivo,
    'tratada_em', m.tratada_em,
    'orgao', (select jsonb_build_object('id', o.id, 'sigla', o.sigla, 'nome', o.nome) from public.orgao_externo o where o.id = m.orgao_id),
    'para', (select jsonb_build_object('id', u.id, 'sigla', u.sigla, 'nome', u.nome) from public.unidade u where u.id = m.para_unidade_id),
    'processo', (select jsonb_build_object('id', p.id, 'nup', p.nup) from public.processo p where p.id = m.processo_id))
$$;
revoke all on function privado.retrato_mensagem(public.mensagem_entrada) from public;

create function privado.mensagem_no_filtro(p_para uuid, p_unidade uuid, p_sem_unidade boolean) returns boolean
language sql immutable set search_path = '' as $$
  select case when coalesce(p_sem_unidade, false) then p_para is null
              when p_unidade is not null then p_para = p_unidade
              else true end
$$;
revoke all on function privado.mensagem_no_filtro(uuid, uuid, boolean) from public;

-- Lista (só metadados) e contadores, para quem confere pelo perfil em uso; null para os demais.
-- Filtro por unidade (I3 da auditoria do PR #20): p_unidade nula = todas; p_sem_unidade = só as
-- sem "para" informado. Contagens e total seguem o filtro.
create function public.entrada(p_entidade uuid, p_situacao public.situacao_mensagem default 'nova', p_pagina integer default 1,
                               p_unidade uuid default null, p_sem_unidade boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tam constant integer := 50;
begin
  perform privado.exige_simulacao();
  if not privado.pode_conferir(p_entidade) then
    return null;
  end if;
  return jsonb_build_object(
    'protocolo', (select jsonb_build_object('id', a.id, 'caminho', privado.caminho_area(a.id))
                  from public.area a where a.id = privado.caixa_do_protocolo(p_entidade)),
    'contagem', (select jsonb_build_object(
                   'nova', count(*) filter (where m.situacao = 'nova'),
                   'iniciada', count(*) filter (where m.situacao = 'iniciada'),
                   'nao_processo', count(*) filter (where m.situacao = 'nao_processo'))
                 from public.mensagem_entrada m where m.entidade_id = p_entidade
                   and privado.mensagem_no_filtro(m.para_unidade_id, p_unidade, p_sem_unidade)),
    'pagina', greatest(p_pagina, 1), 'por_pagina', v_tam,
    'total', (select count(*) from public.mensagem_entrada m where m.entidade_id = p_entidade and m.situacao = p_situacao
                and privado.mensagem_no_filtro(m.para_unidade_id, p_unidade, p_sem_unidade)),
    'itens', (select coalesce(jsonb_agg(privado.retrato_mensagem(x) order by x.recebida_em desc, x.ordem desc), '[]'::jsonb)
              from (select m.* from public.mensagem_entrada m
                    where m.entidade_id = p_entidade and m.situacao = p_situacao
                      and privado.mensagem_no_filtro(m.para_unidade_id, p_unidade, p_sem_unidade)
                    order by m.recebida_em desc, m.ordem desc
                    offset (greatest(p_pagina, 1) - 1) * v_tam limit v_tam) x));
end $$;
revoke all on function public.entrada(uuid, public.situacao_mensagem, integer, uuid, boolean) from public, anon;
grant execute on function public.entrada(uuid, public.situacao_mensagem, integer, uuid, boolean) to authenticated;

-- Contador do menu: null quando desligada ou sem permissão (o menu some), sem erro.
create function public.entrada_novas(p_entidade uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when privado.recurso_ligado('entrada_simulada') and privado.pode_conferir(p_entidade)
              then (select count(*)::integer from public.mensagem_entrada m where m.entidade_id = p_entidade and m.situacao = 'nova')
         end
$$;
revoke all on function public.entrada_novas(uuid) from public, anon;
grant execute on function public.entrada_novas(uuid) to authenticated;

-- Abrir: devolve o texto e registra o acesso na mesma transação (B1).
create function public.abrir_mensagem(p_entidade uuid, p_mensagem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.mensagem_entrada;
begin
  perform privado.exige_simulacao();
  if not privado.pode_conferir(p_entidade) then
    raise exception 'Sem permissão para abrir a mensagem' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  select * into m from public.mensagem_entrada where id = p_mensagem and entidade_id = p_entidade;
  if not found then
    raise exception 'Mensagem não encontrada' using errcode = 'check_violation', hint = 'mensagem_invalida';
  end if;
  insert into public.acesso_mensagem (entidade_id, mensagem_id, user_id) values (m.entidade_id, m.id, (select auth.uid()));
  return privado.retrato_mensagem(m) || jsonb_build_object('texto', m.texto);
end $$;
revoke all on function public.abrir_mensagem(uuid, uuid) from public, anon;
grant execute on function public.abrir_mensagem(uuid, uuid) to authenticated;

-- Trava comum de iniciar e "não é processo" (B2): a mensagem com for update, situação reconferida.
create function privado.travar_mensagem(v_perfil public.perfil, p_mensagem uuid) returns public.mensagem_entrada
language plpgsql security definer set search_path = '' as $$
declare
  m public.mensagem_entrada;
begin
  perform privado.exige_simulacao();
  select * into m from public.mensagem_entrada where id = p_mensagem and entidade_id = v_perfil.entidade_id for update;
  if not found then
    raise exception 'Mensagem não encontrada' using errcode = 'check_violation', hint = 'mensagem_invalida';
  end if;
  if privado.pode_conferir_perfil(v_perfil) is not true then
    raise exception 'Só o protocolo e a administração tratam a Entrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if m.situacao <> 'nova' then
    raise exception 'Esta mensagem já foi tratada' using errcode = 'check_violation', hint = 'mensagem_ja_tratada';
  end if;
  return m;
end $$;
revoke all on function privado.travar_mensagem(public.perfil, uuid) from public;

create function public.marcar_nao_processo(p_perfil uuid, p_mensagem uuid, p_motivo public.motivo_nao_processo) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil := privado.perfil_atuante(p_perfil);
begin
  perform privado.travar_mensagem(v_perfil, p_mensagem);
  if p_motivo is null then
    raise exception 'Escolha o motivo' using errcode = 'check_violation', hint = 'motivo_invalido';
  end if;
  update public.mensagem_entrada
  set situacao = 'nao_processo', motivo = p_motivo, tratada_por = v_perfil.user_id, tratada_em = now()
  where id = p_mensagem;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.marcar_nao_processo(uuid, uuid, public.motivo_nao_processo) from public, anon;
grant execute on function public.marcar_nao_processo(uuid, uuid, public.motivo_nao_processo) to authenticated;

-- Iniciar processo a partir da mensagem: na mesma transação, trava a mensagem, autua pela regra de
-- sempre (autuar, que continua igual para o "Iniciar processo" sem mensagem: I4) com o texto e a data
-- de recebimento da mensagem guardada (I1; prazo contado da data da mensagem) e marca "iniciada".
-- Qualquer falha desfaz tudo e a mensagem continua nova.
create function public.autuar_mensagem(
  p_perfil uuid, p_mensagem uuid, p_unidade uuid, p_orgao uuid, p_tipo text, p_assunto text, p_objeto text,
  p_numero_documento text, p_prazo_tipo public.prazo_tipo, p_prazo_dias integer, p_prazo_data date,
  p_areas uuid[], p_risco text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil := privado.perfil_atuante(p_perfil);
  m public.mensagem_entrada;
  v_id uuid;
begin
  m := privado.travar_mensagem(v_perfil, p_mensagem);
  v_id := public.autuar(p_perfil, p_unidade, p_orgao, p_tipo, p_assunto, p_objeto, p_numero_documento,
                        m.texto, (m.recebida_em at time zone 'America/Sao_Paulo')::date,
                        p_prazo_tipo, p_prazo_dias, p_prazo_data, p_areas, p_risco);
  update public.mensagem_entrada
  set situacao = 'iniciada', processo_id = v_id, tratada_por = v_perfil.user_id, tratada_em = now()
  where id = p_mensagem;
  return v_id;
end $$;
revoke all on function public.autuar_mensagem(uuid, uuid, uuid, uuid, text, text, text, text, public.prazo_tipo, integer, date, uuid[], text) from public, anon;
grant execute on function public.autuar_mensagem(uuid, uuid, uuid, uuid, text, text, text, text, public.prazo_tipo, integer, date, uuid[], text) to authenticated;

-- Origem do processo, para o quadro "Iniciado a partir da mensagem" (só para quem confere).
create function public.mensagem_do_processo(p_processo uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'remetente_nome', m.remetente_nome, 'recebida_em', m.recebida_em)
  from public.mensagem_entrada m
  where m.processo_id = p_processo and privado.recurso_ligado('entrada_simulada') and privado.pode_conferir(m.entidade_id)
$$;
revoke all on function public.mensagem_do_processo(uuid) from public, anon;
grant execute on function public.mensagem_do_processo(uuid) to authenticated;
