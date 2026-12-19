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

create type public.situacao_retorno as enum ('pendente', 'devolvido', 'cancelado');

-- ---------------------------------------------------------------- processo_area: recebimento, origem, atribuição

alter table public.processo_area
  add column origem         text not null default 'recebido' check (origem in ('gerado', 'recebido')),
  add column recebida_em    timestamptz,
  add column recebida_por   uuid references auth.users (id),
  add column atribuida_a    uuid references auth.users (id),
  add column atribuida_nome text,
  add column atribuida_em   timestamptz;

-- Dados existentes: ninguém fica em vermelho; a área que autuou passa a ser "gerado".
update public.processo_area set recebida_em = aberta_em;
update public.processo_area pa set origem = 'gerado'
where exists (
  select 1 from public.andamento a
  where a.processo_id = pa.processo_id and a.acao = 'autuado' and a.area_id = pa.area_id
);

alter table public.processo_area
  add constraint processo_area_atribuicao_aberta check (aberta or atribuida_a is null),
  add constraint processo_area_atribuicao_completa check (
    (atribuida_a is null) = (atribuida_nome is null) and (atribuida_a is null) = (atribuida_em is null)
  );

comment on column public.processo_area.origem is 'Gerado (a área autuou) ou recebido: as duas colunas do Controle de Processos.';
comment on column public.processo_area.recebida_em is 'Nulo = não visualizado na área (vermelho). Preenchido quando alguém da área abre o processo.';
comment on column public.processo_area.atribuida_a is 'Pessoa da área responsável. Não impede os colegas de agir; cai quando o processo sai da área.';

-- Ao fechar, a atribuição cai. Ao reabrir (chegou de novo), volta a ser não visualizado.
create function privado.ajusta_linha_area() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.aberta and not new.aberta then
    new.atribuida_a := null;
    new.atribuida_nome := null;
    new.atribuida_em := null;
  elsif not old.aberta and new.aberta then
    new.recebida_em := null;
    new.recebida_por := null;
  end if;
  return new;
end $$;
create trigger processo_area_ajusta before update on public.processo_area
  for each row execute function privado.ajusta_linha_area();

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

create policy retorno_ler on public.retorno_programado for select to authenticated
  using (exists (select 1 from public.processo p where p.id = processo_id));
-- Rascunho: só a área autora (e o processo precisa ser visível).
create policy rascunho_ler on public.rascunho for select to authenticated
  using (area_id in (select privado.areas_do_usuario())
         and exists (select 1 from public.processo p where p.id = processo_id));

revoke all on table public.retorno_programado, public.rascunho from anon, authenticated;
grant select on table public.retorno_programado, public.rascunho to authenticated;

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

  -- Devolução: o retorno é cumprido e o processo chega (em vermelho) a quem pediu.
  update public.retorno_programado set situacao = 'devolvido', encerrado_em = now()
  where processo_id = v_proc.id and area_destino_id = v_perfil.area_id and situacao = 'pendente'
    and area_origem_id = any (v_devolver);
  foreach v_area in array v_devolver loop
    if (privado.linha_aberta(v_proc.id, v_area)).processo_id is null then
      perform privado.abrir_na_area(v_proc, v_area, 'providencias');
    else
      update public.processo_area set recebida_em = null, recebida_por = null, papel = 'providencias'
      where processo_id = v_proc.id and area_id = v_area;
    end if;
  end loop;

  foreach v_area in array v_novos loop
    perform privado.abrir_na_area(v_proc, v_area, 'providencias');
    if p_retorno is not null then
      insert into public.retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data, criado_por)
      values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, v_area, p_retorno, v_perfil.user_id)
      on conflict (processo_id, area_destino_id) where situacao = 'pendente'
        do update set data = excluded.data, area_origem_id = excluded.area_origem_id;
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

-- Resposta institucional: só a diretoria da unidade do processo, com ele aberto para providências.
-- Numera o ofício, fecha todas as áreas, encerra os retornos pendentes e conclui.
-- p_rascunho: minuta de resposta da diretoria que vira o ofício (é retirada dos rascunhos).
-- Não envia nada para fora do Liame.
create function public.responder(p_perfil uuid, p_processo uuid, p_texto text, p_rascunho uuid default null) returns uuid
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

  select o.sigla into v_orgao from public.orgao_externo o where o.id = v_proc.orgao_id;
  select u.sigla into v_unidade from public.unidade u where u.id = v_proc.unidade_id;
  select e.sigla into v_entidade from public.entidade e where e.id = v_proc.entidade_id;
  v_numero := privado.proximo_numero(v_proc.entidade_id, 'oficio_resposta', extract(year from v_hoje)::integer);

  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por)
  values (v_proc.entidade_id, v_proc.id, 'oficio_resposta',
          format('Ofício nº %s/%s · %s/%s', lpad(v_numero::text, greatest(3, char_length(v_numero::text)), '0'), extract(year from v_hoje)::integer, v_entidade, v_unidade),
          v_perfil.area_id, privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao, btrim(p_texto), v_perfil.user_id)
  returning id into v_doc;

  if p_rascunho is not null then
    delete from public.rascunho
    where id = p_rascunho and processo_id = v_proc.id and area_id = v_perfil.area_id and tipo = 'oficio_resposta';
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

-- Salva (cria ou atualiza) a minuta da área: um despacho e um ofício de resposta por processo.
-- Não entra no histórico: ainda não faz parte dos autos.
create function public.salvar_rascunho(p_perfil uuid, p_processo uuid, p_tipo public.documento_tipo, p_texto text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_id uuid;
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
  insert into public.rascunho (entidade_id, processo_id, area_id, tipo, texto, autor_nome, criado_por, atualizado_por)
  values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, p_tipo, btrim(p_texto), v_perfil.nome_exibicao, v_perfil.user_id, v_perfil.user_id)
  on conflict (processo_id, area_id, tipo) do update
    set texto = excluded.texto, autor_nome = excluded.autor_nome,
        atualizado_por = excluded.atualizado_por, atualizado_em = now()
  returning id into v_id;
  return v_id;
end $$;

-- Excluir a minuta: só a área autora; a exclusão fica no histórico (sem o texto).
create function public.excluir_rascunho(p_perfil uuid, p_rascunho uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_rasc public.rascunho;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_rasc from public.rascunho where id = p_rascunho;
  if v_rasc.id is null or v_rasc.area_id is distinct from v_perfil.area_id then
    raise exception 'Rascunho não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  v_proc := privado.processo_para_agir(v_perfil, v_rasc.processo_id);
  delete from public.rascunho where id = v_rasc.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'rascunho_excluido', jsonb_build_object('tipo', v_rasc.tipo));
end $$;

-- Finalizar a minuta de despacho: vira documento imutável (mesmas regras do despacho).
-- A minuta de resposta é finalizada por responder.
create function public.finalizar_rascunho(p_perfil uuid, p_rascunho uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_rasc public.rascunho;
  v_doc uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_rasc from public.rascunho where id = p_rascunho for update;
  if v_rasc.id is null or v_rasc.area_id is distinct from v_perfil.area_id then
    raise exception 'Rascunho não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_rasc.tipo <> 'despacho' then
    raise exception 'A minuta de resposta é finalizada ao responder ao órgão' using errcode = 'check_violation', hint = 'tipo_invalido';
  end if;
  v_doc := public.despachar(p_perfil, v_rasc.processo_id, v_rasc.texto);
  delete from public.rascunho where id = v_rasc.id;
  return v_doc;
end $$;

-- ---------------------------------------------------------------- leitura do conteúdo

-- Como na Fase 2 (acesso registrado), e só para quem está numa área por onde o processo passou
-- (decisão a: como o processo restrito do SEI). Os demais veem só os metadados.
create or replace function public.ler_documento(p_processo uuid, p_documento uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_doc public.documento;
  v_proc public.processo;
begin
  if (select auth.uid()) is null then
    raise exception 'Sessão expirada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  select * into v_doc from public.documento where id = p_documento and processo_id = p_processo;
  select * into v_proc from public.processo where id = v_doc.processo_id;
  if v_doc.id is null or not privado.pode_ver_processo(v_proc.entidade_id, v_proc.unidade_id, v_proc.id) then
    raise exception 'Documento não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if not exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.area_id in (select privado.areas_do_usuario())
  ) then
    raise exception 'Conteúdo restrito às áreas por onde o processo passou'
      using errcode = 'insufficient_privilege', hint = 'conteudo_restrito';
  end if;
  insert into public.acesso_documento (entidade_id, documento_id, user_id)
  values (v_doc.entidade_id, v_doc.id, (select auth.uid()));
  return v_doc.texto;
end $$;

-- ---------------------------------------------------------------- reorganização

-- Como na Fase 2, levando junto os retornos programados da área de origem.
create or replace function public.redistribuir_processos(p_perfil uuid, p_origem uuid, p_destino uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_linha public.processo_area;
  v_proc public.processo;
  v_total integer := 0;
  v_origem text;
  v_destino text;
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

  -- Retornos: quem devia devolver passa a ser o destino; quem esperava também.
  -- Se o destino já tem retorno pendente no processo, ou ficaria esperando por si mesmo, cancela.
  update public.retorno_programado r set situacao = 'cancelado', encerrado_em = now()
  where r.situacao = 'pendente' and r.entidade_id = v_perfil.entidade_id and (
    (r.area_destino_id = p_origem and (r.area_origem_id = p_destino or exists (
      select 1 from public.retorno_programado o
      where o.processo_id = r.processo_id and o.area_destino_id = p_destino and o.situacao = 'pendente')))
    or (r.area_origem_id = p_origem and r.area_destino_id = p_destino));
  update public.retorno_programado set area_destino_id = p_destino
  where situacao = 'pendente' and entidade_id = v_perfil.entidade_id and area_destino_id = p_origem;
  update public.retorno_programado set area_origem_id = p_destino
  where situacao = 'pendente' and entidade_id = v_perfil.entidade_id and area_origem_id = p_origem;
  return v_total;
end $$;

-- ---------------------------------------------------------------- privilégios das funções

revoke all on function public.receber(uuid, uuid) from public, anon;
revoke all on function public.pessoas_da_area(uuid) from public, anon;
revoke all on function public.atribuir(uuid, uuid, uuid) from public, anon;
revoke all on function public.tramitar(uuid, uuid, uuid[], text, boolean, date) from public, anon;
revoke all on function public.prorrogar_retorno(uuid, uuid, date) from public, anon;
revoke all on function public.cancelar_retorno(uuid, uuid) from public, anon;
revoke all on function public.reabrir(uuid, uuid) from public, anon;
revoke all on function public.responder(uuid, uuid, text, uuid) from public, anon;
revoke all on function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text) from public, anon;
revoke all on function public.excluir_rascunho(uuid, uuid) from public, anon;
revoke all on function public.finalizar_rascunho(uuid, uuid) from public, anon;
grant execute on function public.receber(uuid, uuid) to authenticated;
grant execute on function public.pessoas_da_area(uuid) to authenticated;
grant execute on function public.atribuir(uuid, uuid, uuid) to authenticated;
grant execute on function public.tramitar(uuid, uuid, uuid[], text, boolean, date) to authenticated;
grant execute on function public.prorrogar_retorno(uuid, uuid, date) to authenticated;
grant execute on function public.cancelar_retorno(uuid, uuid) to authenticated;
grant execute on function public.reabrir(uuid, uuid) to authenticated;
grant execute on function public.responder(uuid, uuid, text, uuid) to authenticated;
grant execute on function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text) to authenticated;
grant execute on function public.excluir_rascunho(uuid, uuid) to authenticated;
grant execute on function public.finalizar_rascunho(uuid, uuid) to authenticated;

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
