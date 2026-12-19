-- Fase 1 · Base: estrutura da entidade (entidade / unidade / área), órgãos externos e perfis.
-- Regras: multi-tenant por entidade; RLS em todas as tabelas; nada é apagado (desativa-se).

create extension if not exists vector with schema extensions;

-- Funções auxiliares ficam fora do schema exposto pela API.
create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated;

create type public.papel as enum (
  'admin_entidade',  -- administra a estrutura e os perfis da entidade
  'diretor',         -- diretoria da unidade (ou da entidade, quando sem unidade)
  'area',            -- usuário de uma área técnica
  'monitor_liame',   -- equipe Liame, acompanha unidades (concedido só pela Liame)
  'ente_publico'     -- usuário do órgão público que envia demandas
);

-- ---------------------------------------------------------------- tabelas

create table public.entidade (
  id         uuid primary key default gen_random_uuid(),
  sigla      text not null unique check (sigla ~ '^[A-Z0-9]{2,12}$'),
  nome       text not null check (char_length(btrim(nome)) between 2 and 200),
  criado_em  timestamptz not null default now()
);
comment on table public.entidade is 'Entidade gestora (OS, fundação). Topo da hierarquia e unidade de isolamento.';

create table public.unidade (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references public.entidade (id),
  sigla       text not null check (sigla ~ '^[A-Z0-9]{2,12}$'),
  nome        text not null check (char_length(btrim(nome)) between 2 and 200),
  ativa       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (entidade_id, sigla),
  unique (id, entidade_id)
);
comment on table public.unidade is 'Unidade administrada pela entidade (hospital, UPA).';

create table public.area (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null references public.entidade (id),
  unidade_id     uuid,
  sigla          text not null check (sigla ~ '^[A-Z0-9]{2,12}$'),
  nome           text not null check (char_length(btrim(nome)) between 2 and 200),
  e_diretoria    boolean not null default false,
  recebe_ciencia boolean not null default false,
  ativa          boolean not null default true,
  criado_em      timestamptz not null default now(),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  unique nulls not distinct (entidade_id, unidade_id, sigla),
  unique (id, entidade_id),
  constraint area_diretoria_exige_unidade check (not e_diretoria or unidade_id is not null)
);
comment on table public.area is 'Área (gerência, coordenação). unidade_id nulo = área do nível da entidade. Caminho: ENTIDADE/UNIDADE/AREA.';
comment on column public.area.e_diretoria is 'Diretoria da unidade: recebe o processo de volta quando nenhuma área o mantém aberto.';
comment on column public.area.recebe_ciencia is 'Recebe automaticamente para conhecimento as demandas da unidade (ex.: diretoria, GAS).';
-- Uma diretoria ATIVA por unidade: a anterior pode ser desativada e substituída sem perder o registro.
create unique index area_uma_diretoria_ativa_por_unidade on public.area (unidade_id) where e_diretoria and ativa;

create table public.orgao_externo (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references public.entidade (id),
  sigla       text not null check (sigla ~ '^[A-Z0-9]{2,12}(/[A-Z0-9]{2,12}){0,3}$'),
  nome        text not null check (char_length(btrim(nome)) between 2 and 200),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (entidade_id, sigla),
  unique (id, entidade_id)
);
comment on table public.orgao_externo is 'Órgão do Ente Público que envia demandas à entidade (ex.: SES/COFIN).';

create table public.perfil (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  entidade_id   uuid not null references public.entidade (id),
  papel         public.papel not null,
  unidade_id    uuid,
  area_id       uuid,
  orgao_id      uuid,
  nome_exibicao text not null check (char_length(btrim(nome_exibicao)) between 2 and 120),
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id),
  foreign key (orgao_id, entidade_id) references public.orgao_externo (id, entidade_id),
  constraint perfil_area_exige_area check (papel <> 'area' or area_id is not null),
  constraint perfil_ente_exige_orgao check (
    papel <> 'ente_publico' or (orgao_id is not null and area_id is null and unidade_id is null)
  ),
  constraint perfil_orgao_so_ente check (orgao_id is null or papel = 'ente_publico'),
  unique nulls not distinct (user_id, entidade_id, papel, unidade_id, area_id, orgao_id)
);
comment on table public.perfil is 'Vínculo de um usuário com uma entidade e um papel. Um usuário pode ter vários perfis.';

create table public.monitor_unidade (
  perfil_id   uuid not null references public.perfil (id) on delete cascade,
  unidade_id  uuid not null,
  entidade_id uuid not null,
  criado_em   timestamptz not null default now(),
  primary key (perfil_id, unidade_id),
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id)
);
comment on table public.monitor_unidade is 'Unidades acompanhadas por um monitor da Liame.';

-- ---------------------------------------------------------------- integridade

-- Nenhuma linha muda de entidade depois de criada.
create function privado.impede_troca_de_entidade() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.entidade_id is distinct from old.entidade_id then
    raise exception 'entidade_id não pode ser alterado' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger unidade_entidade_fixa before update on public.unidade
  for each row execute function privado.impede_troca_de_entidade();
create trigger area_entidade_fixa before update on public.area
  for each row execute function privado.impede_troca_de_entidade();
create trigger orgao_entidade_fixa before update on public.orgao_externo
  for each row execute function privado.impede_troca_de_entidade();
create trigger perfil_entidade_fixa before update on public.perfil
  for each row execute function privado.impede_troca_de_entidade();
create trigger monitor_unidade_entidade_fixa before update on public.monitor_unidade
  for each row execute function privado.impede_troca_de_entidade();

-- Área não muda de unidade (o caminho faz parte da identidade usada na tramitação).
create function privado.impede_troca_de_unidade() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.unidade_id is distinct from old.unidade_id then
    raise exception 'A área não pode mudar de unidade; crie uma nova área' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger area_unidade_fixa before update on public.area
  for each row execute function privado.impede_troca_de_unidade();

-- monitor_unidade só aceita perfis de monitor da mesma entidade.
create function privado.valida_monitor_unidade() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.perfil p
    where p.id = new.perfil_id and p.papel = 'monitor_liame' and p.entidade_id = new.entidade_id
  ) then
    raise exception 'perfil não é monitor da Liame nesta entidade' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger monitor_unidade_valida before insert or update on public.monitor_unidade
  for each row execute function privado.valida_monitor_unidade();

-- Área ativa só em unidade ativa (não se cria nem se reativa área em unidade desativada).
-- Área não é desativada enquanto houver perfil ativo lotado nela: a transferência é explícita.
create function privado.valida_area() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ativa and new.unidade_id is not null
     and not exists (select 1 from public.unidade u where u.id = new.unidade_id and u.ativa) then
    raise exception 'A unidade está inativa: não é possível criar ou reativar áreas nela'
      using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  if tg_op = 'UPDATE' and old.ativa and not new.ativa
     and exists (select 1 from public.perfil p where p.area_id = new.id and p.ativo) then
    raise exception 'Há perfis ativos lotados nesta área: transfira-os antes de desativá-la'
      using errcode = 'check_violation', hint = 'area_com_perfis';
  end if;
  return new;
end $$;
create trigger area_valida before insert or update on public.area
  for each row execute function privado.valida_area();

-- Unidade não é desativada enquanto houver perfil ativo lotado nela ou em suas áreas.
create function privado.valida_unidade() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativa and not new.ativa and exists (
    select 1 from public.perfil p
    left join public.area a on a.id = p.area_id
    where p.ativo and (p.unidade_id = new.id or a.unidade_id = new.id)
  ) then
    raise exception 'Há perfis ativos lotados nesta unidade: transfira-os antes de desativá-la'
      using errcode = 'check_violation', hint = 'unidade_com_perfis';
  end if;
  return new;
end $$;
create trigger unidade_valida before update on public.unidade
  for each row execute function privado.valida_unidade();

-- Perfil coerente: a área pertence à unidade do perfil (área da entidade => sem unidade),
-- e perfil ativo só em área e unidade ativas.
create function privado.valida_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_area public.area%rowtype;
begin
  if new.area_id is not null then
    select * into v_area from public.area where id = new.area_id;
    if new.unidade_id is distinct from v_area.unidade_id then
      raise exception 'A área do perfil não pertence à unidade informada'
        using errcode = 'check_violation', hint = 'perfil_incoerente';
    end if;
    if new.ativo and not v_area.ativa then
      raise exception 'Não é possível lotar um perfil ativo em área inativa'
        using errcode = 'check_violation', hint = 'area_inativa';
    end if;
  end if;
  if new.ativo and new.unidade_id is not null
     and not exists (select 1 from public.unidade u where u.id = new.unidade_id and u.ativa) then
    raise exception 'Não é possível lotar um perfil ativo em unidade inativa'
      using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  return new;
end $$;
create trigger perfil_valida before insert or update on public.perfil
  for each row execute function privado.valida_perfil();

-- ---------------------------------------------------------------- funções de acesso

create function privado.entidades_do_usuario() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.entidade_id from public.perfil p
  where p.user_id = (select auth.uid()) and p.ativo
$$;

create function privado.tem_papel(p_entidade uuid, p_papeis public.papel[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfil p
    where p.user_id = (select auth.uid()) and p.ativo
      and p.entidade_id = p_entidade and p.papel = any (p_papeis)
  )
$$;

-- Entidades em que o usuário tem algum papel além de monitor (acesso a toda a estrutura).
create function privado.entidades_acesso_pleno() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.entidade_id from public.perfil p
  where p.user_id = (select auth.uid()) and p.ativo and p.papel <> 'monitor_liame'
$$;

-- Perfis de monitor ATIVOS do usuário (perfil desativado perde o acesso operacional).
create function privado.perfis_monitor_ativos() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.perfil p
  where p.user_id = (select auth.uid()) and p.ativo and p.papel = 'monitor_liame'
$$;

-- Unidades acompanhadas pelo usuário como monitor ativo.
create function privado.unidades_monitoradas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select mu.unidade_id from public.monitor_unidade mu
  join public.perfil p on p.id = mu.perfil_id
  where p.user_id = (select auth.uid()) and p.ativo and p.papel = 'monitor_liame'
$$;

revoke all on function privado.entidades_do_usuario() from public;
revoke all on function privado.tem_papel(uuid, public.papel[]) from public;
revoke all on function privado.entidades_acesso_pleno() from public;
revoke all on function privado.perfis_monitor_ativos() from public;
revoke all on function privado.unidades_monitoradas() from public;
grant execute on function privado.entidades_do_usuario() to authenticated;
grant execute on function privado.tem_papel(uuid, public.papel[]) to authenticated;
grant execute on function privado.entidades_acesso_pleno() to authenticated;
grant execute on function privado.perfis_monitor_ativos() to authenticated;
grant execute on function privado.unidades_monitoradas() to authenticated;

-- ---------------------------------------------------------------- RLS

alter table public.entidade        enable row level security;
alter table public.unidade         enable row level security;
alter table public.area            enable row level security;
alter table public.orgao_externo   enable row level security;
alter table public.perfil          enable row level security;
alter table public.monitor_unidade enable row level security;

-- entidade: membros leem; admin altera o nome. Criação só pela equipe Liame (service role).
create policy entidade_ler on public.entidade for select to authenticated
  using (id in (select privado.entidades_do_usuario()));
create policy entidade_admin_altera on public.entidade for update to authenticated
  using (privado.tem_papel(id, '{admin_entidade}'))
  with check (privado.tem_papel(id, '{admin_entidade}'));

-- unidade, área, órgão externo: membros leem; admin cria e altera. Nunca se apaga.
-- Monitor da Liame (sem outro papel na entidade) lê só as unidades que acompanha.
create policy unidade_ler on public.unidade for select to authenticated
  using (
    entidade_id in (select privado.entidades_acesso_pleno())
    or id in (select privado.unidades_monitoradas())
  );
create policy unidade_admin_cria on public.unidade for insert to authenticated
  with check (privado.tem_papel(entidade_id, '{admin_entidade}'));
create policy unidade_admin_altera on public.unidade for update to authenticated
  using (privado.tem_papel(entidade_id, '{admin_entidade}'))
  with check (privado.tem_papel(entidade_id, '{admin_entidade}'));

-- Monitor: áreas das unidades que acompanha e as do nível da entidade (que não são de unidade).
create policy area_ler on public.area for select to authenticated
  using (
    entidade_id in (select privado.entidades_acesso_pleno())
    or unidade_id in (select privado.unidades_monitoradas())
    or (unidade_id is null and privado.tem_papel(entidade_id, '{monitor_liame}'))
  );
create policy area_admin_cria on public.area for insert to authenticated
  with check (privado.tem_papel(entidade_id, '{admin_entidade}'));
create policy area_admin_altera on public.area for update to authenticated
  using (privado.tem_papel(entidade_id, '{admin_entidade}'))
  with check (privado.tem_papel(entidade_id, '{admin_entidade}'));

create policy orgao_ler on public.orgao_externo for select to authenticated
  using (entidade_id in (select privado.entidades_do_usuario()));
create policy orgao_admin_cria on public.orgao_externo for insert to authenticated
  with check (privado.tem_papel(entidade_id, '{admin_entidade}'));
create policy orgao_admin_altera on public.orgao_externo for update to authenticated
  using (privado.tem_papel(entidade_id, '{admin_entidade}'))
  with check (privado.tem_papel(entidade_id, '{admin_entidade}'));

-- perfil: cada um lê os próprios; admin lê e gerencia os da entidade, exceto monitor da Liame.
create policy perfil_ler on public.perfil for select to authenticated
  using (user_id = (select auth.uid()) or privado.tem_papel(entidade_id, '{admin_entidade}'));
create policy perfil_admin_cria on public.perfil for insert to authenticated
  with check (privado.tem_papel(entidade_id, '{admin_entidade}') and papel <> 'monitor_liame');
create policy perfil_admin_altera on public.perfil for update to authenticated
  using (privado.tem_papel(entidade_id, '{admin_entidade}') and papel <> 'monitor_liame')
  with check (privado.tem_papel(entidade_id, '{admin_entidade}') and papel <> 'monitor_liame');

-- monitor_unidade: o próprio monitor e o admin da entidade leem. Escrita só pela equipe Liame.
create policy monitor_unidade_ler on public.monitor_unidade for select to authenticated
  using (
    perfil_id in (select privado.perfis_monitor_ativos())
    or privado.tem_papel(entidade_id, '{admin_entidade}')
  );

-- ---------------------------------------------------------------- privilégios

revoke all on table
  public.entidade, public.unidade, public.area, public.orgao_externo,
  public.perfil, public.monitor_unidade
from anon, authenticated;

grant select, update on table public.entidade to authenticated;
grant select, insert, update on table
  public.unidade, public.area, public.orgao_externo, public.perfil
to authenticated;
grant select on table public.monitor_unidade to authenticated;

-- ---------------------------------------------------------------- leitura de apoio

create view public.vw_area with (security_invoker = true) as
select
  a.id,
  a.entidade_id,
  a.unidade_id,
  a.sigla,
  a.nome,
  a.e_diretoria,
  a.recebe_ciencia,
  a.ativa,
  a.ativa and coalesce(u.ativa, true) as disponivel,
  e.sigla || coalesce('/' || u.sigla, '') || '/' || a.sigla as caminho
from public.area a
join public.entidade e on e.id = a.entidade_id
left join public.unidade u on u.id = a.unidade_id;
comment on view public.vw_area is 'Área com o caminho ENTIDADE/UNIDADE/AREA (fonte oficial do caminho) e disponibilidade operacional (área e unidade ativas). Respeita o RLS de quem consulta.';

revoke all on table public.vw_area from anon, authenticated;
grant select on table public.vw_area to authenticated;
