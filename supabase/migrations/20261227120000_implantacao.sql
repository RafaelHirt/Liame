-- Fase 2.5a · Implantação: estrutura e Ambiente Liame (plano v4 aprovado com ajustes pelo Codex em
-- 20/12/2026; decisões D1–D6 do Rafael). Migração ADITIVA: tabelas novas, colunas novas que podem
-- ser nulas (ou com padrão para as linhas existentes), ajudantes de acesso recriados para usar a
-- regra central `privado.perfil_vigente`. Nenhuma política existente é afrouxada.
--
-- Conteúdo:
--   1. estados da entidade (implantação, ativa, suspensa) e a regra central de autorização;
--   2. equipe Liame (identidade separada dos perfis dos clientes, segundo fator obrigatório);
--   3. registro administrativo (só inclusão);
--   4. especialidades (catálogo único) e pedidos de especialidade;
--   5. organograma ("ligada diretamente a");
--   6. último administrador, painel de implantação e funções do Ambiente Liame.

-- ================================================================ 1. estados e regra central

create type public.situacao_entidade as enum ('implantacao', 'ativa', 'suspensa');

-- As entidades que já existem continuam ativas; as novas nascem em implantação.
alter table public.entidade add column situacao public.situacao_entidade not null default 'ativa';
alter table public.entidade alter column situacao set default 'implantacao';
comment on column public.entidade.situacao is
  'implantacao: só equipe Liame e administração (estrutura); ativa: uso normal; suspensa: ninguém da entidade entra.';

-- Regra central (B1 da 2ª auditoria): todo ajudante de acesso decide por aqui se um perfil vale.
--   'operacao'  = trabalhar (processos, documentos, contadores, monitoria): só em entidade ativa;
--   'estrutura' = ler a entidade e configurar a estrutura: entidade ativa, ou em implantação quando
--                 o perfil é da administração da entidade.
-- Entidade suspensa: nada. Operação desconhecida: nada (fail-closed).
create function privado.perfil_vigente(p public.perfil, p_operacao text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p.ativo, false) and exists (
    select 1 from public.entidade e
    where e.id = p.entidade_id
      and (
        (p_operacao in ('operacao', 'estrutura') and e.situacao = 'ativa')
        or (p_operacao = 'estrutura' and e.situacao = 'implantacao' and p.papel = 'admin_entidade')
      )
  )
$$;
revoke all on function privado.perfil_vigente(public.perfil, text) from public;

-- Ajudantes recriados: mesmas assinaturas, mesmas regras, trocando `perfil.ativo` pela regra central.
create or replace function privado.entidades_do_usuario() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.entidade_id from public.perfil p
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'estrutura')
$$;

create or replace function privado.tem_papel(p_entidade uuid, p_papeis public.papel[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfil p
    where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'estrutura')
      and p.entidade_id = p_entidade and p.papel = any (p_papeis)
  )
$$;

create or replace function privado.entidades_acesso_pleno() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.entidade_id from public.perfil p
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'estrutura') and p.papel <> 'monitor_liame'
$$;

create or replace function privado.perfis_monitor_ativos() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.perfil p
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'operacao') and p.papel = 'monitor_liame'
$$;

create or replace function privado.unidades_monitoradas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select mu.unidade_id from public.monitor_unidade mu
  join public.perfil p on p.id = mu.perfil_id
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'operacao') and p.papel = 'monitor_liame'
$$;

create or replace function privado.areas_do_usuario() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.area_id from public.perfil p
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'operacao') and p.area_id is not null
$$;

create or replace function privado.perfil_ve_processo(p_perfil uuid, p_entidade uuid, p_unidade uuid, p_processo uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfil pf
    where pf.id = p_perfil and privado.perfil_vigente(pf, 'operacao') and pf.entidade_id = p_entidade
      and (
        pf.papel = 'admin_entidade'
        or (pf.papel = 'diretor' and (pf.unidade_id is null or pf.unidade_id = p_unidade))
        or (pf.papel in ('diretor', 'area') and pf.area_id is not null and (
              exists (select 1 from public.processo_area pa where pa.processo_id = p_processo and pa.area_id = pf.area_id)
              or exists (select 1 from public.retorno_programado r
                         where r.processo_id = p_processo and r.situacao = 'pendente'
                           and pf.area_id in (r.area_origem_id, r.area_destino_id))))
        or (pf.papel = 'monitor_liame' and exists (
              select 1 from public.monitor_unidade mu where mu.perfil_id = pf.id and mu.unidade_id = p_unidade))
      )
  )
$$;

-- Perfil em uso: o que a tela usa para ler (inclui a administração de entidade em implantação).
create or replace function privado.perfil_em_uso() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_txt text := privado.perfil_do_cabecalho();
  v_id uuid;
begin
  if v_uid is null then
    return null;
  end if;
  if v_txt is not null then
    if v_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return null;
    end if;
    select p.id into v_id from public.perfil p
    where p.id = v_txt::uuid and p.user_id = v_uid and privado.perfil_vigente(p, 'estrutura');
    return v_id;
  end if;
  select min(p.id::text)::uuid into v_id from public.perfil p
  where p.user_id = v_uid and privado.perfil_vigente(p, 'estrutura')
  having count(*) = 1;
  return v_id;
end $$;

-- Perfil que age num processo: só em entidade ativa. Perfil ativo de entidade fora de uso recebe
-- uma mensagem própria (entidade_indisponivel), o resto continua igual.
create or replace function privado.perfil_atuante(p_perfil uuid) returns public.perfil
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.perfil%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception 'Sessão expirada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  select * into v from public.perfil where id = p_perfil and user_id = (select auth.uid()) and ativo;
  if not found then
    raise exception 'Perfil inválido para esta ação' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if not privado.perfil_vigente(v, 'operacao') then
    raise exception 'A entidade não está disponível para uso' using errcode = 'insufficient_privilege', hint = 'entidade_indisponivel';
  end if;
  if privado.perfil_em_uso() is distinct from v.id then
    if privado.perfil_do_cabecalho() is null then
      raise exception 'Escolha a área em que está' using errcode = 'insufficient_privilege', hint = 'perfil_nao_selecionado';
    end if;
    raise exception 'A ação usa outra área que não a selecionada' using errcode = 'insufficient_privilege', hint = 'perfil_divergente';
  end if;
  return v;
end $$;

-- ================================================================ 2. equipe Liame

create table public.equipe_liame (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  nome      text not null check (char_length(btrim(nome)) between 2 and 120),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
comment on table public.equipe_liame is
  'Equipe Liame (acima das entidades). Entra e sai só por SQL, pelo Rafael. Nunca tem perfil de cliente.';
alter table public.equipe_liame enable row level security;
-- Sem políticas: ninguém lê ou grava pela API. O app usa public.minha_equipe_liame().

-- Equipe Liame ativa E com segundo fator (aal2) nesta sessão. Conferido a cada requisição.
create function privado.e_equipe_liame() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.equipe_liame e where e.user_id = (select auth.uid()) and e.ativo)
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;
revoke all on function privado.e_equipe_liame() from public;
grant execute on function privado.e_equipe_liame() to authenticated;

-- Para o app decidir a rota: 'nao' (não é da equipe), 'precisa_mfa' (é, mas a sessão não passou
-- pelo segundo fator) ou 'ok'. Só fala da própria conta.
create function public.minha_equipe_liame() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.equipe_liame e where e.user_id = (select auth.uid()) and e.ativo) then 'nao'
    when coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then 'precisa_mfa'
    else 'ok'
  end
$$;
revoke all on function public.minha_equipe_liame() from public, anon;
grant execute on function public.minha_equipe_liame() to authenticated;

-- Separação de identidades (B1): conta da equipe nunca tem perfil ativo, e vice-versa. A trava por
-- conta serializa inclusões simultâneas dos dois lados (cada consulta abaixo vê o que já foi gravado).
create function privado.trava_identidade(p_user uuid) returns void
language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('liame:identidade:' || p_user::text, 0))
$$;
revoke all on function privado.trava_identidade(uuid) from public;

create function privado.equipe_sem_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ativo then
    perform privado.trava_identidade(new.user_id);
    if exists (select 1 from public.perfil p where p.user_id = new.user_id and p.ativo) then
      raise exception 'Esta conta tem perfil ativo em uma entidade: a equipe Liame usa contas separadas'
        using errcode = 'check_violation', hint = 'identidade_misturada';
    end if;
  end if;
  return new;
end $$;
create trigger equipe_sem_perfil before insert or update of ativo, user_id on public.equipe_liame
  for each row execute function privado.equipe_sem_perfil();

create function privado.perfil_sem_equipe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ativo then
    perform privado.trava_identidade(new.user_id);
    if exists (select 1 from public.equipe_liame e where e.user_id = new.user_id and e.ativo) then
      raise exception 'Esta conta é da equipe Liame: perfis de entidade usam contas separadas'
        using errcode = 'check_violation', hint = 'identidade_misturada';
    end if;
  end if;
  return new;
end $$;
create trigger perfil_sem_equipe before insert or update of ativo, user_id on public.perfil
  for each row execute function privado.perfil_sem_equipe();

-- Última conta da equipe nunca é desativada nem apagada (recuperação pelo painel do Supabase).
create function privado.protege_ultima_equipe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativo and (tg_op = 'DELETE' or not new.ativo) then
    perform pg_advisory_xact_lock(hashtextextended('liame:equipe', 0));
    if not exists (select 1 from public.equipe_liame e where e.ativo and e.user_id <> old.user_id) then
      raise exception 'É a última conta ativa da equipe Liame: cadastre outra antes de desativar esta'
        using errcode = 'check_violation', hint = 'ultima_equipe';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger equipe_protege_ultima before update of ativo or delete on public.equipe_liame
  for each row execute function privado.protege_ultima_equipe();

-- ================================================================ 3. registro administrativo

create table public.registro_administrativo (
  id            bigint generated always as identity primary key,
  em            timestamptz not null default now(),
  autor         uuid,                    -- conta real (auth.uid()); nula = sistema
  autor_tipo    text not null check (autor_tipo in ('equipe', 'administracao', 'sistema')),
  entidade_id   uuid references public.entidade (id),
  operacao      text not null check (char_length(operacao) between 3 and 80),
  alvo_tabela   text,
  alvo_id       uuid,
  antes         jsonb,                   -- só campos permitidos (nunca senha, token, link ou e-mail completo)
  depois        jsonb,
  justificativa text check (justificativa is null or char_length(justificativa) between 10 and 500),
  resultado     text not null default 'sucesso' check (resultado in ('sucesso', 'recusa')),
  -- Eventos vindos do Auth (segundo fator, 3ª auditoria do PR #9): a conta afetada nem sempre é
  -- quem fez a operação. Nesses eventos o autor só é preenchido quando comprovado (sessão da própria
  -- aplicação) ou declarado na recuperação administrativa; senão fica nulo e "nao_comprovada".
  afetado       uuid,
  origem        text check (origem is null or origem in
                  ('aplicacao', 'servico_autenticacao', 'banco_direto', 'recuperacao_administrativa', 'conferencia')),
  autoria       text check (autoria is null or autoria in ('comprovada', 'declarada', 'nao_comprovada'))
);
comment on table public.registro_administrativo is
  'Registro administrativo da plataforma e de cada entidade. Só inclusão. Nunca senhas, tokens, links ou chaves.';
create index registro_administrativo_entidade on public.registro_administrativo (entidade_id, em desc, id desc);
create index registro_administrativo_em on public.registro_administrativo (em desc, id desc);
create index registro_administrativo_mfa on public.registro_administrativo (operacao, alvo_id)
  where operacao like 'mfa.%';
create trigger registro_administrativo_imutavel before update or delete on public.registro_administrativo
  for each row execute function privado.impede_alteracao();
create trigger registro_administrativo_sem_truncate before truncate on public.registro_administrativo
  for each statement execute function privado.impede_alteracao();
alter table public.registro_administrativo enable row level security;
create policy registro_ler on public.registro_administrativo for select to authenticated
  using (privado.e_equipe_liame()
         or (entidade_id is not null and privado.tem_papel(entidade_id, array['admin_entidade']::public.papel[])));

-- Justificativa da operação em curso (posta pelas funções privilegiadas, lida pelos gatilhos).
create function privado.justificativa_em_curso() returns text
language sql stable set search_path = '' as $$
  select nullif(current_setting('liame.justificativa', true), '')
$$;
revoke all on function privado.justificativa_em_curso() from public;

create function privado.registrar_admin(
  p_entidade uuid, p_operacao text, p_alvo_tabela text, p_alvo_id uuid,
  p_antes jsonb, p_depois jsonb, p_resultado text default 'sucesso', p_justificativa text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  insert into public.registro_administrativo
    (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, antes, depois, justificativa, resultado)
  values (
    v_uid,
    case
      when v_uid is null then 'sistema'
      when exists (select 1 from public.equipe_liame e where e.user_id = v_uid) then 'equipe'
      else 'administracao'
    end,
    p_entidade, p_operacao, p_alvo_tabela, p_alvo_id, p_antes, p_depois,
    coalesce(p_justificativa, privado.justificativa_em_curso()), p_resultado
  );
end $$;
revoke all on function privado.registrar_admin(uuid, text, text, uuid, jsonb, jsonb, text, text) from public;

-- Valida a justificativa das operações privilegiadas (10 a 500 caracteres) e a põe em curso.
create function privado.exige_justificativa(p_texto text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v text := btrim(coalesce(p_texto, ''));
begin
  if char_length(v) not between 10 and 500 then
    raise exception 'Escreva uma justificativa de 10 a 500 caracteres' using errcode = 'check_violation', hint = 'justificativa_invalida';
  end if;
  perform set_config('liame.justificativa', v, true);
  return v;
end $$;
revoke all on function privado.exige_justificativa(text) from public;

-- Recusa de permissão: grava o evento e devolve o resultado sem exceção (a recusa é resultado).
create function privado.recusar(p_entidade uuid, p_operacao text, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.registrar_admin(p_entidade, p_operacao, null, null, null,
                                  jsonb_build_object('motivo', p_motivo), 'recusa', null);
  return jsonb_build_object('ok', false, 'erro', p_motivo);
end $$;
revoke all on function privado.recusar(uuid, text, text) from public;

-- Campos permitidos por tabela no registro (lista fechada; o resto nunca é gravado).
create function privado.campos_registro(p_tabela text, p_linha jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_tabela
    when 'entidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'situacao', p_linha->'situacao')
    when 'unidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'ativa', p_linha->'ativa')
    when 'area' then jsonb_build_object(
      'unidade_id', p_linha->'unidade_id', 'sigla', p_linha->'sigla', 'nome', p_linha->'nome',
      'e_diretoria', p_linha->'e_diretoria', 'recebe_ciencia', p_linha->'recebe_ciencia', 'ativa', p_linha->'ativa',
      'especialidade_id', p_linha->'especialidade_id', 'ligada_a_id', p_linha->'ligada_a_id')
    when 'perfil' then jsonb_build_object(
      'user_id', p_linha->'user_id', 'papel', p_linha->'papel', 'unidade_id', p_linha->'unidade_id',
      'area_id', p_linha->'area_id', 'ativo', p_linha->'ativo')
    when 'orgao_externo' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'ativo', p_linha->'ativo')
    when 'monitor_unidade' then jsonb_build_object('perfil_id', p_linha->'perfil_id', 'unidade_id', p_linha->'unidade_id')
    when 'especialidade' then jsonb_build_object('codigo', p_linha->'codigo', 'nome', p_linha->'nome', 'ativa', p_linha->'ativa')
    when 'pedido_especialidade' then jsonb_build_object('nome', p_linha->'nome', 'situacao', p_linha->'situacao',
      'especialidade_id', p_linha->'especialidade_id')
    when 'equipe_liame' then jsonb_build_object('user_id', p_linha->'user_id', 'ativo', p_linha->'ativo')
    else '{}'::jsonb
  end
$$;
revoke all on function privado.campos_registro(text, jsonb) from public;

-- Gatilho genérico de registro: inclusão e alteração (só quando um campo permitido muda).
create function privado.registra_alteracao() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_novo jsonb := to_jsonb(new);
  v_antes jsonb := case when tg_op = 'UPDATE' then privado.campos_registro(tg_table_name, to_jsonb(old)) end;
  v_depois jsonb := privado.campos_registro(tg_table_name, v_novo);
  v_entidade uuid := case
    when tg_table_name = 'entidade' then (v_novo->>'id')::uuid
    when v_novo ? 'entidade_id' then (v_novo->>'entidade_id')::uuid
  end;
  v_alvo uuid := case when v_novo ? 'id' then (v_novo->>'id')::uuid
                      when v_novo ? 'user_id' then (v_novo->>'user_id')::uuid
                      when v_novo ? 'perfil_id' then (v_novo->>'perfil_id')::uuid end;
begin
  if tg_op = 'UPDATE' and v_antes = v_depois then
    return new;
  end if;
  perform privado.registrar_admin(v_entidade, tg_table_name || case tg_op when 'INSERT' then '.incluir' else '.alterar' end,
                                  tg_table_name, v_alvo, v_antes, v_depois);
  return new;
end $$;

create trigger entidade_registra after insert or update on public.entidade
  for each row execute function privado.registra_alteracao();
create trigger unidade_registra after insert or update on public.unidade
  for each row execute function privado.registra_alteracao();
create trigger area_registra after insert or update on public.area
  for each row execute function privado.registra_alteracao();
create trigger perfil_registra after insert or update on public.perfil
  for each row execute function privado.registra_alteracao();
create trigger orgao_registra after insert or update on public.orgao_externo
  for each row execute function privado.registra_alteracao();
create trigger monitor_unidade_registra after insert or update on public.monitor_unidade
  for each row execute function privado.registra_alteracao();
create trigger equipe_liame_registra after insert or update on public.equipe_liame
  for each row execute function privado.registra_alteracao();

-- ================================================================ estados: só por função, com justificativa

-- A situação só muda por public.mudar_situacao_entidade (que põe a marca abaixo), nunca por
-- atualização direta (a política entidade_admin_altera continua permitindo à administração
-- editar a própria entidade, mas não o estado).
create function privado.situacao_so_por_funcao() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.situacao is distinct from old.situacao
     and coalesce(current_setting('liame.mudando_situacao', true), '') <> new.id::text then
    raise exception 'O estado da entidade só muda pelo Ambiente Liame' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return new;
end $$;
create trigger entidade_situacao_protegida before update of situacao on public.entidade
  for each row execute function privado.situacao_so_por_funcao();

-- Trava da estrutura de uma entidade: serializa ativação, organograma, diretoria e último
-- administrador (duas operações da mesma entidade nunca validam em paralelo).
create function privado.trava_estrutura(p_entidade uuid) returns void
language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('liame:estrutura:' || p_entidade::text, 0))
$$;
revoke all on function privado.trava_estrutura(uuid) from public;

-- ================================================================ 4. especialidades

create table public.especialidade (
  id        uuid primary key default gen_random_uuid(),
  codigo    text not null unique check (codigo ~ '^[A-Z]{2,6}$'),
  nome      text not null unique check (char_length(btrim(nome)) between 2 and 80),
  descricao text check (descricao is null or char_length(descricao) <= 500),
  ativa     boolean not null default true,
  criado_em timestamptz not null default now()
);
comment on table public.especialidade is
  'Catálogo único do Liame (igual para todas as entidades). O código é permanente; o nome pode mudar.';
alter table public.especialidade enable row level security;
create policy especialidade_ler on public.especialidade for select to authenticated using (true);
-- Gravação só pelas funções da equipe (sem políticas de inclusão/alteração).

create function privado.codigo_permanente() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.codigo is distinct from old.codigo then
    raise exception 'O código da especialidade é permanente' using errcode = 'check_violation', hint = 'codigo_permanente';
  end if;
  return new;
end $$;
create trigger especialidade_codigo_permanente before update on public.especialidade
  for each row execute function privado.codigo_permanente();
create trigger especialidade_registra after insert or update on public.especialidade
  for each row execute function privado.registra_alteracao();

alter table public.area add column especialidade_id uuid references public.especialidade (id);
comment on column public.area.especialidade_id is 'Especialidade do catálogo do Liame. Nula = "A definir".';
create index area_especialidade on public.area (especialidade_id);

create table public.pedido_especialidade (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null references public.entidade (id),
  nome             text not null check (char_length(btrim(nome)) between 2 and 80),
  motivo           text not null check (char_length(btrim(motivo)) between 10 and 500),
  situacao         text not null default 'pendente' check (situacao in ('pendente', 'aprovado', 'recusado')),
  resposta         text check (resposta is null or char_length(resposta) <= 500),
  especialidade_id uuid references public.especialidade (id),
  pedido_por       uuid not null,
  pedido_em        timestamptz not null default now(),
  respondido_por   uuid,
  respondido_em    timestamptz
);
create index pedido_especialidade_situacao on public.pedido_especialidade (situacao, pedido_em desc, id);
create index pedido_especialidade_entidade on public.pedido_especialidade (entidade_id, pedido_em desc);
alter table public.pedido_especialidade enable row level security;
create policy pedido_especialidade_ler on public.pedido_especialidade for select to authenticated
  using (privado.e_equipe_liame() or privado.tem_papel(entidade_id, array['admin_entidade']::public.papel[]));
create trigger pedido_especialidade_registra after insert or update on public.pedido_especialidade
  for each row execute function privado.registra_alteracao();

-- ================================================================ 5. organograma

alter table public.area add column ligada_a_id uuid;
alter table public.area add constraint area_ligada_mesma_entidade
  foreign key (ligada_a_id, entidade_id) references public.area (id, entidade_id);
comment on column public.area.ligada_a_id is 'Organograma: área a que esta está ligada diretamente. Nula = topo.';
create index area_ligada_a on public.area (ligada_a_id) where ligada_a_id is not null;

create function privado.valida_organograma() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_sup public.area%rowtype;
begin
  perform privado.trava_estrutura(new.entidade_id);

  -- Especialidade: só do catálogo ativo (desativar depois não mexe nas áreas que já a usam).
  if new.especialidade_id is not null
     and (tg_op = 'INSERT' or new.especialidade_id is distinct from old.especialidade_id)
     and not exists (select 1 from public.especialidade e where e.id = new.especialidade_id and e.ativa) then
    raise exception 'Especialidade inexistente ou desativada' using errcode = 'check_violation', hint = 'especialidade_invalida';
  end if;

  if new.ligada_a_id is not null and new.ativa then
    if new.ligada_a_id = new.id then
      raise exception 'Uma área não pode estar ligada a si mesma' using errcode = 'check_violation', hint = 'organograma_ciclo';
    end if;
    select * into v_sup from public.area where id = new.ligada_a_id;
    if not v_sup.ativa then
      raise exception 'A área superior está desativada' using errcode = 'check_violation', hint = 'organograma_superior_inativa';
    end if;
    if new.unidade_id is null and v_sup.unidade_id is not null then
      raise exception 'Área corporativa só se liga a outra área corporativa' using errcode = 'check_violation', hint = 'organograma_corporativa';
    end if;
    if new.unidade_id is not null and v_sup.unidade_id is not null and v_sup.unidade_id <> new.unidade_id then
      raise exception 'A área só se liga a uma área da própria unidade ou da estrutura corporativa'
        using errcode = 'check_violation', hint = 'organograma_outra_unidade';
    end if;
    -- Sem ciclos: subindo a partir da superior, nunca se chega a esta área.
    if exists (
      with recursive acima(id, nivel) as (
        select v_sup.ligada_a_id, 1
        union all
        select a.ligada_a_id, acima.nivel + 1 from public.area a join acima on a.id = acima.id
        where acima.id is not null and acima.nivel < 200
      )
      select 1 from acima where acima.id = new.id
    ) then
      raise exception 'Essa ligação criaria um ciclo no organograma' using errcode = 'check_violation', hint = 'organograma_ciclo';
    end if;
  end if;

  -- Não desativa área com subordinadas ativas (religue-as antes).
  if tg_op = 'UPDATE' and old.ativa and not new.ativa
     and exists (select 1 from public.area s where s.ligada_a_id = new.id and s.ativa) then
    raise exception 'Há áreas ativas ligadas a esta: religue-as antes de desativá-la'
      using errcode = 'check_violation', hint = 'area_com_subordinadas';
  end if;
  return new;
end $$;
create trigger area_organograma before insert or update of ligada_a_id, especialidade_id, ativa, e_diretoria on public.area
  for each row execute function privado.valida_organograma();

-- ================================================================ 6. último administrador

-- Entidade ativa nunca fica sem administrador, salvo o procedimento emergencial da equipe.
create function privado.protege_ultimo_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.papel = 'admin_entidade' and old.ativo and (not new.ativo or new.papel <> 'admin_entidade') then
    perform privado.trava_estrutura(old.entidade_id);
    if exists (select 1 from public.entidade e where e.id = old.entidade_id and e.situacao = 'ativa')
       and not exists (select 1 from public.perfil p
                       where p.entidade_id = old.entidade_id and p.papel = 'admin_entidade' and p.ativo and p.id <> old.id)
       and coalesce(current_setting('liame.emergencia', true), '') <> old.id::text then
      raise exception 'É o último administrador da entidade: nomeie outro antes de desativar este'
        using errcode = 'check_violation', hint = 'ultimo_administrador';
    end if;
  end if;
  return new;
end $$;
create trigger perfil_protege_ultimo_admin before update of ativo, papel on public.perfil
  for each row execute function privado.protege_ultimo_admin();

-- ================================================================ funções do Ambiente Liame
-- Todas conferem e_equipe_liame() (ativa + segundo fator) a cada chamada. Recusa de permissão
-- é registrada e devolvida como {ok:false, erro}; sucesso devolve {ok:true, ...}.

create function public.criar_entidade(p_sigla text, p_nome text, p_justificativa text) returns jsonb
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
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Itens do painel de implantação (S1), calculados dos dados. Obrigatórios para ativar.
create function public.painel_implantacao(p_entidade uuid)
returns table (etapa text, rotulo text, ok boolean, obrigatoria boolean, detalhe text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (privado.e_equipe_liame() or privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[])) then
    return;
  end if;
  return query
  with
    u as (select count(*) filter (where ativa) as ativas from public.unidade where entidade_id = p_entidade),
    sem_dir as (
      select count(*) as n from public.unidade un
      where un.entidade_id = p_entidade and un.ativa
        and not exists (select 1 from public.area a where a.unidade_id = un.id and a.e_diretoria and a.ativa)
    ),
    ar as (
      select count(*) filter (where ativa) as ativas,
             count(*) filter (where ativa and especialidade_id is null) as sem_esp,
             count(*) filter (where ativa and ligada_a_id is not null) as ligadas
      from public.area where entidade_id = p_entidade
    ),
    adm as (select count(*) as n from public.perfil
            where entidade_id = p_entidade and papel = 'admin_entidade' and ativo),
    mon as (select count(*) as n from public.perfil
            where entidade_id = p_entidade and papel = 'monitor_liame' and ativo)
  select 'entidade', 'Cadastro da entidade', true, true, null::text
  union all select 'unidades', 'Unidades cadastradas', u.ativas > 0, true,
                   u.ativas || case when u.ativas = 1 then ' unidade ativa' else ' unidades ativas' end from u
  union all select 'areas', 'Áreas cadastradas', ar.ativas > 0, true,
                   ar.ativas || case when ar.ativas = 1 then ' área ativa' else ' áreas ativas' end from ar
  union all select 'diretorias', 'Diretoria em cada unidade', u.ativas > 0 and sem_dir.n = 0, true,
                   case when sem_dir.n = 0 then null else sem_dir.n || ' sem diretoria' end from u, sem_dir
  union all select 'especialidades', 'Especialidade em cada área', ar.ativas > 0 and ar.sem_esp = 0, true,
                   case when ar.sem_esp = 0 then null else ar.sem_esp || ' a definir' end from ar
  union all select 'organograma', 'Organograma', ar.ligadas > 0, false,
                   ar.ligadas || ' de ' || ar.ativas || ' áreas ligadas' from ar
  union all select 'administrador', 'Administrador ativado', adm.n > 0, true,
                   case when adm.n = 0 then 'pendente' when adm.n = 1 then 'só 1 (recomendado: 2)' else adm.n || ' ativos' end from adm
  union all select 'monitores', 'Monitores vinculados', mon.n > 0, false, mon.n || ' ativos' from mon;
end $$;

-- Muda o estado (D6). Transições: implantação → ativa (todos os obrigatórios); ativa → suspensa;
-- suspensa → ativa (exige administrador ativo). Com trava da estrutura: ativar e desativar a
-- diretoria ao mesmo tempo nunca deixam a entidade ativa sem os requisitos.
create function public.mudar_situacao_entidade(p_entidade uuid, p_situacao public.situacao_entidade, p_justificativa text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_atual public.situacao_entidade;
  v_falta text;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(p_entidade, 'entidade.situacao', 'sem_permissao');
  end if;
  perform privado.exige_justificativa(p_justificativa);
  perform privado.trava_estrutura(p_entidade);
  select situacao into v_atual from public.entidade where id = p_entidade for update;
  if not found then
    raise exception 'Entidade não encontrada' using errcode = 'no_data_found', hint = 'nao_encontrado';
  end if;
  if not ((v_atual = 'implantacao' and p_situacao = 'ativa')
          or (v_atual = 'ativa' and p_situacao = 'suspensa')
          or (v_atual = 'suspensa' and p_situacao = 'ativa')) then
    raise exception 'Mudança de estado não permitida' using errcode = 'check_violation', hint = 'transicao_invalida';
  end if;
  if p_situacao = 'ativa' then
    if v_atual = 'implantacao' then
      select string_agg(x.rotulo, ', ') into v_falta
      from public.painel_implantacao(p_entidade) x where x.obrigatoria and not x.ok;
    elsif not exists (select 1 from public.perfil p where p.entidade_id = p_entidade and p.papel = 'admin_entidade' and p.ativo) then
      v_falta := 'Administrador ativado';
    end if;
    if v_falta is not null then
      raise exception 'Faltam itens obrigatórios: %', v_falta using errcode = 'check_violation', hint = 'implantacao_incompleta';
    end if;
  end if;
  perform set_config('liame.mudando_situacao', p_entidade::text, true);
  update public.entidade set situacao = p_situacao where id = p_entidade;
  perform set_config('liame.mudando_situacao', '', true);
  return jsonb_build_object('ok', true);
end $$;

create function public.salvar_especialidade(p_id uuid, p_codigo text, p_nome text, p_descricao text, p_ativa boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'especialidade.salvar', 'sem_permissao');
  end if;
  if p_id is null then
    insert into public.especialidade (codigo, nome, descricao)
    values (upper(btrim(p_codigo)), btrim(p_nome), nullif(btrim(coalesce(p_descricao, '')), ''))
    returning id into v_id;
  else
    update public.especialidade
    set nome = btrim(p_nome), descricao = nullif(btrim(coalesce(p_descricao, '')), ''), ativa = coalesce(p_ativa, ativa)
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Especialidade não encontrada' using errcode = 'no_data_found', hint = 'nao_encontrado';
    end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Pedido de especialidade nova: administração da entidade (implantação ou ativa).
create function public.pedir_especialidade(p_entidade uuid, p_nome text, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[]) then
    return privado.recusar(p_entidade, 'especialidade.pedir', 'sem_permissao');
  end if;
  insert into public.pedido_especialidade (entidade_id, nome, motivo, pedido_por)
  values (p_entidade, btrim(p_nome), btrim(p_motivo), (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Resposta da equipe: aprovar cria a especialidade no catálogo; recusar exige motivo.
create function public.responder_pedido_especialidade(p_pedido uuid, p_aprovar boolean, p_codigo text, p_resposta text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pedido public.pedido_especialidade%rowtype;
  v_esp uuid;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'especialidade.responder', 'sem_permissao');
  end if;
  select * into v_pedido from public.pedido_especialidade where id = p_pedido for update;
  if not found then
    raise exception 'Pedido não encontrado' using errcode = 'no_data_found', hint = 'nao_encontrado';
  end if;
  if v_pedido.situacao <> 'pendente' then
    raise exception 'Este pedido já foi respondido' using errcode = 'check_violation', hint = 'pedido_respondido';
  end if;
  if p_aprovar then
    insert into public.especialidade (codigo, nome) values (upper(btrim(p_codigo)), v_pedido.nome) returning id into v_esp;
  elsif char_length(btrim(coalesce(p_resposta, ''))) < 10 then
    raise exception 'Explique a recusa (10 caracteres ou mais)' using errcode = 'check_violation', hint = 'justificativa_invalida';
  end if;
  update public.pedido_especialidade
  set situacao = case when p_aprovar then 'aprovado' else 'recusado' end,
      resposta = nullif(btrim(coalesce(p_resposta, '')), ''), especialidade_id = v_esp,
      respondido_por = (select auth.uid()), respondido_em = now()
  where id = p_pedido;
  return jsonb_build_object('ok', true, 'especialidade_id', v_esp);
end $$;

-- Administradores da entidade (para o painel e o procedimento emergencial).
create function public.administradores_da_entidade(p_entidade uuid)
returns table (perfil_id uuid, nome text, ativo boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nome_exibicao, p.ativo from public.perfil p
  where privado.e_equipe_liame() and p.entidade_id = p_entidade and p.papel = 'admin_entidade'
  order by p.ativo desc, p.nome_exibicao, p.id
$$;

-- Procedimento emergencial (I2): a equipe desativa o último administrador, com justificativa.
create function public.desativar_admin_emergencia(p_perfil uuid, p_justificativa text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.perfil%rowtype;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'perfil.desativar_emergencia', 'sem_permissao');
  end if;
  perform privado.exige_justificativa(p_justificativa);
  select * into v from public.perfil where id = p_perfil and papel = 'admin_entidade' and ativo;
  if not found then
    raise exception 'Administrador ativo não encontrado' using errcode = 'no_data_found', hint = 'nao_encontrado';
  end if;
  perform set_config('liame.emergencia', v.id::text, true);
  update public.perfil set ativo = false where id = v.id;
  perform set_config('liame.emergencia', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- Pessoas por área (organograma), sem nomes: equipe ou administração da entidade.
create function public.pessoas_por_area(p_entidade uuid) returns table (area_id uuid, pessoas integer)
language sql stable security definer set search_path = '' as $$
  select p.area_id, count(distinct p.user_id)::integer from public.perfil p
  where (privado.e_equipe_liame() or privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[]))
    and p.entidade_id = p_entidade and p.ativo and p.area_id is not null
  group by p.area_id
$$;

-- Equipe: leitura e configuração da estrutura de qualquer entidade (nunca processos).
create policy entidade_equipe_ler on public.entidade for select to authenticated using (privado.e_equipe_liame());
create policy unidade_equipe_ler on public.unidade for select to authenticated using (privado.e_equipe_liame());
create policy unidade_equipe_cria on public.unidade for insert to authenticated with check (privado.e_equipe_liame());
create policy unidade_equipe_altera on public.unidade for update to authenticated
  using (privado.e_equipe_liame()) with check (privado.e_equipe_liame());
create policy area_equipe_ler on public.area for select to authenticated using (privado.e_equipe_liame());
create policy area_equipe_cria on public.area for insert to authenticated with check (privado.e_equipe_liame());
create policy area_equipe_altera on public.area for update to authenticated
  using (privado.e_equipe_liame()) with check (privado.e_equipe_liame());
create policy orgao_equipe_ler on public.orgao_externo for select to authenticated using (privado.e_equipe_liame());
create policy orgao_equipe_cria on public.orgao_externo for insert to authenticated with check (privado.e_equipe_liame());
create policy orgao_equipe_altera on public.orgao_externo for update to authenticated
  using (privado.e_equipe_liame()) with check (privado.e_equipe_liame());

-- ---------------------------------------------------------------- acesso às funções

-- Ambiente Liame · lista de entidades paginada e com busca, no banco (S3). Só a equipe.
-- A contagem do painel é calculada só para as linhas da página.
create function public.entidades_liame(
  p_busca text default null, p_situacao public.situacao_entidade default null,
  p_limite integer default 25, p_deslocamento integer default 0
) returns table (
  id uuid, sigla text, nome text, situacao public.situacao_entidade, criado_em timestamptz,
  unidades integer, areas integer, administradores integer, pendentes integer, total bigint
)
language sql stable security definer set search_path = '' as $$
  with base as (
    select e.id, e.sigla, e.nome, e.situacao, e.criado_em, count(*) over () as total
    from public.entidade e
    where privado.e_equipe_liame()
      and (p_situacao is null or e.situacao = p_situacao)
      and (coalesce(btrim(p_busca), '') = ''
           or e.sigla ilike '%' || btrim(p_busca) || '%' or e.nome ilike '%' || btrim(p_busca) || '%')
    order by (e.situacao = 'implantacao') desc, e.sigla
    limit least(greatest(coalesce(p_limite, 25), 1), 100) offset greatest(coalesce(p_deslocamento, 0), 0)
  )
  select b.id, b.sigla, b.nome, b.situacao, b.criado_em,
    (select count(*)::integer from public.unidade u where u.entidade_id = b.id and u.ativa),
    (select count(*)::integer from public.area a where a.entidade_id = b.id and a.ativa),
    (select count(*)::integer from public.perfil p where p.entidade_id = b.id and p.papel = 'admin_entidade' and p.ativo),
    (select count(*)::integer from public.painel_implantacao(b.id) x where x.obrigatoria and not x.ok),
    b.total
  from base b
  order by (b.situacao = 'implantacao') desc, b.sigla
$$;

-- Indicadores do Ambiente Liame (visão gerencial). Só a equipe; para os demais, tudo zero.
create function public.indicadores_liame()
returns table (total integer, implantacao integer, ativas integer, suspensas integer, pedidos_pendentes integer)
language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (where privado.e_equipe_liame())::integer,
    count(*) filter (where privado.e_equipe_liame() and e.situacao = 'implantacao')::integer,
    count(*) filter (where privado.e_equipe_liame() and e.situacao = 'ativa')::integer,
    count(*) filter (where privado.e_equipe_liame() and e.situacao = 'suspensa')::integer,
    case when privado.e_equipe_liame()
      then (select count(*)::integer from public.pedido_especialidade pe where pe.situacao = 'pendente') else 0 end
  from public.entidade e
$$;

-- Troca de fator do segundo fator (D5): conferência pelo estado atual do Auth. A fonte principal
-- é o gatilho logo abaixo (transacional); esta função só cobre o que ficou de fora dele (ex.: fator
-- cadastrado antes de a pessoa entrar na equipe). Compara os fatores verificados da conta com o que
-- já foi registrado e grava só a diferença (alvo_id = id do fator), sem duplicar. Quem chama é o
-- titular, mas a conferência não sabe quem fez a troca: autor nulo, origem "conferencia", autoria
-- "nao_comprovada". Nunca lê nem grava o segredo. Só integrantes ativos da equipe (aal1 ou aal2).
create function public.sincronizar_fatores_mfa() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_cadastrados integer := 0;
  v_removidos integer := 0;
  f record;
begin
  if v_uid is null or not exists (select 1 from public.equipe_liame e where e.user_id = v_uid and e.ativo) then
    return privado.recusar(null, 'mfa.sincronizar', 'sem_permissao');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('liame.mfa:' || v_uid::text, 0));
  for f in
    select m.id, m.friendly_name from auth.mfa_factors m
    where m.user_id = v_uid and m.factor_type::text = 'totp' and m.status::text = 'verified'
      and not exists (select 1 from public.registro_administrativo r
                      where r.operacao = 'mfa.fator_cadastrado' and r.alvo_id = m.id)
    order by m.created_at, m.id
  loop
    insert into public.registro_administrativo
      (autor, autor_tipo, operacao, alvo_tabela, alvo_id, depois, afetado, origem, autoria)
    values (null, 'sistema', 'mfa.fator_cadastrado', 'auth.mfa_factors', f.id,
            jsonb_build_object('fator', left(btrim(coalesce(f.friendly_name, '')), 60)), v_uid, 'conferencia', 'nao_comprovada');
    v_cadastrados := v_cadastrados + 1;
  end loop;
  for f in
    select r.alvo_id as id, r.depois ->> 'fator' as nome from public.registro_administrativo r
    where r.afetado = v_uid and r.operacao = 'mfa.fator_cadastrado' and r.alvo_id is not null
      and not exists (select 1 from auth.mfa_factors m
                      where m.id = r.alvo_id and m.user_id = v_uid and m.status::text = 'verified')
      and not exists (select 1 from public.registro_administrativo x
                      where x.operacao = 'mfa.fator_removido' and x.alvo_id = r.alvo_id)
    order by r.id
  loop
    insert into public.registro_administrativo
      (autor, autor_tipo, operacao, alvo_tabela, alvo_id, antes, afetado, origem, autoria)
    values (null, 'sistema', 'mfa.fator_removido', 'auth.mfa_factors', f.id,
            jsonb_build_object('fator', f.nome), v_uid, 'conferencia', 'nao_comprovada');
    v_removidos := v_removidos + 1;
  end loop;
  return jsonb_build_object('ok', true, 'cadastrados', v_cadastrados, 'removidos', v_removidos);
end $$;

-- Fonte persistente dos eventos (2ª auditoria do PR #9): gatilho no próprio Auth. Cadastro
-- (fator passa a verificado) e remoção (fator verificado apagado) de integrantes da equipe vão para
-- o registro na MESMA transação da mudança no Auth: se a gravação falhar, a troca de fator também
-- falha; nenhum evento intermediário (cadastrar e remover antes de uma sincronização) se perde.
-- Só id e nome do fator: nunca o segredo.
--
-- Autoria (3ª auditoria do PR #9): a conta afetada (titular do fator) vai em "afetado", nunca
-- presumida como autora. O serviço de autenticação do Supabase grava sem dizer quem pediu: tanto o
-- titular pela aplicação quanto alguém pelo painel do Supabase (recuperação) chegam iguais aqui.
--   * auth.uid() presente (chamada com a sessão de alguém): autor comprovado.
--   * Recuperação por SQL guiado (README): a transação declara "liame.autor_recuperacao" (conta
--     ativa da equipe, diferente do titular) e "liame.justificativa_recuperacao" (10 a 500
--     caracteres); sem os dois válidos, a operação é recusada. Autoria "declarada".
--   * Senão: autor nulo, tipo "sistema", autoria "nao_comprovada", com a origem que der para saber
--     (serviço de autenticação ou banco direto). A aplicação confirma depois, com a sessão do
--     titular, a operação que ele mesmo fez (public.confirmar_autoria_mfa): um registro a mais, nunca uma
--     alteração do anterior.
create function privado.registra_fator_mfa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := coalesce(new.user_id, old.user_id);
  v_ator uuid := (select auth.uid());
  v_autor_decl text := nullif(btrim(coalesce(current_setting('liame.autor_recuperacao', true), '')), '');
  v_just text := nullif(btrim(coalesce(current_setting('liame.justificativa_recuperacao', true), '')), '');
  v_operacao text;
  v_fator uuid;
  v_nome text;
  v_autor uuid;
  v_origem text;
  v_autoria text;
begin
  if not exists (select 1 from public.equipe_liame e where e.user_id = v_user) then
    return coalesce(new, old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.factor_type::text = 'totp' and new.status::text = 'verified'
     and (tg_op = 'INSERT' or old.status::text is distinct from 'verified') then
    v_operacao := 'mfa.fator_cadastrado'; v_fator := new.id; v_nome := new.friendly_name;
  elsif tg_op = 'DELETE' and old.factor_type::text = 'totp' and old.status::text = 'verified' then
    v_operacao := 'mfa.fator_removido'; v_fator := old.id; v_nome := old.friendly_name;
  else
    return coalesce(new, old);
  end if;

  if v_autor_decl is not null or v_just is not null then
    -- Recuperação administrativa declarada: tudo ou nada.
    if v_autor_decl is null or v_autor_decl !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.equipe_liame e where e.user_id = v_autor_decl::uuid and e.ativo)
       or v_autor_decl::uuid = v_user
       or char_length(coalesce(v_just, '')) not between 10 and 500 then
      raise exception 'Recuperação do segundo fator sem autor da equipe (outra pessoa, ativa) ou sem justificativa de 10 a 500 caracteres'
        using errcode = 'check_violation', hint = 'recuperacao_mfa_invalida';
    end if;
    v_autor := v_autor_decl::uuid; v_origem := 'recuperacao_administrativa'; v_autoria := 'declarada';
  elsif v_ator is not null then
    v_autor := v_ator; v_origem := 'aplicacao'; v_autoria := 'comprovada';
  else
    v_autor := null; v_autoria := 'nao_comprovada';
    -- session_user: quem abriu a conexão (o serviço de autenticação conecta com o próprio papel);
    -- dentro desta função current_user seria o dono dela.
    v_origem := case when session_user = 'supabase_auth_admin' then 'servico_autenticacao' else 'banco_direto' end;
    v_just := null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('liame.mfa:' || v_user::text, 0));
  if not exists (select 1 from public.registro_administrativo r
                 where r.operacao = v_operacao and r.alvo_id = v_fator) then
    insert into public.registro_administrativo
      (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, antes, depois, justificativa, resultado, afetado, origem, autoria)
    values (v_autor,
            case when v_autor is null then 'sistema'
                 when exists (select 1 from public.equipe_liame e where e.user_id = v_autor) then 'equipe'
                 else 'administracao' end,
            null, v_operacao, 'auth.mfa_factors', v_fator,
            case when v_operacao = 'mfa.fator_removido' then jsonb_build_object('fator', left(btrim(coalesce(v_nome, '')), 60)) end,
            case when v_operacao = 'mfa.fator_cadastrado' then jsonb_build_object('fator', left(btrim(coalesce(v_nome, '')), 60)) end,
            v_just, 'sucesso', v_user, v_origem, v_autoria);
  end if;
  return coalesce(new, old);
end $$;
revoke all on function privado.registra_fator_mfa() from public;
create trigger liame_registra_fator after insert or update of status or delete on auth.mfa_factors
  for each row execute function privado.registra_fator_mfa();

-- Confirmação de autoria pela aplicação (3ª auditoria do PR #9). Logo depois de o titular cadastrar
-- ou remover o próprio fator na tela, o app chama esta função com a sessão dele já no segundo fator
-- (aal2), dizendo QUAL operação acabou de fazer. Ela acrescenta "mfa.autoria_confirmada" (autor =
-- titular, autoria comprovada) para UM único evento: o daquela operação, daquele fator, gravado
-- pelo serviço de autenticação como "nao_comprovada" (4ª auditoria: confirmar o cadastro nunca
-- confirma a remoção do mesmo fator, e vice-versa). O estado do Auth precisa bater com a operação
-- (cadastro: fator verificado do titular; remoção: fator inexistente). Não vale para recuperação
-- administrativa nem para eventos antigos (janela de 10 minutos), e não confirma duas vezes.
create function public.confirmar_autoria_mfa(p_fator uuid, p_operacao text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_evento bigint;
begin
  if v_uid is null or not exists (select 1 from public.equipe_liame e where e.user_id = v_uid and e.ativo)
     or coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
    return privado.recusar(null, 'mfa.confirmar_autoria', 'sem_permissao');
  end if;
  if p_fator is null or p_operacao is null or p_operacao not in ('mfa.fator_cadastrado', 'mfa.fator_removido') then
    return privado.recusar(null, 'mfa.confirmar_autoria', 'pedido_invalido');
  end if;
  if p_operacao = 'mfa.fator_cadastrado' and not exists (
       select 1 from auth.mfa_factors m where m.id = p_fator and m.user_id = v_uid and m.status::text = 'verified') then
    return jsonb_build_object('ok', true, 'confirmados', 0);
  end if;
  if p_operacao = 'mfa.fator_removido' and exists (select 1 from auth.mfa_factors m where m.id = p_fator) then
    return jsonb_build_object('ok', true, 'confirmados', 0);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('liame.mfa:' || v_uid::text, 0));
  select x.id into v_evento from public.registro_administrativo x
  where x.alvo_id = p_fator and x.afetado = v_uid and x.operacao = p_operacao
    and x.origem = 'servico_autenticacao' and x.autoria = 'nao_comprovada' and x.em > now() - interval '10 minutes'
    and not exists (select 1 from public.registro_administrativo c
                    where c.operacao = 'mfa.autoria_confirmada' and c.alvo_id = p_fator and c.depois ->> 'registro' = x.id::text)
  order by x.id desc
  limit 1;
  if v_evento is null then
    return jsonb_build_object('ok', true, 'confirmados', 0);
  end if;
  insert into public.registro_administrativo
    (autor, autor_tipo, operacao, alvo_tabela, alvo_id, depois, afetado, origem, autoria)
  values (v_uid, 'equipe', 'mfa.autoria_confirmada', 'auth.mfa_factors', p_fator,
          jsonb_build_object('registro', v_evento::text, 'operacao', p_operacao), v_uid, 'aplicacao', 'comprovada');
  return jsonb_build_object('ok', true, 'confirmados', 1);
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.criar_entidade(text, text, text)',
    'public.painel_implantacao(uuid)',
    'public.mudar_situacao_entidade(uuid, public.situacao_entidade, text)',
    'public.salvar_especialidade(uuid, text, text, text, boolean)',
    'public.pedir_especialidade(uuid, text, text)',
    'public.responder_pedido_especialidade(uuid, boolean, text, text)',
    'public.administradores_da_entidade(uuid)',
    'public.desativar_admin_emergencia(uuid, text)',
    'public.pessoas_por_area(uuid)',
    'public.entidades_liame(text, public.situacao_entidade, integer, integer)',
    'public.indicadores_liame()',
    'public.sincronizar_fatores_mfa()',
    'public.confirmar_autoria_mfa(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Permissões explícitas: no Supabase, tabelas novas em public nascem com todas as permissões para
-- anon e authenticated (inclusive TRUNCATE, que ignora o RLS). Revoga tudo e concede só a leitura;
-- o RLS decide quem vê cada linha. Gravação só pelas funções acima (security definer).
-- equipe_liame não é exposta: o app consulta public.minha_equipe_liame().
revoke all on table public.equipe_liame, public.registro_administrativo, public.especialidade,
  public.pedido_especialidade from public, anon, authenticated;
revoke all on sequence public.registro_administrativo_id_seq from public, anon, authenticated;
grant select on table public.registro_administrativo, public.especialidade, public.pedido_especialidade to authenticated;
