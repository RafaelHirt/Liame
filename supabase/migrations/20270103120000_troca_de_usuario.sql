-- Troca de usuário na homologação (plano v4 aprovado: docs/PLANO-troca-de-usuario.md).
--
-- A equipe Liame (com segundo fator) entra como uma conta FICTÍCIA de uma entidade para testar os
-- fluxos, sem senha da pessoa. Cada troca cria uma sessão do Supabase registrada numa "sessão de
-- teste" (8 horas, sem renovação). O banco decide pela ORIGEM da sessão do token:
--   (a) sessão da equipe guardada ao começar (sessao_equipe): recusada para sempre;
--   (b) sessão registrada em sessao_teste_conta: só passa se for a sessao_atual de uma sessão de
--       teste vigente, ainda existir no Auth (sair desta sessão revoga na hora, mesmo que o
--       encerramento da sessão de teste falhe) e a conta ainda for destino válido daquela entidade
--       (privado.destino_de_teste, inteira: perfis alterados no meio do teste também valem);
--   (c) conta fictícia com sessão não registrada: recusada;
--   (d) qualquer outra sessão: segue como antes, desde que ainda exista no Auth (B1 da reauditoria
--       do PR #21: sessão apagada — saída local, conta marcada e depois desmarcada — não volta a
--       valer só porque o token ainda não expirou). Token sem session_id (só os testes de banco)
--       segue como antes.
-- A checagem roda antes de toda requisição da API (pgrst.db_pre_request), numa política restritiva
-- do Storage e, como segunda barreira, nas funções de acesso. Chave `troca_de_usuario` ausente =
-- desligada. Nunca em produção (a Edge Function confere o projeto e não é publicada lá).

-- 1. Tabelas ----------------------------------------------------------------------------------

create table privado.conta_ficticia (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  entidade_id uuid not null references public.entidade (id),
  marcada_por uuid not null,
  marcada_em  timestamptz not null default now()
);
comment on table privado.conta_ficticia is
  'Contas de teste (e-mail .liame.test) que a equipe pode assumir. Exclusivas de uma entidade.';

create table privado.sessao_teste (
  id                  uuid primary key default gen_random_uuid(),
  equipe_user_id      uuid not null,
  entidade_id         uuid not null references public.entidade (id),
  iniciada_em         timestamptz not null,
  vence_em            timestamptz not null,
  sessao_equipe       uuid not null unique,
  sessao_atual        uuid not null,
  encerrada_em        timestamptz,
  motivo_encerramento text check (motivo_encerramento in
    ('voltou', 'saiu', 'venceu', 'equipe_desativada', 'entidade_suspensa', 'conta_desmarcada', 'recurso_desligado',
     'sessao_revogada')),
  check (vence_em = iniciada_em + interval '8 hours'),
  check ((encerrada_em is null) = (motivo_encerramento is null))
);
create index on privado.sessao_teste (sessao_atual);
create index on privado.sessao_teste (equipe_user_id);
comment on table privado.sessao_teste is
  'Teste de uma pessoa da equipe numa entidade: 8 horas absolutas. Nunca apagada.';

create table privado.sessao_teste_conta (
  sessao_teste_id uuid not null references privado.sessao_teste (id),
  user_id         uuid not null,
  auth_session_id uuid not null unique,
  em              timestamptz not null default now()
);
create index on privado.sessao_teste_conta (sessao_teste_id);
comment on table privado.sessao_teste_conta is
  'Cada sessão do Supabase criada por troca. Imutável e nunca apagada: é a origem da sessão.';

create table privado.acao_teste (
  id              bigint generated always as identity primary key,
  sessao_teste_id uuid not null references privado.sessao_teste (id),
  tabela          text not null,
  operacao        text not null check (operacao in ('insert', 'update', 'delete')),
  linha_id        text,
  em              timestamptz not null default now()
);
create index on privado.acao_teste (sessao_teste_id);
comment on table privado.acao_teste is
  'Cada escrita feita numa sessão de teste, com a sessão (e por ela a pessoa real da equipe).';

revoke all on privado.conta_ficticia, privado.sessao_teste, privado.sessao_teste_conta, privado.acao_teste
  from public, anon, authenticated;

-- Imutáveis: o registro da origem da sessão e as ações.
create function privado.protege_registro_teste() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Registro de teste não pode ser alterado nem apagado'
    using errcode = 'insufficient_privilege', hint = 'imutavel';
end $$;
create trigger imutavel before update or delete on privado.sessao_teste_conta
  for each row execute function privado.protege_registro_teste();
create trigger imutavel before update or delete on privado.acao_teste
  for each row execute function privado.protege_registro_teste();

-- Na sessão de teste só mudam a conta atual (enquanto aberta) e o encerramento (uma vez).
create function privado.protege_sessao_teste() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Sessão de teste não pode ser apagada' using errcode = 'insufficient_privilege', hint = 'imutavel';
  end if;
  if (new.id, new.equipe_user_id, new.entidade_id, new.iniciada_em, new.vence_em, new.sessao_equipe)
     is distinct from (old.id, old.equipe_user_id, old.entidade_id, old.iniciada_em, old.vence_em, old.sessao_equipe)
     or (old.encerrada_em is not null
         and (new.encerrada_em, new.motivo_encerramento, new.sessao_atual)
             is distinct from (old.encerrada_em, old.motivo_encerramento, old.sessao_atual)) then
    raise exception 'Sessão de teste não pode ser alterada' using errcode = 'insufficient_privilege', hint = 'imutavel';
  end if;
  return new;
end $$;
create trigger protege before update or delete on privado.sessao_teste
  for each row execute function privado.protege_sessao_teste();

-- 2. Regra central ------------------------------------------------------------------------------

create function privado.sessao_token() returns uuid
language sql stable set search_path = '' as $$
  select nullif((select auth.jwt()) ->> 'session_id', '')::uuid
$$;

create function privado.sessao_teste_vigente(st privado.sessao_teste) returns boolean
language sql stable security definer set search_path = '' as $$
  select st.encerrada_em is null
     and now() < st.vence_em
     and privado.recurso_ligado('troca_de_usuario')
     and exists (select 1 from public.equipe_liame e where e.user_id = st.equipe_user_id and e.ativo)
     and exists (select 1 from public.entidade en where en.id = st.entidade_id and en.situacao <> 'suspensa')
$$;

-- Decide pela origem da sessão (regras a–d do cabeçalho). Devolve a sessão de teste, se houver.
-- `motivo` (quando recusada): 'teste' = ligada à troca; 'sessao' = sessão comum que saiu do Auth.
create function privado.avaliar_sessao(p_uid uuid, p_sessao uuid, out permitida boolean, out sessao_teste_id uuid,
                                       out motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_conta privado.sessao_teste_conta;
  v_st    privado.sessao_teste;
begin
  permitida := true;
  sessao_teste_id := null;
  motivo := 'teste';
  if p_uid is null then return; end if;
  if p_sessao is not null and exists (select 1 from privado.sessao_teste s where s.sessao_equipe = p_sessao) then
    permitida := false; return;                                                         -- (a)
  end if;
  if p_sessao is not null then
    select * into v_conta from privado.sessao_teste_conta c where c.auth_session_id = p_sessao;
  end if;
  if v_conta.auth_session_id is not null then                                           -- (b)
    select * into v_st from privado.sessao_teste s where s.id = v_conta.sessao_teste_id;
    permitida := v_conta.user_id = p_uid
      and v_st.sessao_atual = p_sessao
      and privado.sessao_teste_vigente(v_st)
      and exists (select 1 from auth.sessions a where a.id = p_sessao)
      and privado.destino_de_teste(p_uid, v_st.entidade_id);
    if permitida then sessao_teste_id := v_st.id; end if;
    return;
  end if;
  if exists (select 1 from privado.conta_ficticia f where f.user_id = p_uid) then
    permitida := false; return;                                                         -- (c)
  end if;
  if p_sessao is not null and not exists (select 1 from auth.sessions a where a.id = p_sessao) then
    permitida := false; motivo := 'sessao';                                             -- (d)
  end if;
end $$;

-- Atalho barato para as contas comuns (nem fictícias nem sessão de equipe guardada).
-- S1 da 3ª auditoria (custo): a regra não muda dentro de uma mesma consulta, mas as funções de
-- acesso a chamam linha a linha (perfil_vigente em cada processo de uma lista). O resultado fica
-- guardado na transação com a chave "instante da consulta + token": a próxima consulta recalcula.
-- Só esta função grava liame.sessao_ok_*; a API não expõe set_config, e a chave muda a cada consulta.
-- Limite conhecido (S1 da 5ª auditoria): instruções enviadas juntas numa única mensagem do cliente
-- compartilham statement_timestamp(). Uma função que mude a própria autorização e volte a checá-la
-- no mesmo comando deve consultar privado.avaliar_sessao() direto (como o gancho faz), não esta.
create function privado.sessao_permitida() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  -- Microssegundos do início da consulta (texto de timestamptz custa caro, chamado linha a linha).
  v_chave text := (extract(epoch from statement_timestamp()) * 1e6)::bigint::text || '|'
                  || coalesce(current_setting('request.jwt.claims', true), '');
  v boolean;
begin
  if current_setting('liame.sessao_ok_chave', true) = v_chave then
    return current_setting('liame.sessao_ok_valor', true) = 't';
  end if;
  v := case
    when (select auth.uid()) is null then true
    when not exists (select 1 from privado.conta_ficticia f where f.user_id = (select auth.uid()))
     and not exists (select 1 from privado.sessao_teste_conta c where c.auth_session_id = privado.sessao_token())
     and not exists (select 1 from privado.sessao_teste s where s.sessao_equipe = privado.sessao_token())
      then privado.sessao_token() is null or exists (select 1 from auth.sessions a where a.id = privado.sessao_token())
    else (select a.permitida from privado.avaliar_sessao((select auth.uid()), privado.sessao_token()) a)
  end;
  perform set_config('liame.sessao_ok_chave', v_chave, true);
  perform set_config('liame.sessao_ok_valor', case when v then 't' else 'f' end, true);
  return v;
end $$;
revoke all on function privado.sessao_token(), privado.sessao_teste_vigente(privado.sessao_teste),
  privado.avaliar_sessao(uuid, uuid), privado.sessao_permitida() from public;
grant execute on function privado.sessao_token(), privado.sessao_permitida() to authenticated;

-- Checagem antes de toda requisição da API. Esquema próprio, só com esta função: o visitante
-- anônimo também passa por ela e não deve ter acesso ao esquema privado.
create schema gancho;
revoke all on schema gancho from public;
grant usage on schema gancho to anon, authenticated, service_role;

create function gancho.antes_da_requisicao() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  select * into v from privado.avaliar_sessao((select auth.uid()), privado.sessao_token());
  if not v.permitida and v.motivo = 'sessao' then
    raise exception 'A sessão terminou' using errcode = 'insufficient_privilege', hint = 'sessao_encerrada';
  elsif not v.permitida then
    raise exception 'A sessão de teste terminou' using errcode = 'insufficient_privilege', hint = 'sessao_teste_encerrada';
  end if;
  -- Lido pelo gatilho de auditoria (privado.registra_acao_teste). Vazio fora de sessão de teste.
  perform set_config('liame.sessao_teste', coalesce(v.sessao_teste_id::text, ''), true);
end $$;
revoke all on function gancho.antes_da_requisicao() from public;
grant execute on function gancho.antes_da_requisicao() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'gancho.antes_da_requisicao';
notify pgrst, 'reload config';

-- O Storage não passa pela API de dados: política restritiva com a mesma regra.
create policy sessao_de_teste on storage.objects as restrictive for all to authenticated
  using (privado.sessao_permitida()) with check (privado.sessao_permitida());

-- Segunda barreira nas funções de acesso (mesmo corpo, mais a regra da sessão).
create or replace function privado.e_equipe_liame() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.equipe_liame e where e.user_id = (select auth.uid()) and e.ativo)
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
     and privado.sessao_permitida()
$$;

create or replace function privado.perfil_vigente(p public.perfil, p_operacao text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p.ativo, false) and privado.sessao_permitida() and exists (
    select 1 from public.entidade e
    where e.id = p.entidade_id
      and (
        (p_operacao in ('operacao', 'estrutura') and e.situacao = 'ativa')
        or (p_operacao = 'estrutura' and e.situacao = 'implantacao' and p.papel = 'admin_entidade')
      )
  )
$$;

create or replace function privado.entidades_acesso_pleno() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.entidade_id from public.perfil p
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'estrutura') and p.papel <> 'monitor_liame'
    and privado.sessao_permitida()
$$;

create or replace function privado.unidades_monitoradas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select mu.unidade_id from public.monitor_unidade mu
  join public.perfil p on p.id = mu.perfil_id
  where p.user_id = (select auth.uid()) and privado.perfil_vigente(p, 'operacao') and p.papel = 'monitor_liame'
    and privado.sessao_permitida()
$$;

-- 3. Auditoria das ações (gatilho genérico) -----------------------------------------------------

-- Argumentos: as colunas da chave primária (chave composta vira "a/b"); sem chave, linha_id nulo.
create function privado.registra_acao_teste() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_sessao text := nullif(current_setting('liame.sessao_teste', true), '');
  v_linha  jsonb;
  v_chave  text;
begin
  if v_sessao is null then return null; end if;
  v_linha := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if tg_nargs > 0 then
    select string_agg(v_linha ->> a, '/' order by o) into v_chave from unnest(tg_argv) with ordinality as t(a, o);
  end if;
  insert into privado.acao_teste (sessao_teste_id, tabela, operacao, linha_id)
  values (v_sessao::uuid, tg_table_name, lower(tg_op), v_chave);
  return null;
end $$;
revoke all on function privado.registra_acao_teste() from public;

-- Instala o gatilho numa tabela de public (migrações futuras chamam para cada tabela nova; o
-- teste de inventário falha se faltar).
create function privado.auditar_em_teste(p_tabela regclass) returns void
language plpgsql set search_path = '' as $$
declare
  v_chave text;
begin
  select string_agg(quote_literal(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum))
    into v_chave
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
   where i.indrelid = p_tabela and i.indisprimary;
  execute format('create trigger acao_teste after insert or update or delete on %s for each row '
                 'execute function privado.registra_acao_teste(%s)', p_tabela, coalesce(v_chave, ''));
end $$;
revoke all on function privado.auditar_em_teste(regclass) from public;

do $$
declare
  t regclass;
begin
  for t in
    select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' order by c.relname
  loop
    perform privado.auditar_em_teste(t);
  end loop;
end $$;

-- 4. Encerramento automático (desativar equipe, suspender entidade, desligar recurso, desmarcar) --

-- I1 da 4ª auditoria: ordem única das travas. Toda operação da troca que grava em sessao_teste ou
-- apaga em auth.sessions toma ESTA trava antes de qualquer outra (linhas de auth.sessions,
-- sessao_teste, identidade da conta). Com isso, trocar e voltar ao mesmo tempo (duas abas) se
-- enfileiram em vez de travar uma à outra (40P01). É reentrante na mesma transação. O logout direto
-- do Auth só trava a própria linha de auth.sessions, depois desta, então não forma ciclo. Volume
-- pequeno (só homologação), então uma trava única não pesa.
create function privado.trava_troca() returns void
language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('liame:troca', 0))
$$;
revoke all on function privado.trava_troca() from public;

-- Apaga no Auth as sessões das sessões de teste já encerradas (as que nasceram de troca e a sessão
-- da equipe guardada). O banco já as recusa; apagar impede renovar o token e libera o Auth.
create function privado.revogar_sessoes_encerradas(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v integer;
begin
  perform privado.trava_troca();
  delete from auth.sessions a
   where exists (select 1 from privado.sessao_teste s
                  where s.encerrada_em is not null
                    and (p_ids is null or s.id = any (p_ids))
                    and (s.sessao_equipe = a.id
                         or exists (select 1 from privado.sessao_teste_conta c
                                     where c.sessao_teste_id = s.id and c.auth_session_id = a.id)));
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function privado.revogar_sessoes_encerradas(uuid[]) from public;

create function privado.encerrar_sessoes_teste(p_onde text, p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  perform privado.trava_troca();
  with fechadas as (
    update privado.sessao_teste s set encerrada_em = now(), motivo_encerramento = p_motivo
     where s.encerrada_em is null
       and case p_onde
             when 'equipe' then s.equipe_user_id = p_id
             when 'entidade' then s.entidade_id = p_id
             when 'conta' then exists (select 1 from privado.sessao_teste_conta c
                                        where c.auth_session_id = s.sessao_atual and c.user_id = p_id)
             else true
           end
    returning s.id)
  select array_agg(id) into v_ids from fechadas;
  if v_ids is not null then perform privado.revogar_sessoes_encerradas(v_ids); end if;
end $$;
revoke all on function privado.encerrar_sessoes_teste(text, uuid, text) from public;

-- Recuperação (B1/I1 da auditoria do PR #21): fecha as sessões de teste abertas que já não valem
-- (venceram, ou a sessão atual saiu do Auth porque a pessoa saiu e o encerramento falhou) e apaga
-- no Auth as sessões das encerradas. Roda a cada troca, encerramento e marcação.
create function privado.limpar_sessoes_teste() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.trava_troca();
  update privado.sessao_teste s
     set encerrada_em = now(),
         motivo_encerramento = case
           when now() >= s.vence_em then 'venceu'
           when not privado.recurso_ligado('troca_de_usuario') then 'recurso_desligado'
           when not exists (select 1 from public.equipe_liame e where e.user_id = s.equipe_user_id and e.ativo) then 'equipe_desativada'
           when exists (select 1 from public.entidade en where en.id = s.entidade_id and en.situacao = 'suspensa') then 'entidade_suspensa'
           else 'sessao_revogada'
         end
   where s.encerrada_em is null
     and (not privado.sessao_teste_vigente(s) or not exists (select 1 from auth.sessions a where a.id = s.sessao_atual));
  perform privado.revogar_sessoes_encerradas();
end $$;
revoke all on function privado.limpar_sessoes_teste() from public;

create function privado.encerra_teste_equipe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativo and not new.ativo then perform privado.encerrar_sessoes_teste('equipe', new.user_id, 'equipe_desativada'); end if;
  return null;
end $$;
create trigger encerra_teste after update of ativo on public.equipe_liame
  for each row execute function privado.encerra_teste_equipe();

-- Mesmo corpo da 20261227120000_implantacao.sql, mais a trava da troca no início (ordem única).
create or replace function public.mudar_situacao_entidade(p_entidade uuid, p_situacao public.situacao_entidade, p_justificativa text)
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
  -- I1 da 5ª auditoria do PR #21: a trava da troca vem antes da linha da entidade (o gatilho
  -- encerra_teste_entidade a pede ao suspender; a troca a toma antes de gravar a sessão de teste,
  -- que referencia a entidade). Mesma ordem nas duas: sem 40P01.
  perform privado.trava_troca();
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

create function privado.encerra_teste_entidade() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao = 'suspensa' and old.situacao <> 'suspensa' then
    perform privado.encerrar_sessoes_teste('entidade', new.id, 'entidade_suspensa');
  end if;
  return null;
end $$;
create trigger encerra_teste after update of situacao on public.entidade
  for each row execute function privado.encerra_teste_entidade();

create function privado.encerra_teste_recurso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.chave = 'troca_de_usuario' and not privado.recurso_ligado('troca_de_usuario') then
    perform privado.encerrar_sessoes_teste('todas', null, 'recurso_desligado');
  end if;
  return null;
end $$;
create trigger encerra_teste after update or delete on privado.configuracao
  for each row execute function privado.encerra_teste_recurso();

-- Conta fictícia é exclusiva de uma entidade: não ganha perfil em outra.
-- B3 da auditoria: a mesma trava de identidade de marcar_conta_de_teste serializa as duas operações;
-- a consulta depois da trava vê o que a outra já gravou.
create function privado.conta_ficticia_exclusiva() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.trava_identidade(new.user_id);
  if exists (select 1 from privado.conta_ficticia f where f.user_id = new.user_id and f.entidade_id <> new.entidade_id) then
    raise exception 'Conta de teste é exclusiva de uma entidade' using errcode = 'check_violation', hint = 'conta_ficticia_exclusiva';
  end if;
  return new;
end $$;
create trigger conta_ficticia_exclusiva before insert or update of user_id, entidade_id on public.perfil
  for each row execute function privado.conta_ficticia_exclusiva();

-- 5. Destino permitido ----------------------------------------------------------------------------

create function privado.destino_de_teste(p_conta uuid, p_entidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select lower(u.email) like '%.liame.test' from auth.users u where u.id = p_conta), false)
     and exists (select 1 from privado.conta_ficticia f where f.user_id = p_conta and f.entidade_id = p_entidade)
     and not exists (select 1 from public.equipe_liame e where e.user_id = p_conta)
     and not exists (select 1 from public.perfil p where p.user_id = p_conta and p.entidade_id <> p_entidade)
     and exists (select 1 from public.perfil p where p.user_id = p_conta and p.entidade_id = p_entidade and p.ativo)
     and exists (select 1 from public.entidade e where e.id = p_entidade and e.situacao <> 'suspensa')
$$;
revoke all on function privado.destino_de_teste(uuid, uuid) from public;

create function privado.exige_troca() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.recurso_ligado('troca_de_usuario') then
    raise exception 'A troca de usuário não está ligada neste ambiente' using errcode = 'insufficient_privilege', hint = 'troca_desligada';
  end if;
end $$;
revoke all on function privado.exige_troca() from public;

-- 6. Operações da Edge Function (só service_role) ---------------------------------------------------

-- Quem pede a troca, lido do token já validado pela API (e já aprovado pela checagem central).
create function public.troca_quem_pede() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('user_id', (select auth.uid()), 'sessao', privado.sessao_token(),
                            'aal', coalesce((select auth.jwt()) ->> 'aal', ''))
$$;
revoke all on function public.troca_quem_pede() from public, anon;
grant execute on function public.troca_quem_pede() to authenticated;

-- Confere antes de criar a sessão nova (evita sessão órfã quando a troca seria recusada).
create function public.troca_conferir(p_solicitante uuid, p_sessao uuid, p_aal text, p_conta uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_st privado.sessao_teste;
  v_conta privado.sessao_teste_conta;
  v_entidade uuid;
begin
  perform privado.exige_troca();
  if p_solicitante is null or p_sessao is null or p_conta is null then
    raise exception 'Pedido inválido' using errcode = 'invalid_parameter_value', hint = 'pedido_invalido';
  end if;
  -- B1 da 3ª auditoria: a sessão de origem ainda existe no Auth e é de quem pede (quem saiu em
  -- outra aba no meio da troca não conclui a troca).
  if not exists (select 1 from auth.sessions a where a.id = p_sessao and a.user_id = p_solicitante) then
    raise exception 'A sessão de origem terminou' using errcode = 'insufficient_privilege', hint = 'sem_sessao';
  end if;
  select * into v_conta from privado.sessao_teste_conta c where c.auth_session_id = p_sessao;
  if v_conta.auth_session_id is not null then
    select * into v_st from privado.sessao_teste s where s.id = v_conta.sessao_teste_id;
    if v_conta.user_id <> p_solicitante or v_st.sessao_atual <> p_sessao or not privado.sessao_teste_vigente(v_st) then
      raise exception 'A sessão de teste terminou' using errcode = 'insufficient_privilege', hint = 'sessao_teste_encerrada';
    end if;
    v_entidade := v_st.entidade_id;
  elsif exists (select 1 from public.equipe_liame e where e.user_id = p_solicitante and e.ativo) and p_aal = 'aal2'
        and not exists (select 1 from privado.sessao_teste s where s.sessao_equipe = p_sessao) then
    select f.entidade_id into v_entidade from privado.conta_ficticia f where f.user_id = p_conta;
  else
    raise exception 'Sem permissão para trocar de usuário' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_entidade is null or not privado.destino_de_teste(p_conta, v_entidade) then
    raise exception 'Conta de teste indisponível' using errcode = 'insufficient_privilege', hint = 'conta_indisponivel';
  end if;
  return v_entidade;
end $$;

-- Registra a sessão nova numa transação (vínculo, conta atual e registro administrativo). Só
-- depois disso a Edge Function entrega os tokens. Devolve a sessão anterior, para a limpeza.
create function public.troca_registrar(p_solicitante uuid, p_sessao uuid, p_aal text, p_conta uuid, p_sessao_nova uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_entidade uuid;
  v_st privado.sessao_teste;
  v_agora timestamptz := now();
  v_equipe uuid;
begin
  perform privado.trava_troca();  -- I1 da 4ª auditoria: sempre a primeira
  -- B1 da 3ª auditoria: depois, a linha da sessão de origem no Auth (a
  -- saída — logout — apaga essa linha: se apagou antes, a troca é recusada abaixo; se a troca
  -- chegou antes, a saída espera o fim desta transação). Depois a identidade da conta.
  perform 1 from auth.sessions a where a.id = p_sessao and a.user_id = p_solicitante for update;
  perform privado.trava_identidade(p_conta);
  perform privado.limpar_sessoes_teste();
  v_entidade := public.troca_conferir(p_solicitante, p_sessao, p_aal, p_conta);
  if p_sessao_nova is null or p_sessao_nova = p_sessao then
    raise exception 'Pedido inválido' using errcode = 'invalid_parameter_value', hint = 'pedido_invalido';
  end if;
  -- I2 da reauditoria: a sessão nova existe no Auth e é exatamente da conta de destino.
  if not exists (select 1 from auth.sessions a where a.id = p_sessao_nova and a.user_id = p_conta) then
    raise exception 'Sessão nova não confere com a conta' using errcode = 'insufficient_privilege', hint = 'sessao_invalida';
  end if;
  select s.* into v_st from privado.sessao_teste s
    join privado.sessao_teste_conta c on c.sessao_teste_id = s.id
   where c.auth_session_id = p_sessao for update of s;
  if v_st.id is null then
    insert into privado.sessao_teste (equipe_user_id, entidade_id, iniciada_em, vence_em, sessao_equipe, sessao_atual)
    values (p_solicitante, v_entidade, v_agora, v_agora + interval '8 hours', p_sessao, p_sessao_nova)
    returning * into v_st;
  else
    if v_st.sessao_atual <> p_sessao then
      raise exception 'A sessão de teste terminou' using errcode = 'insufficient_privilege', hint = 'sessao_teste_encerrada';
    end if;
    update privado.sessao_teste set sessao_atual = p_sessao_nova where id = v_st.id returning * into v_st;
  end if;
  insert into privado.sessao_teste_conta (sessao_teste_id, user_id, auth_session_id) values (v_st.id, p_conta, p_sessao_nova);
  v_equipe := v_st.equipe_user_id;
  insert into public.registro_administrativo
    (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, depois, origem, autoria)
  values (v_equipe, 'equipe', v_st.entidade_id, 'entrar_como_conta_de_teste', 'conta_ficticia', p_conta,
          jsonb_build_object('sessao_teste', v_st.id, 'vence_em', v_st.vence_em), 'aplicacao', 'comprovada');
  return jsonb_build_object('sessao_teste', v_st.id, 'vence_em', v_st.vence_em, 'anterior', p_sessao);
end $$;

-- Voltar para mim / sair (B1 da auditoria: idempotente e sem falha silenciosa). Estados:
--   encerrada     a sessão de teste estava aberta e foi encerrada agora;
--   ja_encerrada  já estava encerrada (repetir é seguro);
--   nao_atual     sessão antiga da sessão de teste (já recusada): devolve só ela para a limpeza;
--   nao_e_teste   a sessão não nasceu de troca.
-- Devolve as sessões daquela sessão de teste para a limpeza (outra pessoa na mesma conta segue).
-- Qualquer erro vira falha na Edge Function (nunca "sucesso" com lista vazia).
create function public.troca_encerrar(p_solicitante uuid, p_sessao uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_st privado.sessao_teste;
  v_estado text;
begin
  if p_motivo not in ('voltou', 'saiu') or p_solicitante is null or p_sessao is null then
    raise exception 'Pedido inválido' using errcode = 'invalid_parameter_value', hint = 'pedido_invalido';
  end if;
  perform privado.trava_troca();  -- I1 da 4ª auditoria: antes de travar sessao_teste
  select s.* into v_st from privado.sessao_teste s
    join privado.sessao_teste_conta c on c.sessao_teste_id = s.id
   where c.auth_session_id = p_sessao and c.user_id = p_solicitante
   for update of s;
  if v_st.id is null then
    return jsonb_build_object('estado', 'nao_e_teste', 'sessoes', '[]'::jsonb);
  end if;
  if v_st.sessao_atual <> p_sessao then
    return jsonb_build_object('estado', 'nao_atual', 'sessoes', jsonb_build_array(p_sessao));
  end if;
  if v_st.encerrada_em is null then
    update privado.sessao_teste
       set encerrada_em = now(), motivo_encerramento = case when now() >= v_st.vence_em then 'venceu' else p_motivo end
     where id = v_st.id;
    insert into public.registro_administrativo
      (autor, autor_tipo, entidade_id, operacao, alvo_tabela, depois, origem, autoria)
    values (v_st.equipe_user_id, 'equipe', v_st.entidade_id, 'encerrar_teste', 'sessao_teste',
            jsonb_build_object('sessao_teste', v_st.id, 'motivo', p_motivo), 'aplicacao', 'comprovada');
    v_estado := 'encerrada';
  else
    v_estado := 'ja_encerrada';
  end if;
  perform privado.limpar_sessoes_teste();
  return jsonb_build_object('estado', v_estado, 'sessoes',
    to_jsonb(array(select c.auth_session_id from privado.sessao_teste_conta c where c.sessao_teste_id = v_st.id)
             || v_st.sessao_equipe));
end $$;

-- Limpeza no Supabase: apaga só as sessões informadas, e só se nasceram de troca ou forem a
-- sessão da equipe guardada. Nunca o encerramento global do usuário.
create function public.troca_apagar_sessoes(p_sessoes uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v integer;
begin
  perform privado.trava_troca();
  delete from auth.sessions a
   where a.id = any (p_sessoes)
     and (exists (select 1 from privado.sessao_teste_conta c where c.auth_session_id = a.id)
          or exists (select 1 from privado.sessao_teste s where s.sessao_equipe = a.id));
  get diagnostics v = row_count;
  return v;
end $$;

-- I1 da auditoria: descarta a sessão recém-criada quando o registro falha (ela não tem vínculo,
-- então troca_apagar_sessoes não a alcança). Só a sessão informada, da conta informada, ainda sem
-- vínculo e criada há pouco. Devolve true quando a sessão não existe mais no Auth.
create function public.troca_descartar_sessao(p_conta uuid, p_sessao uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.trava_troca();
  delete from auth.sessions a
   where a.id = p_sessao and a.user_id = p_conta and a.created_at > now() - interval '15 minutes'
     and not exists (select 1 from privado.sessao_teste_conta c where c.auth_session_id = a.id);
  return not exists (select 1 from auth.sessions a where a.id = p_sessao);
end $$;

revoke all on function public.troca_conferir(uuid, uuid, text, uuid), public.troca_registrar(uuid, uuid, text, uuid, uuid),
  public.troca_encerrar(uuid, uuid, text), public.troca_apagar_sessoes(uuid[]), public.troca_descartar_sessao(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.troca_conferir(uuid, uuid, text, uuid), public.troca_registrar(uuid, uuid, text, uuid, uuid),
  public.troca_encerrar(uuid, uuid, text), public.troca_apagar_sessoes(uuid[]), public.troca_descartar_sessao(uuid, uuid)
  to service_role;

-- 7. Telas -------------------------------------------------------------------------------------------

-- Sessão de teste da requisição (definida pela checagem central), para a faixa e a lista.
create function privado.sessao_teste_atual() returns privado.sessao_teste
language sql stable security definer set search_path = '' as $$
  select s.* from privado.sessao_teste s
   where s.id = nullif(current_setting('liame.sessao_teste', true), '')::uuid
     and privado.sessao_teste_vigente(s)
$$;
revoke all on function privado.sessao_teste_atual() from public;

-- Contas que se pode assumir: a equipe vê todas; numa sessão de teste, as da mesma entidade.
-- As usadas por último (pela mesma pessoa da equipe) vêm primeiro. Nulo = recurso desligado ou
-- sem permissão.
create function public.troca_contas() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_st privado.sessao_teste := privado.sessao_teste_atual();
  v_equipe uuid;
begin
  if not privado.recurso_ligado('troca_de_usuario') then return null; end if;
  if v_st.id is not null then
    v_equipe := v_st.equipe_user_id;
  elsif privado.e_equipe_liame() then
    v_equipe := (select auth.uid());
  else
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', f.user_id,
             'nome', (select p.nome_exibicao from public.perfil p where p.user_id = f.user_id and p.ativo order by p.criado_em limit 1),
             'entidade', e.sigla,
             'caixas', (select coalesce(jsonb_agg(coalesce(privado.caminho_area(p.area_id), p.papel::text) order by 1), '[]')
                          from public.perfil p where p.user_id = f.user_id and p.ativo),
             'atual', f.user_id = (select auth.uid()))
           order by u.ultimo desc nulls last, e.sigla,
             (select p.nome_exibicao from public.perfil p where p.user_id = f.user_id and p.ativo order by p.criado_em limit 1))
      from privado.conta_ficticia f
      join public.entidade e on e.id = f.entidade_id
      left join lateral (
        select max(c.em) as ultimo from privado.sessao_teste_conta c
          join privado.sessao_teste s on s.id = c.sessao_teste_id
         where c.user_id = f.user_id and s.equipe_user_id = v_equipe) u on true
     where (v_st.id is null or f.entidade_id = v_st.entidade_id)
       and privado.destino_de_teste(f.user_id, f.entidade_id)), '[]');
end $$;

-- Para a faixa: entidade, fim e quem testa. O e-mail da equipe só volta para a própria sessão de
-- teste (preenche o login de "Voltar para mim").
create function public.minha_sessao_teste() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'entidade', (select e.sigla from public.entidade e where e.id = s.entidade_id),
           'vence_em', s.vence_em,
           'equipe', (select split_part(u.email, '@', 1) from auth.users u where u.id = s.equipe_user_id),
           'email_equipe', (select u.email from auth.users u where u.id = s.equipe_user_id))
    from privado.sessao_teste_atual() s
   where s.id is not null
$$;

-- Equipe marca e desmarca as contas de teste de uma entidade.
create function public.contas_de_teste(p_entidade uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.recurso_ligado('troca_de_usuario') or not privado.e_equipe_liame() then return null; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', x.user_id, 'nome', x.nome, 'email', x.email,
             'marcada', exists (select 1 from privado.conta_ficticia f where f.user_id = x.user_id),
             'outra_entidade', exists (select 1 from public.perfil o where o.user_id = x.user_id and o.entidade_id <> p_entidade))
           order by x.nome)
      from (select distinct on (p.user_id) p.user_id, p.nome_exibicao as nome, u.email
              from public.perfil p join auth.users u on u.id = p.user_id
             where p.entidade_id = p_entidade and p.ativo and lower(u.email) like '%.liame.test'
               and not exists (select 1 from public.equipe_liame e where e.user_id = p.user_id)
             order by p.user_id, p.criado_em) x), '[]');
end $$;

-- Devolve true quando o estado mudou. Repetir é seguro (nada muda, nada é registrado, nenhuma sessão
-- é apagada); desmarcar só alcança a marcação daquela conta naquela entidade (B2 da reauditoria).
create function public.marcar_conta_de_teste(p_conta uuid, p_entidade uuid, p_marcada boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_atual uuid;
begin
  perform privado.exige_troca();
  if p_conta is null or p_entidade is null or p_marcada is null then
    raise exception 'Pedido inválido' using errcode = 'invalid_parameter_value', hint = 'pedido_invalido';
  end if;
  if not privado.e_equipe_liame() then
    raise exception 'Só a equipe Liame marca contas de teste' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  -- B3: mesma trava do gatilho conta_ficticia_exclusiva (perfil); as conferências abaixo, depois da
  -- trava, veem o que a outra operação já gravou.
  perform privado.trava_troca();  -- I1 da 4ª auditoria: antes da trava de identidade
  perform privado.trava_identidade(p_conta);
  perform privado.limpar_sessoes_teste();
  select f.entidade_id into v_atual from privado.conta_ficticia f where f.user_id = p_conta;
  if p_marcada then
    if v_atual = p_entidade then return false; end if;
    if not coalesce((select lower(u.email) like '%.liame.test' from auth.users u where u.id = p_conta), false)
       or exists (select 1 from public.equipe_liame e where e.user_id = p_conta)
       or not exists (select 1 from public.perfil p where p.user_id = p_conta and p.entidade_id = p_entidade) then
      raise exception 'Só contas de teste (.liame.test) da entidade' using errcode = 'check_violation', hint = 'conta_nao_ficticia';
    end if;
    if v_atual is not null
       or exists (select 1 from public.perfil p where p.user_id = p_conta and p.entidade_id <> p_entidade) then
      raise exception 'Conta de teste é exclusiva de uma entidade' using errcode = 'check_violation', hint = 'conta_ficticia_exclusiva';
    end if;
    insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values (p_conta, p_entidade, (select auth.uid()));
  else
    if v_atual is null or v_atual <> p_entidade then return false; end if;
    perform privado.encerrar_sessoes_teste('conta', p_conta, 'conta_desmarcada');
    delete from privado.conta_ficticia f where f.user_id = p_conta and f.entidade_id = p_entidade;
  end if;
  -- I3: ao marcar ou desmarcar de fato, nenhuma sessão anterior da conta sobrevive. Uma sessão
  -- aberta com senha enquanto a conta estava marcada (recusada) não vira sessão comum depois.
  delete from auth.sessions a where a.user_id = p_conta;
  perform privado.registrar_admin(p_entidade, case when p_marcada then 'marcar_conta_de_teste' else 'desmarcar_conta_de_teste' end,
    'conta_ficticia', p_conta, null, jsonb_build_object('marcada', p_marcada));
  return true;
end $$;

revoke all on function public.troca_contas(), public.minha_sessao_teste(), public.contas_de_teste(uuid),
  public.marcar_conta_de_teste(uuid, uuid, boolean) from public, anon;
grant execute on function public.troca_contas(), public.minha_sessao_teste(), public.contas_de_teste(uuid),
  public.marcar_conta_de_teste(uuid, uuid, boolean) to authenticated;
