-- Fase 2 · Tramitação: processo, áreas com o processo aberto, documentos, andamento (histórico),
-- feriados, prazo corrido/útil e registro de acesso a documentos.
--
-- Regras:
-- - Leitura pelo RLS; TODA escrita de processo, documento e andamento passa pelas funções
--   (RPC) desta migração, que validam o perfil atuante e gravam o andamento na mesma transação.
-- - Documento, andamento e acesso_documento nunca são alterados nem apagados (trigger + sem grant).
-- - Nada sai do Liame: "responder" registra a resposta e conclui; o envio segue pelo canal oficial.

-- ---------------------------------------------------------------- tipos

create type public.prazo_tipo as enum ('corridos', 'uteis', 'data_fixa');
create type public.papel_processo as enum ('providencias', 'conhecimento');
create type public.documento_tipo as enum ('oficio_recebido', 'despacho', 'oficio_resposta');
create type public.ator_andamento as enum ('usuario', 'ia', 'monitor');
create type public.acao_andamento as enum (
  'autuado',             -- processo criado a partir do documento recebido
  'encaminhado',         -- áreas iniciais (providências e conhecimento)
  'tramitado',           -- enviado para outras áreas
  'despacho',            -- despacho/anotação registrado
  'ciencia',             -- área de conhecimento registrou ciência
  'concluido_area',      -- área concluiu sua parte
  'devolvido_diretoria', -- sem providências abertas: volta para a diretoria da unidade
  'respondido',          -- resposta ao órgão registrada; processo concluído
  'redistribuido'        -- admin moveu os processos de uma área para outra (reorganização da estrutura)
);

-- ---------------------------------------------------------------- tabelas

create table public.feriado (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid references public.entidade (id), -- null = feriado nacional (só por migração)
  data        date not null,
  descricao   text not null check (char_length(btrim(descricao)) between 2 and 120),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now()
);
create unique index feriado_unico on public.feriado (coalesce(entidade_id, '00000000-0000-0000-0000-000000000000'::uuid), data);
comment on table public.feriado is 'Dias não úteis para o prazo em dias úteis. Nacional (entidade nula) ou da entidade (estadual, municipal, ponto facultativo).';

create table public.processo (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null references public.entidade (id),
  nup              text not null check (nup ~ '^LIA-[0-9]{4}\.[0-9]{6}$'),
  tipo             text not null check (char_length(btrim(tipo)) between 3 and 80),
  assunto          text not null check (char_length(btrim(assunto)) between 3 and 200),
  objeto           text check (char_length(objeto) <= 2000),
  numero_documento text check (char_length(btrim(numero_documento)) between 1 and 80),
  orgao_id         uuid not null,
  unidade_id       uuid not null,
  recebido_em      date not null,
  prazo            date not null,
  prazo_tipo       public.prazo_tipo not null,
  prazo_dias       integer check (prazo_dias between 1 and 365),
  risco            text check (char_length(risco) <= 500),
  concluido_em     date,
  criado_em        timestamptz not null default now(),
  criado_por       uuid references auth.users (id),
  unique (entidade_id, nup),
  unique (id, entidade_id),
  foreign key (orgao_id, entidade_id) references public.orgao_externo (id, entidade_id),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  check ((prazo_tipo = 'data_fixa') = (prazo_dias is null)),
  check (prazo >= recebido_em),
  check (concluido_em is null or concluido_em >= recebido_em)
);
comment on table public.processo is 'Demanda autuada (NUP LIA-AAAA.NNNNNN por entidade e ano). Escrita só pelas funções de tramitação.';

create table public.processo_area (
  processo_id uuid not null,
  entidade_id uuid not null,
  area_id     uuid not null,
  papel       public.papel_processo not null,
  aberta      boolean not null default true,
  aberta_em   timestamptz not null default now(),
  fechada_em  timestamptz,
  primary key (processo_id, area_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  check (aberta = (fechada_em is null))
);
comment on table public.processo_area is '"Com quem está": áreas com o processo aberto (providências ou conhecimento). Linhas fechadas ficam como histórico de participação.';
create index processo_area_area on public.processo_area (area_id) where aberta;

create table public.documento (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null,
  processo_id    uuid not null,
  tipo           public.documento_tipo not null,
  titulo         text not null check (char_length(btrim(titulo)) between 2 and 200),
  autor_area_id  uuid,
  autor_orgao_id uuid,
  autor_caminho  text not null, -- retrato do autor na data (ex.: HMTJ/HEAL/DIR ou SES/GEMOD)
  autor_nome     text,
  storage_path   text,          -- arquivo original (Fase 3)
  texto          text not null check (char_length(texto) between 1 and 100000),
  criado_em      timestamptz not null default now(),
  ordem          bigint generated always as identity, -- desempate dentro da mesma transação
  criado_por     uuid references auth.users (id),
  unique (id, entidade_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (autor_area_id, entidade_id) references public.area (id, entidade_id),
  foreign key (autor_orgao_id, entidade_id) references public.orgao_externo (id, entidade_id),
  check (num_nonnulls(autor_area_id, autor_orgao_id) <= 1)
);
comment on table public.documento is 'Documento do processo. Nunca alterado nem apagado: só se acrescenta.';
create index documento_processo on public.documento (processo_id, criado_em);

create table public.andamento (
  id           uuid primary key default gen_random_uuid(),
  entidade_id  uuid not null,
  processo_id  uuid not null,
  ator         public.ator_andamento not null,
  user_id      uuid references auth.users (id),
  area_id      uuid,
  ator_rotulo  text not null, -- retrato: caminho da área, sigla da entidade, "Liame (IA)" ou "LIAME/MONITOR"
  usuario_nome text,
  acao         public.acao_andamento not null,
  detalhe      jsonb not null default '{}'::jsonb,
  criado_em    timestamptz not null default now(),
  -- Desempate da ordem: várias linhas da mesma transação têm o mesmo criado_em (now()).
  ordem        bigint generated always as identity,
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  check (ator <> 'ia' or ator_rotulo = 'Liame (IA)')
);
comment on table public.andamento is 'Histórico do processo. Nunca alterado nem apagado. Ações da IA aparecem como "Liame (IA)".';
create index andamento_processo on public.andamento (processo_id, criado_em, ordem);

create table public.acesso_documento (
  id           uuid primary key default gen_random_uuid(),
  entidade_id  uuid not null,
  documento_id uuid not null,
  user_id      uuid not null references auth.users (id),
  criado_em    timestamptz not null default now(),
  foreign key (documento_id, entidade_id) references public.documento (id, entidade_id)
);
comment on table public.acesso_documento is 'Registro de acesso a documentos (LGPD): quem abriu qual documento e quando.';
create index acesso_documento_doc on public.acesso_documento (documento_id, criado_em);

-- Numeração por entidade, tipo e ano (NUP do processo e número do ofício de resposta).
create table privado.sequencia (
  entidade_id uuid not null references public.entidade (id),
  tipo        text not null check (tipo in ('processo', 'oficio_resposta')),
  ano         integer not null,
  ultimo      integer not null,
  primary key (entidade_id, tipo, ano)
);

-- ---------------------------------------------------------------- integridade

create trigger feriado_entidade_fixa before update on public.feriado
  for each row execute function privado.impede_troca_de_entidade();
create trigger processo_entidade_fixa before update on public.processo
  for each row execute function privado.impede_troca_de_entidade();
create trigger processo_area_entidade_fixa before update on public.processo_area
  for each row execute function privado.impede_troca_de_entidade();

create function privado.impede_alteracao() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% não pode ser alterado nem apagado: o histórico só é complementado', tg_table_name
    using errcode = 'insufficient_privilege', hint = 'historico_imutavel';
end $$;

create trigger documento_imutavel before update or delete on public.documento
  for each row execute function privado.impede_alteracao();
create trigger andamento_imutavel before update or delete on public.andamento
  for each row execute function privado.impede_alteracao();
create trigger acesso_documento_imutavel before update or delete on public.acesso_documento
  for each row execute function privado.impede_alteracao();
create trigger documento_sem_truncate before truncate on public.documento
  for each statement execute function privado.impede_alteracao();
create trigger andamento_sem_truncate before truncate on public.andamento
  for each statement execute function privado.impede_alteracao();
create trigger acesso_documento_sem_truncate before truncate on public.acesso_documento
  for each statement execute function privado.impede_alteracao();

-- Área com providências em aberto não é desativada; unidade com processos em aberto também não.
-- (Substitui as validações da Fase 1, acrescentando os processos.)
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
    -- Processos autuados na unidade e processos de outras unidades com providências abertas
    -- nas áreas dela (tramitados para cá): nenhum pode ficar numa unidade indisponível.
    if exists (select 1 from public.processo p where p.unidade_id = new.id and p.concluido_em is null)
       or exists (
         select 1 from public.processo_area pa
         join public.area a on a.id = pa.area_id
         where a.unidade_id = new.id and pa.aberta and pa.papel = 'providencias'
       ) then
      raise exception 'Há processos em aberto nesta unidade ou nas suas áreas: conclua-os ou redistribua-os antes de desativá-la'
        using errcode = 'check_violation', hint = 'unidade_com_processos';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- prazo

create function privado.hoje() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

create function public.dia_util(p_entidade uuid, p_data date) returns boolean
language sql stable set search_path = '' as $$
  select extract(isodow from p_data) < 6
     and not exists (
       select 1 from public.feriado f
       where f.data = p_data and f.ativo and (f.entidade_id is null or f.entidade_id = p_entidade)
     )
$$;

-- Corridos: recebimento + N dias; se cair em dia não útil, vai para o próximo dia útil.
-- Úteis: conta N dias úteis a partir do dia seguinte ao recebimento.
create function public.calcular_prazo(p_entidade uuid, p_inicio date, p_dias integer, p_tipo public.prazo_tipo)
returns date
language plpgsql stable set search_path = '' as $$
declare
  v_data date := p_inicio;
  v_contados integer := 0;
begin
  if p_tipo = 'data_fixa' or p_dias is null or p_dias < 1 or p_dias > 365 then
    raise exception 'Prazo em dias deve estar entre 1 e 365' using errcode = 'check_violation', hint = 'prazo_invalido';
  end if;
  if p_tipo = 'corridos' then
    v_data := p_inicio + p_dias;
    while not public.dia_util(p_entidade, v_data) loop
      v_data := v_data + 1;
    end loop;
  else
    while v_contados < p_dias loop
      v_data := v_data + 1;
      if public.dia_util(p_entidade, v_data) then
        v_contados := v_contados + 1;
      end if;
    end loop;
  end if;
  return v_data;
end $$;

-- ---------------------------------------------------------------- visibilidade

-- O que um perfil enxerga de um processo:
-- admin da entidade: tudo; diretor: a sua unidade (sem unidade = toda a entidade);
-- diretor/área: processos em que a sua área participa ou participou; monitor: unidades que acompanha.
create function privado.perfil_ve_processo(p_perfil uuid, p_entidade uuid, p_unidade uuid, p_processo uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfil pf
    where pf.id = p_perfil and pf.ativo and pf.entidade_id = p_entidade
      and (
        pf.papel = 'admin_entidade'
        or (pf.papel = 'diretor' and (pf.unidade_id is null or pf.unidade_id = p_unidade))
        or (pf.papel in ('diretor', 'area') and pf.area_id is not null and exists (
              select 1 from public.processo_area pa where pa.processo_id = p_processo and pa.area_id = pf.area_id))
        or (pf.papel = 'monitor_liame' and exists (
              select 1 from public.monitor_unidade mu where mu.perfil_id = pf.id and mu.unidade_id = p_unidade))
      )
  )
$$;

create function privado.pode_ver_processo(p_entidade uuid, p_unidade uuid, p_processo uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfil pf
    where pf.user_id = (select auth.uid()) and pf.ativo and pf.entidade_id = p_entidade
      and privado.perfil_ve_processo(pf.id, p_entidade, p_unidade, p_processo)
  )
$$;

revoke all on function privado.perfil_ve_processo(uuid, uuid, uuid, uuid) from public;
revoke all on function privado.pode_ver_processo(uuid, uuid, uuid) from public;
grant execute on function privado.pode_ver_processo(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- RLS

alter table public.feriado          enable row level security;
alter table public.processo         enable row level security;
alter table public.processo_area    enable row level security;
alter table public.documento        enable row level security;
alter table public.andamento        enable row level security;
alter table public.acesso_documento enable row level security;
alter table privado.sequencia       enable row level security;

create policy feriado_ler on public.feriado for select to authenticated
  using (entidade_id is null or entidade_id in (select privado.entidades_do_usuario()));
create policy feriado_admin_cria on public.feriado for insert to authenticated
  with check (entidade_id is not null and privado.tem_papel(entidade_id, '{admin_entidade}'));
create policy feriado_admin_altera on public.feriado for update to authenticated
  using (entidade_id is not null and privado.tem_papel(entidade_id, '{admin_entidade}'))
  with check (entidade_id is not null and privado.tem_papel(entidade_id, '{admin_entidade}'));

create policy processo_ler on public.processo for select to authenticated
  using (privado.pode_ver_processo(entidade_id, unidade_id, id));

-- Tabelas filhas: visíveis se o processo é visível (o RLS do processo vale dentro do exists).
create policy processo_area_ler on public.processo_area for select to authenticated
  using (exists (select 1 from public.processo p where p.id = processo_id));
create policy documento_ler on public.documento for select to authenticated
  using (exists (select 1 from public.processo p where p.id = processo_id));
create policy andamento_ler on public.andamento for select to authenticated
  using (exists (select 1 from public.processo p where p.id = processo_id));

-- Acesso a documento: a própria pessoa e o admin da entidade leem.
create policy acesso_documento_ler on public.acesso_documento for select to authenticated
  using (user_id = (select auth.uid()) or privado.tem_papel(entidade_id, '{admin_entidade}'));

revoke all on table
  public.feriado, public.processo, public.processo_area, public.documento,
  public.andamento, public.acesso_documento
from anon, authenticated;
revoke all on table privado.sequencia from public, anon, authenticated;

grant select, insert, update on table public.feriado to authenticated;
grant select on table
  public.processo, public.processo_area, public.andamento, public.acesso_documento
to authenticated;
-- Documento: leitura direta só dos metadados. O texto sai apenas por public.ler_documento,
-- que registra o acesso na mesma transação (LGPD): não há leitura de conteúdo sem registro.
grant select (id, entidade_id, processo_id, tipo, titulo, autor_area_id, autor_orgao_id,
              autor_caminho, autor_nome, storage_path, criado_em, criado_por, ordem)
  on table public.documento to authenticated;

revoke all on function public.dia_util(uuid, date) from public, anon;
revoke all on function public.calcular_prazo(uuid, date, integer, public.prazo_tipo) from public, anon;
grant execute on function public.dia_util(uuid, date) to authenticated;
grant execute on function public.calcular_prazo(uuid, date, integer, public.prazo_tipo) to authenticated;

-- ---------------------------------------------------------------- apoio às funções de escrita

-- Perfil com que o usuário age: precisa ser dele e estar ativo.
create function privado.perfil_atuante(p_perfil uuid) returns public.perfil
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
  return v;
end $$;

-- Rótulo do ator no andamento: caminho da área, ou sigla da entidade para perfis sem área.
create function privado.rotulo_perfil(p public.perfil) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select va.caminho from public.vw_area va where va.id = p.area_id),
    (select e.sigla from public.entidade e where e.id = p.entidade_id)
  )
$$;

create function privado.caminho_area(p_area uuid) returns text
language sql stable security definer set search_path = '' as $$
  select va.caminho from public.vw_area va where va.id = p_area
$$;

-- Processo para escrita: trava a linha, confere visibilidade pelo perfil e se ainda está em aberto.
create function privado.processo_para_agir(p_perfil public.perfil, p_processo uuid) returns public.processo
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
  return v;
end $$;

-- Pode comandar (tramitar, responder): admin, diretor da unidade (ou da entidade) ou área com providências abertas.
create function privado.pode_comandar(p_perfil public.perfil, p_processo public.processo) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_perfil.papel = 'admin_entidade'
      or (p_perfil.papel = 'diretor' and (p_perfil.unidade_id is null or p_perfil.unidade_id = p_processo.unidade_id))
      or exists (
        select 1 from public.processo_area pa
        where pa.processo_id = p_processo.id and pa.area_id = p_perfil.area_id
          and pa.aberta and pa.papel = 'providencias'
      )
$$;

create function privado.diretoria_da_unidade(p_unidade uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select a.id from public.area a where a.unidade_id = p_unidade and a.e_diretoria and a.ativa
$$;

create function privado.proximo_numero(p_entidade uuid, p_tipo text, p_ano integer) returns integer
language sql security definer set search_path = '' as $$
  insert into privado.sequencia as s (entidade_id, tipo, ano, ultimo) values (p_entidade, p_tipo, p_ano, 1)
  on conflict (entidade_id, tipo, ano) do update set ultimo = s.ultimo + 1
  returning ultimo
$$;

create function privado.registrar_andamento(
  p_perfil public.perfil, p_processo uuid, p_acao public.acao_andamento, p_detalhe jsonb
) returns void
language sql security definer set search_path = '' as $$
  insert into public.andamento (entidade_id, processo_id, ator, user_id, area_id, ator_rotulo, usuario_nome, acao, detalhe)
  values (p_perfil.entidade_id, p_processo, 'usuario', p_perfil.user_id, p_perfil.area_id,
          privado.rotulo_perfil(p_perfil), p_perfil.nome_exibicao, p_acao, coalesce(p_detalhe, '{}'::jsonb))
$$;

-- Abre (ou reabre) o processo numa área com o papel informado. Providências prevalece sobre conhecimento.
create function privado.abrir_na_area(p_processo public.processo, p_area uuid, p_papel public.papel_processo)
returns void
language sql security definer set search_path = '' as $$
  insert into public.processo_area (processo_id, entidade_id, area_id, papel)
  values (p_processo.id, p_processo.entidade_id, p_area, p_papel)
  on conflict (processo_id, area_id) do update
    set papel = case
          when public.processo_area.aberta and public.processo_area.papel = 'providencias' then 'providencias'::public.papel_processo
          else excluded.papel end,
        aberta = true,
        aberta_em = case when public.processo_area.aberta then public.processo_area.aberta_em else now() end,
        fechada_em = null
$$;

-- Áreas válidas de destino: ativas, em unidade ativa (ou do nível da entidade), da mesma entidade.
create function privado.validar_destinos(p_entidade uuid, p_areas uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (
    select 1 from unnest(p_areas) as d(id)
    where not exists (
      select 1 from public.area a left join public.unidade u on u.id = a.unidade_id
      where a.id = d.id and a.entidade_id = p_entidade and a.ativa and coalesce(u.ativa, true)
    )
  ) then
    raise exception 'Área de destino inválida ou inativa' using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
end $$;

revoke all on function privado.perfil_atuante(uuid) from public;
revoke all on function privado.rotulo_perfil(public.perfil) from public;
revoke all on function privado.caminho_area(uuid) from public;
revoke all on function privado.processo_para_agir(public.perfil, uuid) from public;
revoke all on function privado.pode_comandar(public.perfil, public.processo) from public;
revoke all on function privado.diretoria_da_unidade(uuid) from public;
revoke all on function privado.proximo_numero(uuid, text, integer) from public;
revoke all on function privado.registrar_andamento(public.perfil, uuid, public.acao_andamento, jsonb) from public;
revoke all on function privado.abrir_na_area(public.processo, uuid, public.papel_processo) from public;
revoke all on function privado.validar_destinos(uuid, uuid[]) from public;

-- ---------------------------------------------------------------- funções de escrita (RPC)

-- Autuar manualmente: cria o processo, o documento recebido, abre nas áreas e registra o andamento.
create function public.autuar(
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
    v_area := privado.diretoria_da_unidade(p_unidade);
    if v_area is null then
      raise exception 'A unidade não tem diretoria ativa' using errcode = 'check_violation', hint = 'unidade_sem_diretoria';
    end if;
    v_providencias := array[v_area];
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
  -- A área que autuou fica registrada como participante (continua vendo o processo).
  if v_perfil.area_id is not null then
    insert into public.processo_area (processo_id, entidade_id, area_id, papel, aberta, fechada_em)
    values (v_proc.id, v_proc.entidade_id, v_perfil.area_id, 'conhecimento', false, now())
    on conflict (processo_id, area_id) do nothing;
  end if;

  perform privado.registrar_andamento(v_perfil, v_proc.id, 'autuado', jsonb_build_object(
    'nup', v_proc.nup, 'orgao', v_orgao.sigla, 'prazo', v_proc.prazo,
    'prazo_tipo', v_proc.prazo_tipo, 'prazo_dias', v_proc.prazo_dias));
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'encaminhado', jsonb_build_object(
    'providencias', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_providencias) x),
    'conhecimento', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_conhecimento) x)));
  return v_proc.id;
end $$;

-- Tramitar para uma ou mais áreas (inclusive de outra unidade), com orientação opcional (vira despacho).
create function public.tramitar(
  p_perfil uuid, p_processo uuid, p_destinos uuid[], p_orientacao text, p_manter_aberto boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_destinos uuid[];
  v_area uuid;
  v_caminhos jsonb;
  v_doc uuid;
  v_aberta_aqui boolean;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if not privado.pode_comandar(v_perfil, v_proc) then
    raise exception 'O processo não está aberto na sua área' using errcode = 'insufficient_privilege', hint = 'nao_aberto_na_area';
  end if;

  v_destinos := array(
    select distinct x from unnest(coalesce(p_destinos, '{}')) as t(x)
    where x is not null and x is distinct from v_perfil.area_id
      and not exists (
        select 1 from public.processo_area pa
        where pa.processo_id = v_proc.id and pa.area_id = x and pa.aberta and pa.papel = 'providencias')
  );
  if cardinality(v_destinos) = 0 then
    raise exception 'Escolha pelo menos uma área que ainda não tenha o processo aberto'
      using errcode = 'check_violation', hint = 'sem_destino';
  end if;
  perform privado.validar_destinos(v_perfil.entidade_id, v_destinos);

  foreach v_area in array v_destinos loop
    perform privado.abrir_na_area(v_proc, v_area, 'providencias');
  end loop;
  select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') into v_caminhos
  from unnest(v_destinos) x;

  select exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.area_id = v_perfil.area_id and pa.aberta
  ) into v_aberta_aqui;
  if v_aberta_aqui and not coalesce(p_manter_aberto, false) then
    update public.processo_area set aberta = false, fechada_em = now()
    where processo_id = v_proc.id and area_id = v_perfil.area_id;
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
    'manteve_aberto', v_aberta_aqui and coalesce(p_manter_aberto, false),
    'documento_id', v_doc));
end $$;

-- Despacho ou anotação: documento do tipo despacho e andamento.
create function public.despachar(p_perfil uuid, p_processo uuid, p_texto text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_doc uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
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

-- Concluir na área (providências) ou registrar ciência (conhecimento).
-- Sem providências abertas, o processo volta para a diretoria da unidade, que responde ao órgão.
create function public.concluir_na_area(p_perfil uuid, p_processo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_linha public.processo_area;
  v_diretoria uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  select * into v_linha from public.processo_area
  where processo_id = v_proc.id and area_id = v_perfil.area_id and aberta;
  if not found then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;

  if v_linha.papel = 'conhecimento' then
    update public.processo_area set aberta = false, fechada_em = now()
    where processo_id = v_proc.id and area_id = v_perfil.area_id;
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'ciencia', '{}'::jsonb);
    return;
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

-- Registrar a resposta ao órgão: documento de resposta numerado, fecha todas as áreas e conclui.
-- Não envia nada para fora do Liame.
create function public.responder(p_perfil uuid, p_processo uuid, p_texto text) returns uuid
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

  update public.processo_area set aberta = false, fechada_em = now()
  where processo_id = v_proc.id and aberta;
  update public.processo set concluido_em = v_hoje where id = v_proc.id;

  perform privado.registrar_andamento(v_perfil, v_proc.id, 'respondido', jsonb_build_object(
    'documento_id', v_doc, 'orgao', v_orgao, 'no_prazo', v_hoje <= v_proc.prazo,
    'atraso_dias', greatest(v_hoje - v_proc.prazo, 0)));
  return v_doc;
end $$;

-- Única forma de ler o texto de um documento: registra o acesso (LGPD) e devolve o conteúdo
-- na mesma transação. Só para quem pode ver o processo; o documento precisa ser do processo.
create function public.ler_documento(p_processo uuid, p_documento uuid) returns text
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
  insert into public.acesso_documento (entidade_id, documento_id, user_id)
  values (v_doc.entidade_id, v_doc.id, (select auth.uid()));
  return v_doc.texto;
end $$;

-- Reorganização da estrutura (ex.: troca de diretoria): o admin move tudo o que está aberto
-- numa área para outra, com andamento em cada processo. Depois a área antiga pode ser desativada.
create function public.redistribuir_processos(p_perfil uuid, p_origem uuid, p_destino uuid) returns integer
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
  return v_total;
end $$;

revoke all on function public.redistribuir_processos(uuid, uuid, uuid) from public, anon;
grant execute on function public.redistribuir_processos(uuid, uuid, uuid) to authenticated;

revoke all on function public.autuar(uuid, uuid, uuid, text, text, text, text, text, date, public.prazo_tipo, integer, date, uuid[], text) from public, anon;
revoke all on function public.tramitar(uuid, uuid, uuid[], text, boolean) from public, anon;
revoke all on function public.despachar(uuid, uuid, text) from public, anon;
revoke all on function public.concluir_na_area(uuid, uuid) from public, anon;
revoke all on function public.responder(uuid, uuid, text) from public, anon;
revoke all on function public.ler_documento(uuid, uuid) from public, anon;
grant execute on function public.autuar(uuid, uuid, uuid, text, text, text, text, text, date, public.prazo_tipo, integer, date, uuid[], text) to authenticated;
grant execute on function public.tramitar(uuid, uuid, uuid[], text, boolean) to authenticated;
grant execute on function public.despachar(uuid, uuid, text) to authenticated;
grant execute on function public.concluir_na_area(uuid, uuid) to authenticated;
grant execute on function public.responder(uuid, uuid, text) to authenticated;
grant execute on function public.ler_documento(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- leitura de apoio

create view public.vw_processo with (security_invoker = true) as
select
  p.id,
  p.entidade_id,
  p.nup,
  p.tipo,
  p.assunto,
  p.objeto,
  p.numero_documento,
  p.orgao_id,
  o.sigla as orgao_sigla,
  p.unidade_id,
  u.sigla as unidade_sigla,
  p.recebido_em,
  p.prazo,
  p.prazo_tipo,
  p.prazo_dias,
  p.risco,
  p.concluido_em,
  p.criado_em,
  coalesce((
    select array_agg(va.caminho order by va.caminho)
    from public.processo_area pa join public.vw_area va on va.id = pa.area_id
    where pa.processo_id = p.id and pa.aberta and pa.papel = 'providencias'
  ), '{}') as providencias,
  coalesce((
    select array_agg(va.caminho order by va.caminho)
    from public.processo_area pa join public.vw_area va on va.id = pa.area_id
    where pa.processo_id = p.id and pa.aberta and pa.papel = 'conhecimento'
  ), '{}') as conhecimento,
  coalesce((
    select array_agg(pa.area_id) from public.processo_area pa where pa.processo_id = p.id and pa.aberta
  ), '{}') as areas_abertas,
  (select max(a.criado_em) from public.andamento a where a.processo_id = p.id and a.ator <> 'monitor')
    as ultima_movimentacao
from public.processo p
join public.orgao_externo o on o.id = p.orgao_id
join public.unidade u on u.id = p.unidade_id;
comment on view public.vw_processo is 'Processo com órgão, unidade, áreas abertas (caminhos) e última movimentação. Respeita o RLS de quem consulta.';

revoke all on table public.vw_processo from anon, authenticated;
grant select on table public.vw_processo to authenticated;

-- Providências abertas por área (contagem no banco, sem depender do limite de linhas da API).
-- security_invoker: cada um conta só o que o RLS de processo_area lhe mostra.
create view public.vw_area_processos with (security_invoker = true) as
select pa.entidade_id, pa.area_id, count(*)::integer as abertos
from public.processo_area pa
where pa.aberta and pa.papel = 'providencias'
group by pa.entidade_id, pa.area_id;

revoke all on table public.vw_area_processos from anon, authenticated;
grant select on table public.vw_area_processos to authenticated;

-- ---------------------------------------------------------------- feriados nacionais

insert into public.feriado (entidade_id, data, descricao) values
  (null, '2026-01-01', 'Confraternização Universal'),
  (null, '2026-04-03', 'Sexta-feira Santa'),
  (null, '2026-04-21', 'Tiradentes'),
  (null, '2026-05-01', 'Dia do Trabalho'),
  (null, '2026-09-07', 'Independência do Brasil'),
  (null, '2026-10-12', 'Nossa Senhora Aparecida'),
  (null, '2026-11-02', 'Finados'),
  (null, '2026-11-15', 'Proclamação da República'),
  (null, '2026-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
  (null, '2026-12-25', 'Natal'),
  (null, '2027-01-01', 'Confraternização Universal'),
  (null, '2027-03-26', 'Sexta-feira Santa'),
  (null, '2027-04-21', 'Tiradentes'),
  (null, '2027-05-01', 'Dia do Trabalho'),
  (null, '2027-09-07', 'Independência do Brasil'),
  (null, '2027-10-12', 'Nossa Senhora Aparecida'),
  (null, '2027-11-02', 'Finados'),
  (null, '2027-11-15', 'Proclamação da República'),
  (null, '2027-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
  (null, '2027-12-25', 'Natal');
