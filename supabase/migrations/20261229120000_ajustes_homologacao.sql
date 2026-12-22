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
-- Senão, um cargo para o Corporativo (p_corporativo) e um para cada unidade marcada. Tudo numa
-- transação: escopo inválido recusa tudo. O que já existe com o mesmo nome no mesmo escopo fica
-- (reativado se estava desativado); a resposta diz o que aconteceu (S3 da auditoria do PR #12).
create function public.criar_cargo(p_entidade uuid, p_nome text, p_todos boolean, p_corporativo boolean, p_unidades uuid[])
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_unidades uuid[] := coalesce(p_unidades, '{}');
  v_escopo record;
  v_id uuid;
  v_ativo boolean;
  v_ids uuid[] := '{}';
  v_criados integer := 0;
  v_reativados integer := 0;
  v_existentes integer := 0;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'cargo.salvar', 'sem_permissao');
  end if;
  if not coalesce(p_todos, false) and not coalesce(p_corporativo, false) and cardinality(v_unidades) = 0 then
    raise exception 'Marque onde o cargo vale' using errcode = 'check_violation', hint = 'cargo_sem_escopo';
  end if;
  if not coalesce(p_todos, false) and exists (
       select 1 from unnest(v_unidades) u
       where not exists (select 1 from public.unidade x where x.id = u and x.entidade_id = p_entidade and x.ativa)) then
    raise exception 'Unidade inválida' using errcode = 'check_violation', hint = 'unidade_invalida';
  end if;
  for v_escopo in
    select null::uuid as unidade, false as corporativo where coalesce(p_todos, false)
    union all
    select null::uuid, true where not coalesce(p_todos, false) and coalesce(p_corporativo, false)
    union all
    select distinct u, false from unnest(v_unidades) u where not coalesce(p_todos, false)
  loop
    select c.id, c.ativo into v_id, v_ativo from public.cargo c
    where c.entidade_id = p_entidade and c.unidade_id is not distinct from v_escopo.unidade
      and c.corporativo = v_escopo.corporativo and lower(btrim(c.nome)) = lower(v_nome);
    if v_id is null then
      -- Duas pessoas criando o mesmo cargo ao mesmo tempo: o índice único segura; a segunda
      -- espera a primeira, não grava nada e recebe "já existia" (S3 da reauditoria).
      insert into public.cargo (entidade_id, unidade_id, corporativo, nome) values (p_entidade, v_escopo.unidade, v_escopo.corporativo, v_nome)
      on conflict (entidade_id, unidade_id, corporativo, lower(btrim(nome))) do nothing
      returning id into v_id;
      if v_id is not null then
        v_criados := v_criados + 1;
      else
        select c.id, c.ativo into v_id, v_ativo from public.cargo c
        where c.entidade_id = p_entidade and c.unidade_id is not distinct from v_escopo.unidade
          and c.corporativo = v_escopo.corporativo and lower(btrim(c.nome)) = lower(v_nome)
        for update;
        if v_ativo then
          v_existentes := v_existentes + 1;
        else
          update public.cargo set ativo = true where id = v_id;
          v_reativados := v_reativados + 1;
        end if;
      end if;
    elsif not v_ativo then
      update public.cargo set ativo = true where id = v_id;
      v_reativados := v_reativados + 1;
    else
      v_existentes := v_existentes + 1;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(v_ids), 'criados', v_criados, 'reativados', v_reativados, 'existentes', v_existentes);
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

-- ================================================================ 3. temas desativados (I1 da auditoria do PR #12)
-- O catálogo de temas é único. Desativar um tema não pode travar a manutenção das caixas das
-- entidades que o usavam:
--   * a validação do tema só exige tema ativo ao configurar (incluir, ou trocar o tema); mudar
--     só a caixa (substituição ao desativar caixa) vale também para tema desativado;
--   * caixa que só recebe temas desativados é desativada sem pedir substituta (o destino antigo
--     fica guardado, apontando para a caixa desativada, e não é usado: a regra do destino exige
--     tema e caixa ativos). Se houver substituta, todos os destinos passam para ela.
create or replace function privado.valida_tema() returns trigger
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
  if (tg_op = 'INSERT' or new.especialidade_id is distinct from old.especialidade_id)
     and not exists (select 1 from public.especialidade e where e.id = new.especialidade_id and e.ativa) then
    raise exception 'Tema inexistente ou desativado' using errcode = 'check_violation', hint = 'especialidade_invalida';
  end if;
  return new;
end $$;

create or replace function privado.destino_nao_some() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.ativa and not new.ativa and exists (
       select 1 from public.tema_destino t join public.especialidade e on e.id = t.especialidade_id and e.ativa
       where t.area_id = new.id) then
    raise exception 'Esta caixa recebe temas: escolha a caixa que passa a recebê-los'
      using errcode = 'check_violation', hint = 'area_recebe_tema';
  end if;
  return new;
end $$;

create or replace function public.desativar_caixa(p_area uuid, p_substituta uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.area%rowtype;
begin
  select * into v from public.area where id = p_area;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'area.desativar', 'sem_permissao');
  end if;
  perform privado.trava_estrutura(v.entidade_id);
  if p_substituta is not null and p_substituta <> v.id then
    update public.tema_destino set area_id = p_substituta where area_id = v.id;
  elsif exists (select 1 from public.tema_destino t join public.especialidade e on e.id = t.especialidade_id and e.ativa
                where t.area_id = v.id) then
    raise exception 'Esta caixa recebe temas: escolha a caixa que passa a recebê-los'
      using errcode = 'check_violation', hint = 'area_recebe_tema';
  end if;
  delete from public.tema_acompanhamento where area_id = v.id;
  update public.area set ativa = false where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

-- Quantas entidades usam cada tema (catálogo da equipe): informação antes de desativar, sem
-- confirmação extra. Conta, sem repetir a entidade, quem recebe (tema_destino), quem acompanha
-- (tema_acompanhamento) e as caixas ativas com o tema na descrição (area.especialidade_id).
create function public.uso_dos_temas() returns table (especialidade_id uuid, entidades integer)
language sql stable security definer set search_path = '' as $$
  select u.especialidade_id, count(distinct u.entidade_id)::integer
  from (
    select t.especialidade_id, t.entidade_id from public.tema_destino t
    union all
    select t.especialidade_id, t.entidade_id from public.tema_acompanhamento t
    union all
    select a.especialidade_id, a.entidade_id from public.area a where a.especialidade_id is not null and a.ativa
  ) u
  where privado.e_equipe_liame()
  group by u.especialidade_id
$$;
revoke all on function public.uso_dos_temas() from public, anon;
grant execute on function public.uso_dos_temas() to authenticated;

-- ================================================================ 4. código do tema escolhido pelo banco (I1 da reauditoria)
-- Código em branco: quem cria manda a lista de códigos possíveis (gerada do nome) e o banco grava
-- o primeiro livre. Toda gravação de tema novo passa pela mesma trava, então duas pessoas criando
-- temas com as mesmas iniciais ao mesmo tempo ficam com códigos diferentes, sem erro. Código
-- escrito à mão continua valendo como escrito (repetido = erro de código repetido).
create function privado.codigo_do_tema(p_codigo text, p_candidatos text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v text := upper(btrim(coalesce(p_codigo, '')));
begin
  perform pg_advisory_xact_lock(hashtext('liame.especialidade.codigo'));
  if v <> '' then
    return v;
  end if;
  select c into v
  from unnest(coalesce(p_candidatos, '{}')) with ordinality as x (c, ordem)
  where c ~ '^[A-Z]{2,6}$' and not exists (select 1 from public.especialidade e where e.codigo = c)
  order by ordem
  limit 1;
  if v is null then
    raise exception 'Nenhum código livre para esse nome' using errcode = 'check_violation', hint = 'tema_sem_codigo';
  end if;
  return v;
end $$;
revoke all on function privado.codigo_do_tema(text, text[]) from public, anon, authenticated;

create function public.criar_tema(p_nome text, p_descricao text, p_codigo text, p_candidatos text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text;
  v_id uuid;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'especialidade.salvar', 'sem_permissao');
  end if;
  v_codigo := privado.codigo_do_tema(p_codigo, p_candidatos);
  insert into public.especialidade (codigo, nome, descricao)
  values (v_codigo, btrim(p_nome), nullif(btrim(coalesce(p_descricao, '')), ''))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'codigo', v_codigo);
end $$;
revoke all on function public.criar_tema(text, text, text, text[]) from public, anon;
grant execute on function public.criar_tema(text, text, text, text[]) to authenticated;

-- Aprovar pedido de tema: mesmo código automático (S2 da reauditoria). Só muda a escolha do código.
drop function public.responder_pedido_especialidade(uuid, boolean, text, text);
create function public.responder_pedido_especialidade(p_pedido uuid, p_aprovar boolean, p_codigo text, p_resposta text, p_candidatos text[] default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pedido public.pedido_especialidade%rowtype;
  v_esp uuid;
  v_codigo text;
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
    v_codigo := privado.codigo_do_tema(p_codigo, p_candidatos);
    insert into public.especialidade (codigo, nome) values (v_codigo, v_pedido.nome) returning id into v_esp;
  elsif char_length(btrim(coalesce(p_resposta, ''))) < 10 then
    raise exception 'Explique a recusa (10 caracteres ou mais)' using errcode = 'check_violation', hint = 'justificativa_invalida';
  end if;
  update public.pedido_especialidade
  set situacao = case when p_aprovar then 'aprovado' else 'recusado' end,
      resposta = nullif(btrim(coalesce(p_resposta, '')), ''), especialidade_id = v_esp,
      respondido_por = (select auth.uid()), respondido_em = now()
  where id = p_pedido;
  return jsonb_build_object('ok', true, 'especialidade_id', v_esp, 'codigo', v_codigo);
end $$;
revoke all on function public.responder_pedido_especialidade(uuid, boolean, text, text, text[]) from public, anon;
grant execute on function public.responder_pedido_especialidade(uuid, boolean, text, text, text[]) to authenticated;

-- O caminho antigo de criar tema (salvar_especialidade sem id) passa pela mesma trava.
create or replace function public.salvar_especialidade(p_id uuid, p_codigo text, p_nome text, p_descricao text, p_ativa boolean)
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
    values (privado.codigo_do_tema(p_codigo, null), btrim(p_nome), nullif(btrim(coalesce(p_descricao, '')), ''))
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
