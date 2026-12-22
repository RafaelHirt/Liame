-- Ajustes da homologação 1 (pedidos do Rafael depois da jornada na homologação, 2026-12-22).
--   1. Criar entidade: sem justificativa, com CNPJ opcional (diretriz SEI). O registro
--      administrativo continua guardando quem criou, quando e os dados (inclusive o CNPJ).
--   2. Cargo só do Corporativo: além de "toda a entidade" e "só a unidade X". Um cargo pode ser
--      criado para vários escopos de uma vez (um cargo por escopo; marcar todos = toda a entidade).
-- Migração aditiva: as anteriores (já aplicadas) não são editadas.

-- ================================================================ 1. criar entidade
-- O terceiro parâmetro deixa de ser a justificativa e passa a ser o CNPJ (mesmos tipos: troca
-- de nome de parâmetro exige recriar a função).
drop function public.criar_entidade(text, text, text);
create function public.criar_entidade(p_sigla text, p_nome text, p_cnpj text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_cnpj text := nullif(regexp_replace(coalesce(p_cnpj, ''), '[^0-9]', '', 'g'), '');
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'entidade.criar', 'sem_permissao');
  end if;
  if v_cnpj is not null and not privado.cnpj_valido(v_cnpj) then
    raise exception 'CNPJ inválido' using errcode = 'check_violation', hint = 'cnpj_invalido';
  end if;
  insert into public.entidade (sigla, nome, cnpj, situacao) values (upper(btrim(p_sigla)), btrim(p_nome), v_cnpj, 'implantacao')
  returning id into v_id;
  insert into public.area (entidade_id, unidade_id, sigla, nome, e_diretoria_executiva)
  values (v_id, null, 'DEX', 'Diretoria Executiva', true);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.criar_entidade(text, text, text) from public, anon;
grant execute on function public.criar_entidade(text, text, text) to authenticated;

-- ================================================================ 2. cargo do Corporativo
alter table public.cargo add column corporativo boolean not null default false;
alter table public.cargo add constraint cargo_corporativo_sem_unidade check (not corporativo or unidade_id is null);
comment on column public.cargo.corporativo is 'Cargo só do Corporativo (unidade nula). Sem a marca e sem unidade = vale para a entidade toda.';
drop index public.cargo_nome_unico;
create unique index cargo_nome_unico on public.cargo (entidade_id, unidade_id, corporativo, lower(btrim(nome))) nulls not distinct;

-- O cargo do Corporativo só serve para quem está numa caixa do Corporativo (ou só na administração).
create function privado.cargo_serve_a_caixa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cargo_id is not null and exists (
       select 1 from public.cargo c
       left join public.area a on a.id = new.area_id
       where c.id = new.cargo_id and c.corporativo and a.unidade_id is not null) then
    raise exception 'Cargo inválido para esta caixa' using errcode = 'check_violation', hint = 'cargo_invalido';
  end if;
  return new;
end $$;
revoke all on function privado.cargo_serve_a_caixa() from public;
create trigger pessoa_cargo_serve before insert or update of cargo_id, area_id on public.pessoa
  for each row execute function privado.cargo_serve_a_caixa();

-- Cria um cargo para um ou mais escopos de uma vez. p_todos = toda a entidade (ignora o resto).
-- Senão, um cargo para o Corporativo (p_corporativo) e um para cada unidade marcada. O que já
-- existe com o mesmo nome no mesmo escopo fica como está (reativado se estava desativado).
create function public.criar_cargo(p_entidade uuid, p_nome text, p_todos boolean, p_corporativo boolean, p_unidades uuid[])
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_unidades uuid[] := coalesce(p_unidades, '{}');
  v_n integer := 0;
  v_k integer;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'cargo.salvar', 'sem_permissao');
  end if;
  if not coalesce(p_todos, false) and not coalesce(p_corporativo, false) and cardinality(v_unidades) = 0 then
    raise exception 'Marque onde o cargo vale' using errcode = 'check_violation', hint = 'cargo_sem_escopo';
  end if;
  if exists (select 1 from unnest(v_unidades) u
             where not exists (select 1 from public.unidade x where x.id = u and x.entidade_id = p_entidade and x.ativa)) then
    raise exception 'Unidade inválida' using errcode = 'check_violation', hint = 'unidade_invalida';
  end if;
  if coalesce(p_todos, false) then
    insert into public.cargo (entidade_id, unidade_id, corporativo, nome) values (p_entidade, null, false, v_nome)
    on conflict (entidade_id, unidade_id, corporativo, lower(btrim(nome))) do update set ativo = true;
    get diagnostics v_n = row_count;
  else
    if coalesce(p_corporativo, false) then
      insert into public.cargo (entidade_id, unidade_id, corporativo, nome) values (p_entidade, null, true, v_nome)
      on conflict (entidade_id, unidade_id, corporativo, lower(btrim(nome))) do update set ativo = true;
      get diagnostics v_k = row_count;
      v_n := v_n + v_k;
    end if;
    insert into public.cargo (entidade_id, unidade_id, corporativo, nome)
    select p_entidade, u, false, v_nome from (select distinct unnest(v_unidades) as u) s
    on conflict (entidade_id, unidade_id, corporativo, lower(btrim(nome))) do update set ativo = true;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;
  return jsonb_build_object('ok', true, 'cargos', v_n);
end $$;
revoke all on function public.criar_cargo(uuid, text, boolean, boolean, uuid[]) from public, anon;
grant execute on function public.criar_cargo(uuid, text, boolean, boolean, uuid[]) to authenticated;

-- O registro administrativo passa a mostrar se o cargo é do Corporativo.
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
