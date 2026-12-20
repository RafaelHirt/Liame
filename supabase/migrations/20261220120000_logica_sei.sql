-- Fase 2.1 · Lógica do SEI (docs/sei-referencia.md, plano aprovado em 19/12/2026).
--
-- A área do Liame funciona como a unidade do SEI. Esta migração acrescenta:
-- - recebimento: o processo fica "não visualizado" (vermelho) na área até alguém dela abri-lo;
-- - origem da linha (Gerados ou Recebidos) e atribuição a uma pessoa da área;
-- - retorno programado: prazo que quem envia dá ao destino, com a regra de devolver;
-- - rascunho: único texto editável, da área autora, até ser finalizado ou excluído;
-- - reabrir na área, resposta só pela diretoria e conteúdo só para áreas participantes.
-- Agir num processo exige a área em que se está (perfil com área). Admin e diretor sem área
-- veem os dados gerais pela Pesquisa, sem o texto dos documentos.

-- ---------------------------------------------------------------- tipos

alter type public.acao_andamento add value if not exists 'recebido';          -- alguém da área abriu
alter type public.acao_andamento add value if not exists 'atribuido';         -- atribuído (ou desatribuído) a uma pessoa
alter type public.acao_andamento add value if not exists 'reaberto';          -- área por onde passou reabriu
alter type public.acao_andamento add value if not exists 'retorno_prorrogado';
alter type public.acao_andamento add value if not exists 'retorno_cancelado';
alter type public.acao_andamento add value if not exists 'rascunho_excluido';
alter type public.acao_andamento add value if not exists 'retorno_redistribuido'; -- reorganização da estrutura
alter type public.acao_andamento add value if not exists 'conclusao_excepcional';  -- resposta com pendências, justificada

create type public.situacao_retorno as enum ('pendente', 'devolvido', 'cancelado');

-- ---------------------------------------------------------------- processo_area: recebimento, origem, atribuição

alter table public.processo_area
  add column origem         text not null default 'recebido' check (origem in ('gerado', 'recebido')),
  add column recebida_em    timestamptz,
  add column recebida_por   uuid references auth.users (id),
  add column atribuida_a    uuid references auth.users (id),
  add column atribuida_nome text,
  add column atribuida_em   timestamptz,
  add column ciclo          integer not null default 1 check (ciclo >= 1);

-- Dados existentes: nada é inventado. A área que autuou passa a ser "gerado" e, se continua com
-- o processo aberto desde a autuação, fica recebida por quem autuou, na hora da autuação (é o que
-- o andamento mostra). As demais linhas abertas ficam não visualizadas: não há registro de quem
-- as abriu nem de quando.
update public.processo_area pa
set origem = 'gerado',
    recebida_em = case when pa.aberta and pa.aberta_em <= a.criado_em then a.criado_em end,
    recebida_por = case when pa.aberta and pa.aberta_em <= a.criado_em then a.user_id end
from public.andamento a
where a.processo_id = pa.processo_id and a.acao = 'autuado' and a.area_id = pa.area_id;

alter table public.processo_area
  add constraint processo_area_atribuicao_aberta check (aberta or atribuida_a is null),
  add constraint processo_area_atribuicao_completa check (
    (atribuida_a is null) = (atribuida_nome is null) and (atribuida_a is null) = (atribuida_em is null)
  );

comment on column public.processo_area.origem is 'Gerado (a área autuou) ou recebido: as duas colunas do Controle de Processos.';
comment on column public.processo_area.recebida_em is 'Nulo = não visualizado na área (vermelho). Preenchido quando alguém da área abre o processo.';
comment on column public.processo_area.atribuida_a is 'Pessoa da área responsável. Não impede os colegas de agir; cai quando o processo sai da área.';
comment on column public.processo_area.ciclo is 'Passagem atual do processo pela área (1, 2, ...). Cada passagem fica em evento_area.';

-- ---------------------------------------------------------------- histórico de cada passagem pela área

-- processo_area é o estado atual (uma linha por processo e área). Cada passagem (entrada,
-- recebimento, atribuição, saída) fica aqui, sem sobrescrever a anterior: base dos indicadores
-- de permanência por área (Fase 4). Só se acrescenta; nunca se altera nem apaga.
create table public.evento_area (
  id           uuid primary key default gen_random_uuid(),
  entidade_id  uuid not null,
  processo_id  uuid not null,
  area_id      uuid not null,
  ciclo        integer not null,
  evento       text not null check (evento in ('entrada', 'recebimento', 'atribuicao', 'saida')),
  papel        public.papel_processo not null,
  usuario_id   uuid references auth.users (id), -- quem recebeu / a quem foi atribuído (nulo: atribuição removida)
  usuario_nome text,
  ator_id      uuid references auth.users (id), -- quem fez (nulo: migração ou ato do sistema)
  em           timestamptz not null,
  ordem        bigint generated always as identity,
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
comment on table public.evento_area is 'Passagens do processo por cada área (entrada, recebimento, atribuição, saída). Imutável; gravado por trigger de processo_area.';
create index evento_area_processo on public.evento_area (processo_id, area_id, ciclo, ordem);

-- Passagens já existentes: só o que se sabe (entrada, saída e o recebimento da área que autuou).
insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, usuario_id, em)
select x.entidade_id, x.processo_id, x.area_id, 1, x.evento, x.papel, x.usuario_id, x.em
from (
  select pa.entidade_id, pa.processo_id, pa.area_id, 'entrada' as evento, pa.papel, null::uuid as usuario_id, pa.aberta_em as em, 1 as passo
  from public.processo_area pa
  union all
  select pa.entidade_id, pa.processo_id, pa.area_id, 'recebimento', pa.papel, pa.recebida_por, pa.recebida_em, 2
  from public.processo_area pa where pa.recebida_em is not null
  union all
  select pa.entidade_id, pa.processo_id, pa.area_id, 'saida', pa.papel, null, coalesce(pa.fechada_em, pa.aberta_em), 3
  from public.processo_area pa where not pa.aberta
) x
order by x.processo_id, x.area_id, x.passo;

create trigger evento_area_imutavel before update or delete on public.evento_area
  for each row execute function privado.impede_alteracao();
create trigger evento_area_sem_truncate before truncate on public.evento_area
  for each statement execute function privado.impede_alteracao();

-- Nome de exibição de uma pessoa na entidade (retrato gravado no evento).
create function privado.nome_na_entidade(p_user uuid, p_entidade uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.nome_exibicao from public.perfil p
  where p.user_id = p_user and p.entidade_id = p_entidade
  order by p.ativo desc, p.criado_em limit 1
$$;
revoke all on function privado.nome_na_entidade(uuid, uuid) from public;

-- Nova passagem (reabrir, chegar de novo, ou passar de conhecimento a providências): volta a ser
-- não visualizada e sem atribuição. Ao fechar, a atribuição cai.
create function privado.ajusta_linha_area() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (not old.aberta and new.aberta)
     or (old.aberta and new.aberta and old.papel = 'conhecimento' and new.papel = 'providencias') then
    new.ciclo := greatest(new.ciclo, old.ciclo + 1);
  end if;
  if new.ciclo <> old.ciclo then
    new.recebida_em := null;
    new.recebida_por := null;
    new.atribuida_a := null;
    new.atribuida_nome := null;
    new.atribuida_em := null;
  end if;
  if old.aberta and not new.aberta then
    new.atribuida_a := null;
    new.atribuida_nome := null;
    new.atribuida_em := null;
  end if;
  return new;
end $$;
create trigger processo_area_ajusta before update on public.processo_area
  for each row execute function privado.ajusta_linha_area();

create function privado.registra_evento_area() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ator uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, ator_id, em)
    values (new.entidade_id, new.processo_id, new.area_id, new.ciclo, 'entrada', new.papel, v_ator, new.aberta_em);
  else
    if new.ciclo <> old.ciclo then
      if old.aberta then
        insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, ator_id, em)
        values (old.entidade_id, old.processo_id, old.area_id, old.ciclo, 'saida', old.papel, v_ator, now());
      end if;
      insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, ator_id, em)
      values (new.entidade_id, new.processo_id, new.area_id, new.ciclo, 'entrada', new.papel, v_ator,
              case when old.aberta then now() else new.aberta_em end);
    end if;
  end if;
  if new.recebida_em is not null and (tg_op = 'INSERT' or old.recebida_em is null) then
    insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, usuario_id, usuario_nome, ator_id, em)
    values (new.entidade_id, new.processo_id, new.area_id, new.ciclo, 'recebimento', new.papel, new.recebida_por,
            privado.nome_na_entidade(new.recebida_por, new.entidade_id), v_ator, new.recebida_em);
  end if;
  if new.aberta and (case when tg_op = 'INSERT' then new.atribuida_a is not null
                          else new.atribuida_a is distinct from old.atribuida_a and old.aberta end) then
    insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, usuario_id, usuario_nome, ator_id, em)
    values (new.entidade_id, new.processo_id, new.area_id, new.ciclo, 'atribuicao', new.papel, new.atribuida_a,
            new.atribuida_nome, v_ator, coalesce(new.atribuida_em, now()));
  end if;
  if not new.aberta and (tg_op = 'INSERT' or old.aberta) then
    insert into public.evento_area (entidade_id, processo_id, area_id, ciclo, evento, papel, ator_id, em)
    values (new.entidade_id, new.processo_id, new.area_id, new.ciclo, 'saida', new.papel, v_ator, coalesce(new.fechada_em, now()));
  end if;
  return null;
end $$;
revoke all on function privado.registra_evento_area() from public;
create trigger processo_area_evento after insert or update on public.processo_area
  for each row execute function privado.registra_evento_area();

-- Pessoa que deixa a área (perfil desativado ou transferido, sem outro perfil ativo nela): as
-- atribuições dela na área caem, com registro no andamento. Nenhum processo fica com um
-- responsável que não pode mais agir.
create function privado.solta_atribuicoes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_ator public.perfil;
begin
  if old.area_id is null or not old.ativo or (new.ativo and new.area_id is not distinct from old.area_id) then
    return null;
  end if;
  if exists (select 1 from public.perfil p
             where p.user_id = old.user_id and p.area_id = old.area_id and p.ativo and p.id <> old.id) then
    return null;
  end if;
  select * into v_ator from public.perfil p
  where p.user_id = (select auth.uid()) and p.entidade_id = old.entidade_id and p.ativo
  order by (p.papel = 'admin_entidade') desc, p.criado_em limit 1;
  with soltas as (
    update public.processo_area set atribuida_a = null, atribuida_nome = null, atribuida_em = null
    where area_id = old.area_id and aberta and atribuida_a = old.user_id
    returning processo_id
  )
  insert into public.andamento (entidade_id, processo_id, ator, user_id, area_id, ator_rotulo, usuario_nome, acao, detalhe)
  select old.entidade_id, s.processo_id, 'usuario', v_ator.user_id, v_ator.area_id,
         coalesce(privado.rotulo_perfil(v_ator), (select e.sigla from public.entidade e where e.id = old.entidade_id)),
         v_ator.nome_exibicao, 'atribuido',
         jsonb_build_object('para', null, 'de', old.nome_exibicao, 'area', privado.caminho_area(old.area_id), 'motivo', 'perfil_inativo')
  from soltas s;
  return null;
end $$;
revoke all on function privado.solta_atribuicoes() from public;
create trigger perfil_solta_atribuicoes after update of ativo, area_id on public.perfil
  for each row execute function privado.solta_atribuicoes();

-- Área ou unidade com retorno programado pendente (devendo ou esperando) não é desativada:
-- redistribui-se antes, para nenhum prazo ficar sem quem o cumpra ou cobre.
create or replace function privado.valida_area() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ativa and new.unidade_id is not null
     and not exists (select 1 from public.unidade u where u.id = new.unidade_id and u.ativa) then
    raise exception 'A unidade está inativa: não é possível criar ou reativar áreas nela'
      using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  if tg_op = 'UPDATE' and old.ativa and not new.ativa then
    if exists (select 1 from public.perfil p where p.area_id = new.id and p.ativo) then
      raise exception 'Há perfis ativos lotados nesta área: transfira-os antes de desativá-la'
        using errcode = 'check_violation', hint = 'area_com_perfis';
    end if;
    if exists (select 1 from public.processo_area pa where pa.area_id = new.id and pa.aberta and pa.papel = 'providencias') then
      raise exception 'Há processos abertos nesta área: redistribua-os antes de desativá-la'
        using errcode = 'check_violation', hint = 'area_com_processos';
    end if;
    if exists (select 1 from public.retorno_programado r
               where r.situacao = 'pendente' and new.id in (r.area_origem_id, r.area_destino_id)) then
      raise exception 'Há retorno programado pendente com esta área: redistribua os processos dela antes de desativá-la'
        using errcode = 'check_violation', hint = 'area_com_retornos';
    end if;
  end if;
  return new;
end $$;

create or replace function privado.valida_unidade() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativa and not new.ativa then
    if exists (
      select 1 from public.perfil p
      left join public.area a on a.id = p.area_id
      where p.ativo and (p.unidade_id = new.id or a.unidade_id = new.id)
    ) then
      raise exception 'Há perfis ativos lotados nesta unidade: transfira-os antes de desativá-la'
        using errcode = 'check_violation', hint = 'unidade_com_perfis';
    end if;
    if exists (select 1 from public.processo p where p.unidade_id = new.id and p.concluido_em is null)
       or exists (
         select 1 from public.processo_area pa
         join public.area a on a.id = pa.area_id
         where a.unidade_id = new.id and pa.aberta and pa.papel = 'providencias'
       ) then
      raise exception 'Há processos em aberto nesta unidade ou nas suas áreas: conclua-os ou redistribua-os antes de desativá-la'
        using errcode = 'check_violation', hint = 'unidade_com_processos';
    end if;
    if exists (
      select 1 from public.retorno_programado r
      join public.area a on a.id in (r.area_origem_id, r.area_destino_id)
      where r.situacao = 'pendente' and a.unidade_id = new.id
    ) then
      raise exception 'Há retorno programado pendente com áreas desta unidade: redistribua os processos delas antes de desativá-la'
        using errcode = 'check_violation', hint = 'unidade_com_retornos';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- retorno programado

create table public.retorno_programado (
  id              uuid primary key default gen_random_uuid(),
  entidade_id     uuid not null,
  processo_id     uuid not null,
  area_origem_id  uuid not null, -- quem deu o prazo e espera o retorno
  area_destino_id uuid not null, -- quem deve devolver
  data            date not null,
  situacao        public.situacao_retorno not null default 'pendente',
  criado_em       timestamptz not null default now(),
  criado_por      uuid references auth.users (id),
  encerrado_em    timestamptz,
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_origem_id, entidade_id) references public.area (id, entidade_id),
  foreign key (area_destino_id, entidade_id) references public.area (id, entidade_id),
  check (area_origem_id <> area_destino_id),
  check ((situacao = 'pendente') = (encerrado_em is null))
);
comment on table public.retorno_programado is 'Prazo que a área de origem deu ao destino para devolver o processo (retorno programado do SEI). Escrita só pelas funções.';
create unique index retorno_pendente_unico on public.retorno_programado (processo_id, area_destino_id) where situacao = 'pendente';
create index retorno_origem on public.retorno_programado (area_origem_id) where situacao = 'pendente';
create index retorno_destino on public.retorno_programado (area_destino_id) where situacao = 'pendente';

create trigger retorno_entidade_fixa before update on public.retorno_programado
  for each row execute function privado.impede_troca_de_entidade();

-- ---------------------------------------------------------------- rascunho

create table public.rascunho (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null,
  processo_id    uuid not null,
  area_id        uuid not null,
  tipo           public.documento_tipo not null check (tipo in ('despacho', 'oficio_resposta')),
  texto          text not null check (char_length(texto) between 1 and 100000),
  autor_nome     text not null,
  criado_por     uuid references auth.users (id),
  criado_em      timestamptz not null default now(),
  atualizado_por uuid references auth.users (id),
  atualizado_em  timestamptz not null default now(),
  versao         integer not null default 1, -- muda a cada gravação: quem editou uma versão antiga é avisado
  unique (processo_id, area_id, tipo),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
comment on table public.rascunho is 'Minuta da área (despacho ou ofício de resposta). Editável e excluível pela área até ser finalizada; não faz parte dos autos. Só a área autora lê.';

create trigger rascunho_entidade_fixa before update on public.rascunho
  for each row execute function privado.impede_troca_de_entidade();

-- ---------------------------------------------------------------- acesso

-- Áreas dos perfis ativos do usuário (as "áreas em que pode estar").
create function privado.areas_do_usuario() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.area_id from public.perfil p
  where p.user_id = (select auth.uid()) and p.ativo and p.area_id is not null
$$;
revoke all on function privado.areas_do_usuario() from public;
grant execute on function privado.areas_do_usuario() to authenticated;

alter table public.retorno_programado enable row level security;
alter table public.rascunho           enable row level security;
alter table public.evento_area        enable row level security;

create policy retorno_ler on public.retorno_programado for select to authenticated
  using (exists (select 1 from public.processo p where p.id = processo_id));
create policy evento_area_ler on public.evento_area for select to authenticated
  using (exists (select 1 from public.processo p where p.id = processo_id));
-- Rascunho: sem leitura direta. Sai só por public.minutas(perfil, processo), com a área em que
-- se está (não a soma das áreas da pessoa). A política fica como segunda barreira.
create policy rascunho_ler on public.rascunho for select to authenticated
  using (area_id in (select privado.areas_do_usuario())
         and exists (select 1 from public.processo p where p.id = processo_id));

revoke all on table public.retorno_programado, public.rascunho, public.evento_area from anon, authenticated;
grant select on table public.retorno_programado, public.evento_area to authenticated;

-- Visibilidade (redefinida): como na Fase 2, e também a área que é origem (cobra) ou destino
-- (deve) de um retorno programado pendente do processo. Ex.: a área que herdou, na
-- redistribuição, a cobrança de um retorno sem nunca ter recebido o processo. Isso dá os
-- metadados e o acompanhamento do retorno (prorrogar, cancelar); o conteúdo dos documentos
-- continua só para as áreas por onde o processo passou (ler_documento).
create or replace function privado.perfil_ve_processo(p_perfil uuid, p_entidade uuid, p_unidade uuid, p_processo uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfil pf
    where pf.id = p_perfil and pf.ativo and pf.entidade_id = p_entidade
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

-- ---------------------------------------------------------------- apoio às funções de escrita

-- Agir num processo exige estar numa área (o perfil com área). Admin e diretor sem área só consultam.
create or replace function privado.processo_para_agir(p_perfil public.perfil, p_processo uuid) returns public.processo
language plpgsql security definer set search_path = '' as $$
declare
  v public.processo%rowtype;
begin
  select * into v from public.processo where id = p_processo for update;
  if not found or v.entidade_id <> p_perfil.entidade_id
     or not privado.perfil_ve_processo(p_perfil.id, v.entidade_id, v.unidade_id, v.id) then
    raise exception 'Processo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v.concluido_em is not null then
    raise exception 'Processo já concluído' using errcode = 'check_violation', hint = 'processo_concluido';
  end if;
  if p_perfil.papel not in ('admin_entidade', 'diretor', 'area') then
    raise exception 'Este perfil não tramita processos' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if p_perfil.area_id is null then
    raise exception 'Escolha a área em que está para agir no processo' using errcode = 'insufficient_privilege', hint = 'sem_area';
  end if;
  return v;
end $$;

-- Comanda (envia) quem está numa área com providências abertas no processo.
create or replace function privado.pode_comandar(p_perfil public.perfil, p_processo public.processo) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.processo_area pa
    where pa.processo_id = p_processo.id and pa.area_id = p_perfil.area_id
      and pa.aberta and pa.papel = 'providencias'
  )
$$;

create function privado.linha_aberta(p_processo uuid, p_area uuid) returns public.processo_area
language sql stable security definer set search_path = '' as $$
  select * from public.processo_area where processo_id = p_processo and area_id = p_area and aberta
$$;

-- Marca a linha da área como recebida e atribuída a quem age (autuar, reabrir).
create function privado.receber_e_atribuir(p_perfil public.perfil, p_processo uuid) returns void
language sql security definer set search_path = '' as $$
  update public.processo_area
  set recebida_em = coalesce(recebida_em, now()),
      recebida_por = coalesce(recebida_por, p_perfil.user_id),
      atribuida_a = p_perfil.user_id, atribuida_nome = p_perfil.nome_exibicao, atribuida_em = now()
  where processo_id = p_processo and area_id = p_perfil.area_id and aberta
$$;

revoke all on function privado.linha_aberta(uuid, uuid) from public;
revoke all on function privado.receber_e_atribuir(public.perfil, uuid) from public;

-- ---------------------------------------------------------------- autuar (iniciar processo)

-- Como na Fase 2, com a lógica do SEI: exige a área em que se está; sem áreas escolhidas, o
-- processo fica na própria área. A área que autua é "gerado" (recebida e atribuída a quem autuou
-- quando continua com o processo aberto); as demais recebem em vermelho.
create or replace function public.autuar(
  p_perfil uuid,
  p_unidade uuid,
  p_orgao uuid,
  p_tipo text,
  p_assunto text,
  p_objeto text,
  p_numero_documento text,
  p_texto_documento text,
  p_recebido_em date,
  p_prazo_tipo public.prazo_tipo,
  p_prazo_dias integer,
  p_prazo_data date,
  p_areas uuid[],
  p_risco text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_hoje date := privado.hoje();
  v_recebido date := coalesce(p_recebido_em, privado.hoje());
  v_prazo date;
  v_providencias uuid[];
  v_conhecimento uuid[];
  v_orgao public.orgao_externo;
  v_numero integer;
  v_area uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.papel not in ('admin_entidade', 'diretor', 'area') then
    raise exception 'Este perfil não autua processos' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_perfil.area_id is null then
    raise exception 'Escolha a área em que está para iniciar o processo' using errcode = 'insufficient_privilege', hint = 'sem_area';
  end if;
  if not exists (select 1 from public.unidade u where u.id = p_unidade and u.entidade_id = v_perfil.entidade_id and u.ativa) then
    raise exception 'Unidade inválida ou inativa' using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  if v_perfil.unidade_id is not null and v_perfil.unidade_id <> p_unidade then
    raise exception 'Você só autua processos da sua unidade' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  select * into v_orgao from public.orgao_externo o
  where o.id = p_orgao and o.entidade_id = v_perfil.entidade_id and o.ativo;
  if not found then
    raise exception 'Órgão inválido ou inativo' using errcode = 'check_violation', hint = 'orgao_invalido';
  end if;
  if v_recebido > v_hoje then
    raise exception 'Data de recebimento no futuro' using errcode = 'check_violation', hint = 'recebimento_futuro';
  end if;
  if char_length(btrim(coalesce(p_texto_documento, ''))) < 10 then
    raise exception 'Informe o texto do documento recebido' using errcode = 'check_violation', hint = 'documento_vazio';
  end if;

  if p_prazo_tipo = 'data_fixa' then
    if p_prazo_data is null or p_prazo_data < v_recebido then
      raise exception 'Prazo final antes do recebimento' using errcode = 'check_violation', hint = 'prazo_invalido';
    end if;
    v_prazo := p_prazo_data;
  else
    v_prazo := public.calcular_prazo(v_perfil.entidade_id, v_recebido, p_prazo_dias, p_prazo_tipo);
  end if;

  v_providencias := array(select distinct x from unnest(coalesce(p_areas, '{}')) as t(x) where x is not null);
  if cardinality(v_providencias) = 0 then
    v_providencias := array[v_perfil.area_id]; -- como no SEI: o processo começa na área que o gerou
  end if;
  perform privado.validar_destinos(v_perfil.entidade_id, v_providencias);
  -- Conhecimento: áreas marcadas para receber ciência e, sempre, a diretoria ativa da unidade
  -- (mesmo promovida depois, sem a marca), salvo se já recebe para providências.
  v_conhecimento := array(
    select a.id from public.area a
    where a.unidade_id = p_unidade and (a.recebe_ciencia or a.e_diretoria) and a.ativa
      and a.id <> all (v_providencias)
    order by a.sigla
  );

  v_numero := privado.proximo_numero(v_perfil.entidade_id, 'processo', extract(year from v_hoje)::integer);
  insert into public.processo (
    entidade_id, nup, tipo, assunto, objeto, numero_documento, orgao_id, unidade_id,
    recebido_em, prazo, prazo_tipo, prazo_dias, risco, criado_por
  ) values (
    v_perfil.entidade_id,
    format('LIA-%s.%s', extract(year from v_hoje)::integer, lpad(v_numero::text, 6, '0')),
    btrim(p_tipo), btrim(p_assunto), nullif(btrim(p_objeto), ''), nullif(btrim(p_numero_documento), ''),
    p_orgao, p_unidade, v_recebido, v_prazo, p_prazo_tipo,
    case when p_prazo_tipo = 'data_fixa' then null else p_prazo_dias end,
    nullif(btrim(p_risco), ''), v_perfil.user_id
  ) returning * into v_proc;

  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_orgao_id, autor_caminho, texto, criado_por)
  values (v_proc.entidade_id, v_proc.id, 'oficio_recebido',
          coalesce(v_proc.numero_documento, 'Documento recebido'), v_orgao.id, v_orgao.sigla,
          p_texto_documento, v_perfil.user_id);

  foreach v_area in array v_providencias loop
    perform privado.abrir_na_area(v_proc, v_area, 'providencias');
  end loop;
  foreach v_area in array v_conhecimento loop
    perform privado.abrir_na_area(v_proc, v_area, 'conhecimento');
  end loop;
  -- A área que autuou: "gerado". Se não ficou com o processo, fica registrada como participante.
  insert into public.processo_area (processo_id, entidade_id, area_id, papel, aberta, fechada_em, origem, recebida_em, recebida_por)
  values (v_proc.id, v_proc.entidade_id, v_perfil.area_id, 'conhecimento', false, now(), 'gerado', now(), v_perfil.user_id)
  on conflict (processo_id, area_id) do update set origem = 'gerado';
  perform privado.receber_e_atribuir(v_perfil, v_proc.id);

  perform privado.registrar_andamento(v_perfil, v_proc.id, 'autuado', jsonb_build_object(
    'nup', v_proc.nup, 'orgao', v_orgao.sigla, 'prazo', v_proc.prazo,
    'prazo_tipo', v_proc.prazo_tipo, 'prazo_dias', v_proc.prazo_dias));
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'encaminhado', jsonb_build_object(
    'providencias', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_providencias) x),
    'conhecimento', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_conhecimento) x)));
  return v_proc.id;
end $$;

-- ---------------------------------------------------------------- receber e atribuir

-- Recebimento: o primeiro da área que abre o processo tira o vermelho e fica no histórico.
-- Devolve true quando recebeu agora. Sem linha aberta não visualizada, não faz nada.
create function public.receber(p_perfil uuid, p_processo uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_area uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return false;
  end if;
  update public.processo_area set recebida_em = now(), recebida_por = v_perfil.user_id
  where processo_id = p_processo and area_id = v_perfil.area_id and aberta and recebida_em is null
  returning area_id into v_area;
  if v_area is null then
    return false;
  end if;
  perform privado.registrar_andamento(v_perfil, p_processo, 'recebido', '{}'::jsonb);
  return true;
end $$;

-- Pessoas da área em que se está (para atribuir). Só para quem está na área.
create function public.pessoas_da_area(p_perfil uuid) returns table (user_id uuid, nome text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select distinct on (p.user_id) p.user_id, p.nome_exibicao
    from public.perfil p
    where p.area_id = v_perfil.area_id and p.ativo
    order by p.user_id, p.nome_exibicao;
end $$;

-- Atribuir o processo a uma pessoa da área (ou tirar a atribuição, com p_usuario nulo).
-- Como no SEI: só depois de recebido na área, uma pessoa por vez, sem impedir os colegas.
create function public.atribuir(p_perfil uuid, p_processo uuid, p_usuario uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_linha public.processo_area;
  v_nome text;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  v_linha := privado.linha_aberta(v_proc.id, v_perfil.area_id);
  if v_linha.processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  if v_linha.recebida_em is null then
    raise exception 'Receba o processo antes de atribuí-lo' using errcode = 'check_violation', hint = 'nao_recebido';
  end if;
  if p_usuario is not null then
    select p.nome_exibicao into v_nome from public.perfil p
    where p.user_id = p_usuario and p.area_id = v_perfil.area_id and p.ativo
    order by p.criado_em limit 1;
    if v_nome is null then
      raise exception 'A pessoa não está nesta área' using errcode = 'check_violation', hint = 'usuario_fora_da_area';
    end if;
  end if;
  if v_linha.atribuida_a is not distinct from p_usuario then
    return;
  end if;
  update public.processo_area
  set atribuida_a = p_usuario, atribuida_nome = v_nome, atribuida_em = case when p_usuario is null then null else now() end
  where processo_id = v_proc.id and area_id = v_perfil.area_id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'atribuido', jsonb_build_object('para', v_nome));
end $$;

-- ---------------------------------------------------------------- enviar (tramitar) com retorno programado

drop function public.tramitar(uuid, uuid, uuid[], text, boolean);

-- Enviar para uma ou mais áreas. Como no SEI:
-- - sem "manter aberto", o envio conclui o processo na área de origem;
-- - p_retorno dá às áreas de destino uma data para devolver (retorno programado);
-- - a área com retorno pendente só devolve para quem pediu, ou envia a terceiros mantendo
--   o processo aberto (e aí pode dar o seu próprio retorno: prazos em cascata).
create function public.tramitar(
  p_perfil uuid, p_processo uuid, p_destinos uuid[], p_orientacao text, p_manter_aberto boolean,
  p_retorno date default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_pedidos uuid[];     -- áreas que esperam retorno desta área
  v_devolver uuid[];    -- destinos que são quem pediu o retorno
  v_novos uuid[];       -- destinos que ainda não têm providências abertas
  v_area uuid;
  v_caminhos jsonb;
  v_doc uuid;
  v_manter boolean := coalesce(p_manter_aberto, false);
  v_hoje date := privado.hoje();
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if not privado.pode_comandar(v_perfil, v_proc) then
    raise exception 'O processo não está aberto na sua área' using errcode = 'insufficient_privilege', hint = 'nao_aberto_na_area';
  end if;
  if p_retorno is not null and p_retorno <= v_hoje then
    raise exception 'O retorno programado precisa ser uma data futura' using errcode = 'check_violation', hint = 'retorno_invalido';
  end if;

  v_pedidos := array(
    select r.area_origem_id from public.retorno_programado r
    where r.processo_id = v_proc.id and r.area_destino_id = v_perfil.area_id and r.situacao = 'pendente'
  );
  v_devolver := array(
    select distinct x from unnest(coalesce(p_destinos, '{}')) as t(x) where x = any (v_pedidos)
  );
  v_novos := array(
    select distinct x from unnest(coalesce(p_destinos, '{}')) as t(x)
    where x is not null and x is distinct from v_perfil.area_id and x <> all (v_devolver)
      and not exists (
        select 1 from public.processo_area pa
        where pa.processo_id = v_proc.id and pa.area_id = x and pa.aberta and pa.papel = 'providencias')
  );
  if cardinality(v_novos) + cardinality(v_devolver) = 0 then
    raise exception 'Escolha pelo menos uma área que ainda não tenha o processo aberto'
      using errcode = 'check_violation', hint = 'sem_destino';
  end if;
  if not v_manter and exists (select 1 from unnest(v_pedidos) as t(x) where x <> all (v_devolver)) then
    raise exception 'Há retorno programado pendente: devolva para quem pediu ou mantenha o processo aberto na sua área'
      using errcode = 'check_violation', hint = 'retorno_pendente';
  end if;
  perform privado.validar_destinos(v_perfil.entidade_id, v_novos || v_devolver);
  -- Sem ciclos: não se dá retorno a uma área que já espera (direta ou indiretamente) por esta.
  if p_retorno is not null and exists (
    with recursive acima(area) as (
      select r.area_origem_id from public.retorno_programado r
      where r.processo_id = v_proc.id and r.area_destino_id = v_perfil.area_id and r.situacao = 'pendente'
      union
      select r.area_origem_id from public.retorno_programado r
      join acima on r.area_destino_id = acima.area
      where r.processo_id = v_proc.id and r.situacao = 'pendente'
    )
    select 1 from acima where area = any (v_novos)
  ) then
    raise exception 'Essa área já espera um retorno desta: devolva o processo a ela, sem novo retorno programado'
      using errcode = 'check_violation', hint = 'retorno_circular';
  end if;

  -- Devolução: o retorno é cumprido e o processo chega (em vermelho) a quem pediu.
  update public.retorno_programado set situacao = 'devolvido', encerrado_em = now()
  where processo_id = v_proc.id and area_destino_id = v_perfil.area_id and situacao = 'pendente'
    and area_origem_id = any (v_devolver);
  foreach v_area in array v_devolver loop
    if (privado.linha_aberta(v_proc.id, v_area)).processo_id is null then
      perform privado.abrir_na_area(v_proc, v_area, 'providencias');
    else
      -- Já aberta lá: o processo chega de novo (nova passagem, em vermelho).
      update public.processo_area set ciclo = ciclo + 1, papel = 'providencias'
      where processo_id = v_proc.id and area_id = v_area;
    end if;
  end loop;

  foreach v_area in array v_novos loop
    perform privado.abrir_na_area(v_proc, v_area, 'providencias');
    if p_retorno is not null then
      insert into public.retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data, criado_por)
      values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, v_area, p_retorno, v_perfil.user_id)
      -- Cada retorno tem identidade própria: um pendente de outra área nunca é sobrescrito.
      on conflict (processo_id, area_destino_id) where situacao = 'pendente' do nothing;
    end if;
  end loop;

  select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') into v_caminhos
  from unnest(v_novos || v_devolver) x;

  if not v_manter then
    update public.processo_area set aberta = false, fechada_em = now()
    where processo_id = v_proc.id and area_id = v_perfil.area_id and aberta;
  end if;

  if char_length(btrim(coalesce(p_orientacao, ''))) > 0 then
    insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por)
    values (v_proc.entidade_id, v_proc.id, 'despacho', 'Despacho de encaminhamento', v_perfil.area_id,
            privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao,
            format(E'À(s) %s,\n\n%s\n\n%s · %s',
                   (select string_agg(c, ', ') from jsonb_array_elements_text(v_caminhos) c),
                   btrim(p_orientacao), v_perfil.nome_exibicao, privado.rotulo_perfil(v_perfil)),
            v_perfil.user_id)
    returning id into v_doc;
  end if;

  perform privado.registrar_andamento(v_perfil, v_proc.id, 'tramitado', jsonb_build_object(
    'destinos', v_caminhos,
    'manteve_aberto', v_manter,
    'documento_id', v_doc,
    'retorno', case when cardinality(v_novos) > 0 then p_retorno end,
    'devolvido_para', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_devolver) x)));
end $$;

-- Quem deu o prazo pode prorrogá-lo ou cancelá-lo (no quadro "Aguardando retorno").
create function public.prorrogar_retorno(p_perfil uuid, p_retorno uuid, p_data date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_ret public.retorno_programado;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_ret from public.retorno_programado where id = p_retorno;
  if v_ret.id is null or v_ret.area_origem_id is distinct from v_perfil.area_id then
    raise exception 'Retorno programado não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  v_proc := privado.processo_para_agir(v_perfil, v_ret.processo_id);
  if v_ret.situacao <> 'pendente' then
    raise exception 'Este retorno já foi encerrado' using errcode = 'check_violation', hint = 'retorno_encerrado';
  end if;
  if p_data is null or p_data <= privado.hoje() then
    raise exception 'O retorno programado precisa ser uma data futura' using errcode = 'check_violation', hint = 'retorno_invalido';
  end if;
  update public.retorno_programado set data = p_data where id = v_ret.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'retorno_prorrogado', jsonb_build_object(
    'destino', privado.caminho_area(v_ret.area_destino_id), 'de', v_ret.data, 'para', p_data));
end $$;

create function public.cancelar_retorno(p_perfil uuid, p_retorno uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_ret public.retorno_programado;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_ret from public.retorno_programado where id = p_retorno;
  if v_ret.id is null or v_ret.area_origem_id is distinct from v_perfil.area_id then
    raise exception 'Retorno programado não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  v_proc := privado.processo_para_agir(v_perfil, v_ret.processo_id);
  if v_ret.situacao <> 'pendente' then
    raise exception 'Este retorno já foi encerrado' using errcode = 'check_violation', hint = 'retorno_encerrado';
  end if;
  update public.retorno_programado set situacao = 'cancelado', encerrado_em = now() where id = v_ret.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'retorno_cancelado', jsonb_build_object(
    'destino', privado.caminho_area(v_ret.area_destino_id), 'data', v_ret.data));
end $$;

-- ---------------------------------------------------------------- despacho, concluir, reabrir, responder

-- Despacho (documento finalizado na hora): só na área em que o processo está aberto.
create or replace function public.despachar(p_perfil uuid, p_processo uuid, p_texto text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_doc uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if (privado.linha_aberta(v_proc.id, v_perfil.area_id)).processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) < 3 then
    raise exception 'Escreva o despacho' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por)
  values (v_proc.entidade_id, v_proc.id, 'despacho', 'Despacho', v_perfil.area_id,
          privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao, btrim(p_texto), v_perfil.user_id)
  returning id into v_doc;
  -- Sem trecho do texto no andamento: o conteúdo só é lido por ler_documento (com registro).
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'despacho', jsonb_build_object(
    'documento_id', v_doc));
  return v_doc;
end $$;

-- Concluir na área: como na Fase 2, mas a área com retorno pendente precisa devolver antes.
create or replace function public.concluir_na_area(p_perfil uuid, p_processo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_linha public.processo_area;
  v_diretoria uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  v_linha := privado.linha_aberta(v_proc.id, v_perfil.area_id);
  if v_linha.processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;

  if v_linha.papel = 'conhecimento' then
    update public.processo_area set aberta = false, fechada_em = now()
    where processo_id = v_proc.id and area_id = v_perfil.area_id;
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'ciencia', '{}'::jsonb);
    return;
  end if;

  if exists (
    select 1 from public.retorno_programado r
    where r.processo_id = v_proc.id and r.area_destino_id = v_perfil.area_id and r.situacao = 'pendente'
  ) then
    raise exception 'Há retorno programado pendente: devolva o processo para quem pediu'
      using errcode = 'check_violation', hint = 'retorno_pendente';
  end if;

  v_diretoria := privado.diretoria_da_unidade(v_proc.unidade_id);
  if not exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.aberta and pa.papel = 'providencias' and pa.area_id <> v_perfil.area_id
  ) then
    if v_perfil.area_id = v_diretoria then
      raise exception 'A diretoria conclui o processo respondendo ao órgão'
        using errcode = 'check_violation', hint = 'diretoria_responde';
    end if;
    if v_diretoria is null then
      raise exception 'A unidade não tem diretoria ativa' using errcode = 'check_violation', hint = 'unidade_sem_diretoria';
    end if;
  end if;

  update public.processo_area set aberta = false, fechada_em = now()
  where processo_id = v_proc.id and area_id = v_perfil.area_id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'concluido_area', '{}'::jsonb);

  if not exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.aberta and pa.papel = 'providencias'
  ) then
    perform privado.abrir_na_area(v_proc, v_diretoria, 'providencias');
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'devolvido_diretoria', jsonb_build_object(
      'diretoria', privado.caminho_area(v_diretoria)));
  end if;
end $$;

-- Reabrir na área: qualquer área por onde o processo passou, enquanto não foi respondido.
-- Fica recebido e atribuído a quem reabriu.
create function public.reabrir(p_perfil uuid, p_processo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_linha public.processo_area;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  select * into v_linha from public.processo_area where processo_id = v_proc.id and area_id = v_perfil.area_id;
  if v_linha.processo_id is null then
    raise exception 'O processo não passou pela sua área' using errcode = 'check_violation', hint = 'nao_participou';
  end if;
  if v_linha.aberta then
    raise exception 'O processo já está aberto na sua área' using errcode = 'check_violation', hint = 'ja_aberto';
  end if;
  perform privado.abrir_na_area(v_proc, v_perfil.area_id, 'providencias');
  perform privado.receber_e_atribuir(v_perfil, v_proc.id);
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'reaberto', '{}'::jsonb);
end $$;

drop function public.responder(uuid, uuid, text);

-- Pendências que a resposta encerraria: providências abertas em outras áreas e retornos pendentes.
create function privado.pendencias_da_resposta(p_processo uuid, p_area uuid)
returns table (providencias jsonb, retornos jsonb)
language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(jsonb_agg(privado.caminho_area(pa.area_id) order by privado.caminho_area(pa.area_id)), '[]')
     from public.processo_area pa
     where pa.processo_id = p_processo and pa.aberta and pa.papel = 'providencias' and pa.area_id <> p_area),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'origem', privado.caminho_area(r.area_origem_id), 'destino', privado.caminho_area(r.area_destino_id), 'data', r.data)
            order by r.data, privado.caminho_area(r.area_destino_id)), '[]')
     from public.retorno_programado r where r.processo_id = p_processo and r.situacao = 'pendente')
$$;
revoke all on function privado.pendencias_da_resposta(uuid, uuid) from public;

-- Confere (e trava) a minuta da área que a pessoa abriu: mesma identidade (id) e mesma versão.
-- Sem minuta aberta (p_rascunho nulo), não pode existir minuta na área: alguém criou uma
-- depois. Qualquer divergência recusa com minuta_alterada; nunca grava sobre o texto de outra pessoa.
create function privado.conferir_minuta(
  p_processo uuid, p_area uuid, p_tipo public.documento_tipo, p_rascunho uuid, p_versao integer
) returns public.rascunho
language plpgsql security definer set search_path = '' as $$
declare
  v public.rascunho;
begin
  select * into v from public.rascunho
  where processo_id = p_processo and area_id = p_area and tipo = p_tipo
  for update;
  if v.id is distinct from p_rascunho or v.versao is distinct from p_versao then
    raise exception 'A minuta foi alterada ou excluída por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  return v;
end $$;
revoke all on function privado.conferir_minuta(uuid, uuid, public.documento_tipo, uuid, integer) from public;

-- Resposta institucional: só a diretoria da unidade do processo, com ele aberto para providências.
-- Com providências abertas em outras áreas ou retornos pendentes, só com justificativa expressa
-- (conclusão excepcional): a justificativa vira despacho nos autos e as pendências encerradas
-- ficam no andamento. Numera o ofício, fecha todas as áreas e conclui.
-- p_rascunho/p_versao: minuta de resposta da diretoria que vira o ofício; recusa se outra pessoa
-- a alterou ou excluiu depois que ela foi aberta. Não envia nada para fora do Liame.
create function public.responder(
  p_perfil uuid, p_processo uuid, p_texto text,
  p_rascunho uuid default null, p_versao integer default null, p_justificativa text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_hoje date := privado.hoje();
  v_numero integer;
  v_orgao text;
  v_unidade text;
  v_entidade text;
  v_doc uuid;
  v_just uuid;
  v_rasc public.rascunho;
  v_prov jsonb;
  v_ret jsonb;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if v_perfil.area_id is distinct from privado.diretoria_da_unidade(v_proc.unidade_id) then
    raise exception 'Só a diretoria da unidade responde ao órgão' using errcode = 'insufficient_privilege', hint = 'so_diretoria_responde';
  end if;
  if not privado.pode_comandar(v_perfil, v_proc) then
    raise exception 'O processo não está aberto na sua área' using errcode = 'insufficient_privilege', hint = 'nao_aberto_na_area';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) < 10 then
    raise exception 'Escreva o ofício de resposta' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  v_rasc := privado.conferir_minuta(v_proc.id, v_perfil.area_id, 'oficio_resposta', p_rascunho, p_versao);

  select providencias, retornos into v_prov, v_ret from privado.pendencias_da_resposta(v_proc.id, v_perfil.area_id);
  if jsonb_array_length(v_prov) + jsonb_array_length(v_ret) > 0 then
    if char_length(btrim(coalesce(p_justificativa, ''))) < 10 then
      raise exception 'Há providências ou retornos pendentes: conclua-os antes ou justifique a conclusão excepcional'
        using errcode = 'check_violation', hint = 'pendencias_abertas';
    end if;
    insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por)
    values (v_proc.entidade_id, v_proc.id, 'despacho', 'Justificativa de conclusão com pendências', v_perfil.area_id,
            privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao, btrim(p_justificativa), v_perfil.user_id)
    returning id into v_just;
    -- Sem o texto da justificativa no andamento (só no documento, com acesso registrado).
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'conclusao_excepcional', jsonb_build_object(
      'documento_id', v_just, 'providencias', v_prov, 'retornos', v_ret));
  end if;

  select o.sigla into v_orgao from public.orgao_externo o where o.id = v_proc.orgao_id;
  select u.sigla into v_unidade from public.unidade u where u.id = v_proc.unidade_id;
  select e.sigla into v_entidade from public.entidade e where e.id = v_proc.entidade_id;
  v_numero := privado.proximo_numero(v_proc.entidade_id, 'oficio_resposta', extract(year from v_hoje)::integer);

  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por)
  values (v_proc.entidade_id, v_proc.id, 'oficio_resposta',
          format('Ofício nº %s/%s · %s/%s', lpad(v_numero::text, greatest(3, char_length(v_numero::text)), '0'), extract(year from v_hoje)::integer, v_entidade, v_unidade),
          v_perfil.area_id, privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao, btrim(p_texto), v_perfil.user_id)
  returning id into v_doc;

  if v_rasc.id is not null then
    delete from public.rascunho where id = v_rasc.id;
  end if;
  update public.retorno_programado set situacao = 'cancelado', encerrado_em = now()
  where processo_id = v_proc.id and situacao = 'pendente';
  update public.processo_area set aberta = false, fechada_em = now()
  where processo_id = v_proc.id and aberta;
  update public.processo set concluido_em = v_hoje where id = v_proc.id;

  perform privado.registrar_andamento(v_perfil, v_proc.id, 'respondido', jsonb_build_object(
    'documento_id', v_doc, 'orgao', v_orgao, 'no_prazo', v_hoje <= v_proc.prazo,
    'atraso_dias', greatest(v_hoje - v_proc.prazo, 0)));
  return v_doc;
end $$;

-- ---------------------------------------------------------------- rascunho

-- Minutas da área em que se está (não a soma das áreas da pessoa). Só a área autora lê.
create function public.minutas(p_perfil uuid, p_processo uuid)
returns table (id uuid, tipo public.documento_tipo, texto text, autor_nome text, atualizado_em timestamptz, versao integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select r.id, r.tipo, r.texto, r.autor_nome, r.atualizado_em, r.versao
    from public.rascunho r
    join public.processo p on p.id = r.processo_id
    where r.processo_id = p_processo and r.area_id = v_perfil.area_id
      and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id)
    order by r.tipo;
end $$;

-- Salvar a minuta (cria ou atualiza). p_rascunho/p_versao: a minuta que a pessoa abriu (ambos
-- nulos = minuta nova). Confere identidade e versão juntas: se outra pessoa da área gravou,
-- excluiu ou excluiu e recriou a minuta depois, recusa com minuta_alterada.
create function public.salvar_rascunho(
  p_perfil uuid, p_processo uuid, p_tipo public.documento_tipo, p_texto text,
  p_rascunho uuid default null, p_versao integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_atual public.rascunho;
  v_id uuid;
  v_versao integer;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if (privado.linha_aberta(v_proc.id, v_perfil.area_id)).processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  if p_tipo not in ('despacho', 'oficio_resposta') then
    raise exception 'Tipo de rascunho inválido' using errcode = 'check_violation', hint = 'tipo_invalido';
  end if;
  if p_tipo = 'oficio_resposta' and v_perfil.area_id is distinct from privado.diretoria_da_unidade(v_proc.unidade_id) then
    raise exception 'Só a diretoria da unidade responde ao órgão' using errcode = 'insufficient_privilege', hint = 'so_diretoria_responde';
  end if;
  if char_length(btrim(coalesce(p_texto, ''))) < 3 then
    raise exception 'Escreva o texto antes de salvar' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  v_atual := privado.conferir_minuta(v_proc.id, v_perfil.area_id, p_tipo, p_rascunho, p_versao);
  if v_atual.id is null then
    insert into public.rascunho (entidade_id, processo_id, area_id, tipo, texto, autor_nome, criado_por, atualizado_por)
    values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, p_tipo, btrim(p_texto), v_perfil.nome_exibicao, v_perfil.user_id, v_perfil.user_id)
    returning id, versao into v_id, v_versao;
  else
    update public.rascunho
    set texto = btrim(p_texto), autor_nome = v_perfil.nome_exibicao, atualizado_por = v_perfil.user_id,
        atualizado_em = now(), versao = versao + 1
    where id = v_atual.id
    returning id, versao into v_id, v_versao;
  end if;
  return jsonb_build_object('id', v_id, 'versao', v_versao);
end $$;

-- Excluir a minuta: só a área autora, com identidade e versão (obrigatória) conferidas;
-- a exclusão fica no histórico (sem o texto).
create function public.excluir_rascunho(p_perfil uuid, p_rascunho uuid, p_versao integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_rasc public.rascunho;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_rasc from public.rascunho where id = p_rascunho for update;
  if v_rasc.id is not null and v_rasc.area_id is distinct from v_perfil.area_id then
    raise exception 'Rascunho não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_rasc.id is null or v_rasc.versao is distinct from p_versao then
    raise exception 'A minuta foi alterada ou excluída por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  v_proc := privado.processo_para_agir(v_perfil, v_rasc.processo_id);
  delete from public.rascunho where id = v_rasc.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'rascunho_excluido', jsonb_build_object('tipo', v_rasc.tipo));
end $$;

-- Finalizar o despacho numa única transação: confere a minuta que a pessoa abriu (identidade
-- e versão; ambos nulos = sem minuta, e então não pode existir uma), registra o despacho com o
-- texto que a pessoa enviou, em nome dela, e apaga a minuta. Nunca finaliza o texto gravado
-- por outra pessoa. A minuta de resposta é finalizada por responder.
create function public.finalizar_despacho(
  p_perfil uuid, p_processo uuid, p_texto text, p_rascunho uuid default null, p_versao integer default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_rasc public.rascunho;
  v_doc uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  v_rasc := privado.conferir_minuta(v_proc.id, v_perfil.area_id, 'despacho', p_rascunho, p_versao);
  v_doc := public.despachar(p_perfil, v_proc.id, p_texto);
  if v_rasc.id is not null then
    delete from public.rascunho where id = v_rasc.id;
  end if;
  return v_doc;
end $$;

-- ---------------------------------------------------------------- leitura do conteúdo

-- Como na Fase 2 (acesso registrado), e só pela área em que se está (p_perfil), se o processo
-- passou por ela (decisão a: como o processo restrito do SEI). Não soma as áreas da pessoa:
-- admin, diretor sem área e monitor veem só os metadados.
drop function public.ler_documento(uuid, uuid);
create function public.ler_documento(p_processo uuid, p_documento uuid, p_perfil uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_doc public.documento;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_doc from public.documento where id = p_documento and processo_id = p_processo;
  select * into v_proc from public.processo where id = v_doc.processo_id;
  -- Existência: o que o usuário vê (os metadados). Conteúdo: só pela área do perfil em uso.
  if v_doc.id is null or v_proc.entidade_id <> v_perfil.entidade_id
     or not privado.pode_ver_processo(v_proc.entidade_id, v_proc.unidade_id, v_proc.id) then
    raise exception 'Documento não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_perfil.area_id is null or not exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.area_id = v_perfil.area_id
  ) then
    raise exception 'Conteúdo restrito às áreas por onde o processo passou'
      using errcode = 'insufficient_privilege', hint = 'conteudo_restrito';
  end if;
  insert into public.acesso_documento (entidade_id, documento_id, user_id)
  values (v_doc.entidade_id, v_doc.id, (select auth.uid()));
  return v_doc.texto;
end $$;

-- ---------------------------------------------------------------- reorganização

-- Como na Fase 2, levando junto os retornos programados da área de origem, sem criar retorno
-- circular (ver abaixo). Cada retorno transferido ou cancelado fica no andamento do processo (prazo, áreas, motivo e quem fez).
-- Devolve o que foi afetado, para a administração conferir.
drop function public.redistribuir_processos(uuid, uuid, uuid);
create function public.redistribuir_processos(p_perfil uuid, p_origem uuid, p_destino uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_linha public.processo_area;
  v_proc public.processo;
  v_ret public.retorno_programado;
  v_total integer := 0;
  v_transferidos integer := 0;
  v_cancelados integer := 0;
  v_origem text;
  v_destino text;
  v_nova_origem uuid;
  v_novo_destino uuid;
  v_motivo text;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.papel <> 'admin_entidade' then
    raise exception 'Só a administração da entidade redistribui processos' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if p_origem = p_destino or not exists (
    select 1 from public.area a where a.id = p_origem and a.entidade_id = v_perfil.entidade_id
  ) then
    raise exception 'Área de origem inválida' using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
  perform privado.validar_destinos(v_perfil.entidade_id, array[p_destino]);
  v_origem := privado.caminho_area(p_origem);
  v_destino := privado.caminho_area(p_destino);

  for v_linha in
    select pa.* from public.processo_area pa
    join public.processo p on p.id = pa.processo_id
    where pa.area_id = p_origem and pa.aberta and p.concluido_em is null
    order by p.nup
    for update of pa
  loop
    select * into v_proc from public.processo where id = v_linha.processo_id for update;
    perform privado.abrir_na_area(v_proc, p_destino, v_linha.papel);
    update public.processo_area set aberta = false, fechada_em = now()
    where processo_id = v_proc.id and area_id = p_origem;
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'redistribuido', jsonb_build_object(
      'origem', v_origem, 'destino', v_destino, 'papel', v_linha.papel));
    v_total := v_total + 1;
  end loop;

  -- Retornos da área de origem, já com a área nova no lugar dela, em duas etapas (o resultado
  -- não depende da ordem em que os retornos foram criados):
  -- 1) cancela, com registro, os que virariam autocobrança (a área esperando por si mesma);
  -- 2) entre os que restam, um a um: cancela, com registro, o que daria ao destino um segundo
  --    retorno no mesmo processo ou fecharia um ciclo (a área que deve devolver passaria a
  --    esperar, pela cadeia de retornos, a própria área que cobra). Os demais passam para a área nova.
  for v_ret in
    update public.retorno_programado r set situacao = 'cancelado', encerrado_em = now()
    where r.situacao = 'pendente' and r.entidade_id = v_perfil.entidade_id
      and ((r.area_origem_id = p_origem and r.area_destino_id = p_destino)
        or (r.area_destino_id = p_origem and r.area_origem_id = p_destino))
    returning r.*
  loop
    perform privado.registrar_andamento(v_perfil, v_ret.processo_id, 'retorno_cancelado', jsonb_build_object(
      'destino', privado.caminho_area(v_ret.area_destino_id), 'origem', privado.caminho_area(v_ret.area_origem_id),
      'data', v_ret.data, 'motivo', 'redistribuicao', 'de', v_origem, 'para', v_destino));
    v_cancelados := v_cancelados + 1;
  end loop;

  for v_ret in
    select r.* from public.retorno_programado r
    where r.situacao = 'pendente' and r.entidade_id = v_perfil.entidade_id
      and p_origem in (r.area_origem_id, r.area_destino_id)
    order by r.processo_id, r.criado_em, r.id
    for update
  loop
    v_nova_origem := case when v_ret.area_origem_id = p_origem then p_destino else v_ret.area_origem_id end;
    v_novo_destino := case when v_ret.area_destino_id = p_origem then p_destino else v_ret.area_destino_id end;
    v_motivo := null;
    if v_novo_destino <> v_ret.area_destino_id and exists (
      select 1 from public.retorno_programado o
      where o.processo_id = v_ret.processo_id and o.situacao = 'pendente' and o.id <> v_ret.id
        and (case when o.area_destino_id = p_origem then p_destino else o.area_destino_id end) = v_novo_destino
    ) then
      v_motivo := 'redistribuicao';
    elsif exists (
      with recursive arestas as (
        select case when o.area_origem_id = p_origem then p_destino else o.area_origem_id end as origem,
               case when o.area_destino_id = p_origem then p_destino else o.area_destino_id end as destino
        from public.retorno_programado o
        where o.processo_id = v_ret.processo_id and o.situacao = 'pendente' and o.id <> v_ret.id
      ), espera (area) as (
        select v_novo_destino
        union
        select a.destino from arestas a join espera e on a.origem = e.area
      )
      select 1 from espera where area = v_nova_origem
    ) then
      v_motivo := 'redistribuicao_ciclo';
    end if;

    if v_motivo is not null then
      update public.retorno_programado set situacao = 'cancelado', encerrado_em = now() where id = v_ret.id;
      perform privado.registrar_andamento(v_perfil, v_ret.processo_id, 'retorno_cancelado', jsonb_build_object(
        'destino', privado.caminho_area(v_ret.area_destino_id), 'origem', privado.caminho_area(v_ret.area_origem_id),
        'data', v_ret.data, 'motivo', v_motivo, 'de', v_origem, 'para', v_destino));
      v_cancelados := v_cancelados + 1;
    else
      update public.retorno_programado set area_origem_id = v_nova_origem, area_destino_id = v_novo_destino
      where id = v_ret.id;
      perform privado.registrar_andamento(v_perfil, v_ret.processo_id, 'retorno_redistribuido', jsonb_build_object(
        'papel', case when v_ret.area_destino_id = p_origem then 'destino' else 'origem' end,
        'de', v_origem, 'para', v_destino,
        'outra', privado.caminho_area(case when v_ret.area_destino_id = p_origem then v_ret.area_origem_id else v_ret.area_destino_id end),
        'data', v_ret.data));
      v_transferidos := v_transferidos + 1;
    end if;
  end loop;
  return jsonb_build_object('processos', v_total, 'retornos_transferidos', v_transferidos, 'retornos_cancelados', v_cancelados);
end $$;

-- ---------------------------------------------------------------- privilégios das funções

revoke all on function public.receber(uuid, uuid) from public, anon;
revoke all on function public.pessoas_da_area(uuid) from public, anon;
revoke all on function public.atribuir(uuid, uuid, uuid) from public, anon;
revoke all on function public.tramitar(uuid, uuid, uuid[], text, boolean, date) from public, anon;
revoke all on function public.prorrogar_retorno(uuid, uuid, date) from public, anon;
revoke all on function public.cancelar_retorno(uuid, uuid) from public, anon;
revoke all on function public.reabrir(uuid, uuid) from public, anon;
revoke all on function public.responder(uuid, uuid, text, uuid, integer, text) from public, anon;
revoke all on function public.minutas(uuid, uuid) from public, anon;
revoke all on function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text, uuid, integer) from public, anon;
revoke all on function public.excluir_rascunho(uuid, uuid, integer) from public, anon;
revoke all on function public.finalizar_despacho(uuid, uuid, text, uuid, integer) from public, anon;
revoke all on function public.ler_documento(uuid, uuid, uuid) from public, anon;
revoke all on function public.redistribuir_processos(uuid, uuid, uuid) from public, anon;
grant execute on function public.receber(uuid, uuid) to authenticated;
grant execute on function public.pessoas_da_area(uuid) to authenticated;
grant execute on function public.atribuir(uuid, uuid, uuid) to authenticated;
grant execute on function public.tramitar(uuid, uuid, uuid[], text, boolean, date) to authenticated;
grant execute on function public.prorrogar_retorno(uuid, uuid, date) to authenticated;
grant execute on function public.cancelar_retorno(uuid, uuid) to authenticated;
grant execute on function public.reabrir(uuid, uuid) to authenticated;
grant execute on function public.responder(uuid, uuid, text, uuid, integer, text) to authenticated;
grant execute on function public.minutas(uuid, uuid) to authenticated;
grant execute on function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text, uuid, integer) to authenticated;
grant execute on function public.excluir_rascunho(uuid, uuid, integer) to authenticated;
grant execute on function public.finalizar_despacho(uuid, uuid, text, uuid, integer) to authenticated;
grant execute on function public.ler_documento(uuid, uuid, uuid) to authenticated;
grant execute on function public.redistribuir_processos(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- leitura de apoio

-- Controle de Processos: o que está aberto em cada área, com recebimento, atribuição e o retorno
-- programado que a área deve. security_invoker: cada um vê só o que o RLS lhe mostra.
create view public.vw_controle with (security_invoker = true) as
select
  pa.processo_id as id,
  pa.entidade_id,
  pa.area_id,
  pa.papel,
  pa.origem,
  pa.aberta_em,
  pa.recebida_em,
  pa.atribuida_a,
  pa.atribuida_nome,
  p.nup,
  p.tipo,
  p.assunto,
  p.numero_documento,
  o.sigla as orgao_sigla,
  p.prazo,
  r.data as retorno_data,
  vo.caminho as retorno_origem
from public.processo_area pa
join public.processo p on p.id = pa.processo_id
join public.orgao_externo o on o.id = p.orgao_id
left join public.retorno_programado r
  on r.processo_id = pa.processo_id and r.area_destino_id = pa.area_id and r.situacao = 'pendente'
left join public.vw_area vo on vo.id = r.area_origem_id
where pa.aberta;
comment on view public.vw_controle is 'Controle de Processos por área (aberto, Recebidos/Gerados, recebimento, atribuição, retorno devido).';

-- Retornos programados pendentes (quadros "Para devolver" e "Aguardando retorno").
create view public.vw_retorno with (security_invoker = true) as
select
  r.id,
  r.entidade_id,
  r.processo_id,
  p.nup,
  p.assunto,
  r.area_origem_id,
  vo.caminho as origem_caminho,
  r.area_destino_id,
  vd.caminho as destino_caminho,
  r.data,
  r.criado_em
from public.retorno_programado r
join public.processo p on p.id = r.processo_id
join public.vw_area vo on vo.id = r.area_origem_id
join public.vw_area vd on vd.id = r.area_destino_id
where r.situacao = 'pendente';
comment on view public.vw_retorno is 'Retornos programados pendentes, com os caminhos das áreas.';

revoke all on table public.vw_controle, public.vw_retorno from anon, authenticated;
grant select on table public.vw_controle, public.vw_retorno to authenticated;
