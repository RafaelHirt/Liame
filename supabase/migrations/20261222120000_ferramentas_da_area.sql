-- Fase 2.2 · Ferramentas da área: perfil em uso aplicado no banco, modelos de documento com
-- versões, marcadores, anotação, relacionar processos e acompanhamento especial.
-- Plano: docs/PLANO.md (Fase 2.2, aprovada com ajustes pelo Codex em 20/12/2026).
-- Migração nova: as anteriores, já na main, não são editadas.

alter type public.acao_andamento add value if not exists 'relacionado';
alter type public.acao_andamento add value if not exists 'relacionamento_desfeito';

-- ---------------------------------------------------------------- perfil em uso (bloqueante 1)

-- Perfil em uso informado pela requisição (cabeçalho x-liame-perfil), como texto cru.
create function privado.perfil_do_cabecalho() returns text
language sql stable security definer set search_path = '' as $$
  select nullif(btrim(coalesce(
    (nullif(current_setting('request.headers', true), '')::json ->> 'x-liame-perfil'), '')), '')
$$;

-- Perfil em uso da requisição: o do cabeçalho, se for do usuário autenticado e estiver ativo
-- (a entidade é conferida em perfil_ve_processo). Sem cabeçalho, vale o único perfil ativo da
-- pessoa; com mais de um perfil e sem cabeçalho, nenhum (o banco não devolve processo nenhum).
create function privado.perfil_em_uso() returns uuid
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
    select p.id into v_id from public.perfil p where p.id = v_txt::uuid and p.user_id = v_uid and p.ativo;
    return v_id;
  end if;
  select min(p.id::text)::uuid into v_id from public.perfil p
  where p.user_id = v_uid and p.ativo
  having count(*) = 1;
  return v_id;
end $$;

-- Visibilidade pelo perfil em uso, não pela soma dos perfis da pessoa. Usada pelo RLS do processo
-- (e, por ele, de linhas, documentos, andamento, retornos, passagens e das views).
create or replace function privado.pode_ver_processo(p_entidade uuid, p_unidade uuid, p_processo uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(privado.perfil_ve_processo(privado.perfil_em_uso(), p_entidade, p_unidade, p_processo), false)
$$;

-- Perfil de quem age (leituras e escritas das funções): da pessoa, ativo e **igual ao perfil em uso**
-- reconhecido por perfil_em_uso(). Assim a regra do RLS vale também nas funções: quem tem mais de
-- um perfil e não informa o perfil em uso não consulta nem age (perfil_nao_selecionado); perfil
-- diferente do informado, perfil_divergente.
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
  if privado.perfil_em_uso() is distinct from v.id then
    if privado.perfil_do_cabecalho() is null then
      raise exception 'Escolha a área em que está' using errcode = 'insufficient_privilege', hint = 'perfil_nao_selecionado';
    end if;
    raise exception 'A ação usa outra área que não a selecionada' using errcode = 'insufficient_privilege', hint = 'perfil_divergente';
  end if;
  return v;
end $$;

revoke all on function privado.perfil_do_cabecalho() from public;
revoke all on function privado.perfil_em_uso() from public;

-- ---------------------------------------------------------------- modelos de documento (importante 1)

create table public.modelo_documento (
  id             uuid primary key default gen_random_uuid(),
  entidade_id    uuid not null references public.entidade (id),
  area_id        uuid,          -- nula = institucional (da entidade, gerido pela administração)
  tipo           public.documento_tipo not null check (tipo in ('despacho', 'oficio_resposta')),
  nome           text not null check (char_length(btrim(nome)) between 2 and 120),
  versao_atual   integer not null default 1,
  ativo          boolean not null default true,
  criado_por     uuid references auth.users (id),
  criado_em      timestamptz not null default now(),
  atualizado_por uuid references auth.users (id),
  atualizado_em  timestamptz not null default now(),
  unique (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
comment on table public.modelo_documento is 'Modelo de despacho ou ofício de resposta: institucional (área nula) ou da área. Não faz parte dos autos. Escrita só pelas funções.';

create table public.modelo_documento_versao (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null,
  modelo_id   uuid not null,
  versao      integer not null check (versao >= 1),
  nome        text not null,
  texto       text not null check (char_length(texto) between 3 and 50000),
  criado_por  uuid references auth.users (id),
  criado_nome text not null,
  criado_em   timestamptz not null default now(),
  unique (modelo_id, versao),
  foreign key (modelo_id, entidade_id) references public.modelo_documento (id, entidade_id)
);
comment on table public.modelo_documento_versao is 'Cada versão de um modelo, imutável: identifica qual texto originou uma minuta ou documento.';
create trigger modelo_versao_imutavel before update or delete on public.modelo_documento_versao
  for each row execute function privado.impede_alteracao();
create trigger modelo_versao_sem_truncate before truncate on public.modelo_documento_versao
  for each statement execute function privado.impede_alteracao();
create trigger modelo_entidade_fixa before update on public.modelo_documento
  for each row execute function privado.impede_troca_de_entidade();

-- Referência opcional à versão do modelo usada (a minuta e o documento guardam o próprio texto).
alter table public.rascunho add column modelo_versao_id uuid references public.modelo_documento_versao (id);
alter table public.documento add column modelo_versao_id uuid references public.modelo_documento_versao (id);

-- Variáveis permitidas nos modelos (lista fechada).
create function privado.variaveis_do_modelo() returns text[]
language sql immutable set search_path = '' as $$
  select array['nup', 'orgao', 'numero_documento', 'assunto', 'prazo', 'unidade', 'area', 'responsavel', 'data']
$$;

create function privado.validar_texto_modelo(p_texto text) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if char_length(btrim(coalesce(p_texto, ''))) < 3 then
    raise exception 'Escreva o texto do modelo' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  for v in select (regexp_matches(p_texto, '\{\{\s*([^}]*?)\s*\}\}', 'g'))[1] loop
    if not (v = any (privado.variaveis_do_modelo())) then
      raise exception 'Campo automático desconhecido: %', v using errcode = 'check_violation', hint = 'variavel_invalida';
    end if;
  end loop;
end $$;

-- Quem gere um modelo: institucional, a administração da entidade; da área, quem está nela.
create function privado.pode_gerir_modelo(p_perfil public.perfil, p_modelo public.modelo_documento) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_modelo.entidade_id = p_perfil.entidade_id and (
    (p_modelo.area_id is null and p_perfil.papel = 'admin_entidade')
    or (p_modelo.area_id is not null and p_modelo.area_id = p_perfil.area_id)
  )
$$;

-- Versão de modelo que o perfil pode usar (ativa ou não: o texto já preenchido continua valendo).
create function privado.versao_de_modelo_usavel(p_perfil public.perfil, p_versao uuid, p_tipo public.documento_tipo)
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ok boolean;
begin
  if p_versao is null then
    return null;
  end if;
  select true into v_ok
  from public.modelo_documento_versao mv join public.modelo_documento m on m.id = mv.modelo_id
  where mv.id = p_versao and m.entidade_id = p_perfil.entidade_id and m.tipo = p_tipo
    and (m.area_id is null or m.area_id = p_perfil.area_id);
  if v_ok is null then
    raise exception 'Modelo não encontrado' using errcode = 'check_violation', hint = 'modelo_invalido';
  end if;
  return p_versao;
end $$;

create function public.criar_modelo(
  p_perfil uuid, p_tipo public.documento_tipo, p_nome text, p_texto text, p_institucional boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_id uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if p_tipo not in ('despacho', 'oficio_resposta') then
    raise exception 'Tipo de modelo inválido' using errcode = 'check_violation', hint = 'tipo_invalido';
  end if;
  if p_institucional and v_perfil.papel <> 'admin_entidade' then
    raise exception 'Só a administração cria modelos da entidade' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if not p_institucional and (v_perfil.area_id is null or v_perfil.papel not in ('admin_entidade', 'diretor', 'area')) then
    raise exception 'Escolha a área em que está' using errcode = 'insufficient_privilege', hint = 'sem_area';
  end if;
  if char_length(btrim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome ao modelo' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  perform privado.validar_texto_modelo(p_texto);
  insert into public.modelo_documento (entidade_id, area_id, tipo, nome, criado_por, atualizado_por)
  values (v_perfil.entidade_id, case when p_institucional then null else v_perfil.area_id end, p_tipo, btrim(p_nome),
          v_perfil.user_id, v_perfil.user_id)
  returning id into v_id;
  insert into public.modelo_documento_versao (entidade_id, modelo_id, versao, nome, texto, criado_por, criado_nome)
  values (v_perfil.entidade_id, v_id, 1, btrim(p_nome), btrim(p_texto), v_perfil.user_id, v_perfil.nome_exibicao);
  return v_id;
end $$;

-- Alterar cria uma versão nova; p_versao é a versão que a pessoa abriu (modelo_alterado se mudou).
create function public.alterar_modelo(p_perfil uuid, p_modelo uuid, p_nome text, p_texto text, p_versao integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_modelo public.modelo_documento;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_modelo from public.modelo_documento where id = p_modelo for update;
  if v_modelo.id is null or not privado.pode_gerir_modelo(v_perfil, v_modelo) then
    raise exception 'Modelo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_modelo.versao_atual is distinct from p_versao then
    raise exception 'O modelo foi alterado por outra pessoa' using errcode = 'check_violation', hint = 'modelo_alterado';
  end if;
  if char_length(btrim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome ao modelo' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  perform privado.validar_texto_modelo(p_texto);
  update public.modelo_documento
  set nome = btrim(p_nome), versao_atual = versao_atual + 1, atualizado_por = v_perfil.user_id, atualizado_em = now()
  where id = v_modelo.id;
  insert into public.modelo_documento_versao (entidade_id, modelo_id, versao, nome, texto, criado_por, criado_nome)
  values (v_modelo.entidade_id, v_modelo.id, v_modelo.versao_atual + 1, btrim(p_nome), btrim(p_texto), v_perfil.user_id, v_perfil.nome_exibicao);
  return v_modelo.versao_atual + 1;
end $$;

create function public.ativar_modelo(p_perfil uuid, p_modelo uuid, p_ativo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_modelo public.modelo_documento;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_modelo from public.modelo_documento where id = p_modelo for update;
  if v_modelo.id is null or not privado.pode_gerir_modelo(v_perfil, v_modelo) then
    raise exception 'Modelo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  update public.modelo_documento set ativo = coalesce(p_ativo, false), atualizado_por = v_perfil.user_id, atualizado_em = now()
  where id = v_modelo.id;
end $$;

-- Modelos que o perfil em uso vê: institucionais e os da própria área. p_gestao = só os que gere
-- (inclui desativados); senão, só os ativos de um tipo, para usar numa minuta.
create function public.modelos(p_perfil uuid, p_tipo public.documento_tipo default null, p_gestao boolean default false)
returns table (id uuid, tipo public.documento_tipo, nome text, institucional boolean, ativo boolean,
               versao integer, versao_id uuid, texto text, atualizado_em timestamptz, pode_gerir boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  return query
    select m.id, m.tipo, m.nome, m.area_id is null, m.ativo, m.versao_atual, mv.id, mv.texto, m.atualizado_em,
           privado.pode_gerir_modelo(v_perfil, m)
    from public.modelo_documento m
    join public.modelo_documento_versao mv on mv.modelo_id = m.id and mv.versao = m.versao_atual
    where m.entidade_id = v_perfil.entidade_id
      and (p_tipo is null or m.tipo = p_tipo)
      and (
        (p_gestao and privado.pode_gerir_modelo(v_perfil, m))
        or (not p_gestao and m.ativo and v_perfil.area_id is not null
            and (m.area_id is null or m.area_id = v_perfil.area_id))
      )
    order by m.area_id is null desc, m.nome;
end $$;

-- Versões anteriores de um modelo (para quem o gere).
create function public.versoes_do_modelo(p_perfil uuid, p_modelo uuid)
returns table (versao integer, nome text, texto text, criado_nome text, criado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
  v_modelo public.modelo_documento;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_modelo from public.modelo_documento where id = p_modelo;
  if v_modelo.id is null or not privado.pode_gerir_modelo(v_perfil, v_modelo) then
    raise exception 'Modelo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return query select mv.versao, mv.nome, mv.texto, mv.criado_nome, mv.criado_em
    from public.modelo_documento_versao mv where mv.modelo_id = v_modelo.id order by mv.versao desc;
end $$;

-- Aplica um modelo a um processo: devolve o texto com os campos automáticos preenchidos e a
-- versão usada. Só preenche: quem decide o que fazer com o texto é a pessoa, na minuta.
create function public.aplicar_modelo(p_perfil uuid, p_processo uuid, p_modelo uuid)
returns table (versao_id uuid, texto text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_modelo public.modelo_documento;
  v_mv public.modelo_documento_versao;
  v_texto text;
  v_vals jsonb;
  v_chave text;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_proc from public.processo where id = p_processo;
  if v_proc.id is null or v_proc.entidade_id <> v_perfil.entidade_id
     or not privado.perfil_ve_processo(v_perfil.id, v_proc.entidade_id, v_proc.unidade_id, v_proc.id) then
    raise exception 'Processo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  select * into v_modelo from public.modelo_documento where id = p_modelo;
  if v_modelo.id is null or not v_modelo.ativo or v_modelo.entidade_id <> v_perfil.entidade_id or v_perfil.area_id is null
     or (v_modelo.area_id is not null and v_modelo.area_id <> v_perfil.area_id) then
    raise exception 'Modelo não encontrado' using errcode = 'check_violation', hint = 'modelo_invalido';
  end if;
  select * into v_mv from public.modelo_documento_versao where modelo_id = v_modelo.id and versao = v_modelo.versao_atual;
  v_vals := jsonb_build_object(
    'nup', v_proc.nup,
    'orgao', (select o.sigla from public.orgao_externo o where o.id = v_proc.orgao_id),
    'numero_documento', coalesce(v_proc.numero_documento, 'documento recebido'),
    'assunto', v_proc.assunto,
    'prazo', to_char(v_proc.prazo, 'DD/MM/YYYY'),
    'unidade', (select u.sigla from public.unidade u where u.id = v_proc.unidade_id),
    'area', privado.caminho_area(v_perfil.area_id),
    'responsavel', v_perfil.nome_exibicao,
    'data', to_char(privado.hoje(), 'DD/MM/YYYY'));
  v_texto := v_mv.texto;
  foreach v_chave in array privado.variaveis_do_modelo() loop
    v_texto := regexp_replace(v_texto, '\{\{\s*' || v_chave || '\s*\}\}', replace(coalesce(v_vals ->> v_chave, ''), '\', '\\'), 'g');
  end loop;
  return query select v_mv.id, v_texto;
end $$;

-- ---------------------------------------------------------------- funções com a versão do modelo usada

-- Como na Fase 2.1, com a referência opcional à versão do modelo usada na minuta e no documento
-- (p_modelo_versao, sempre o último parâmetro, com padrão nulo). ler_documento passa a conferir a
-- visibilidade pelo próprio perfil (o perfil em uso), não pela soma dos perfis.

drop function public.despachar(uuid, uuid, text);
create function public.despachar(p_perfil uuid, p_processo uuid, p_texto text, p_modelo_versao uuid default null) returns uuid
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
  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por, modelo_versao_id)
  values (v_proc.entidade_id, v_proc.id, 'despacho', 'Despacho', v_perfil.area_id,
          privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao, btrim(p_texto), v_perfil.user_id,
          privado.versao_de_modelo_usavel(v_perfil, p_modelo_versao, 'despacho'))
  returning id into v_doc;
  -- Sem trecho do texto no andamento: o conteúdo só é lido por ler_documento (com registro).
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'despacho', jsonb_build_object(
    'documento_id', v_doc));
  return v_doc;
end $$;

drop function public.responder(uuid, uuid, text, uuid, integer, text);
create function public.responder(
  p_perfil uuid, p_processo uuid, p_texto text,
  p_rascunho uuid default null, p_versao integer default null, p_justificativa text default null,
  p_modelo_versao uuid default null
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

  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por, modelo_versao_id)
  values (v_proc.entidade_id, v_proc.id, 'oficio_resposta',
          format('Ofício nº %s/%s · %s/%s', lpad(v_numero::text, greatest(3, char_length(v_numero::text)), '0'), extract(year from v_hoje)::integer, v_entidade, v_unidade),
          v_perfil.area_id, privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao, btrim(p_texto), v_perfil.user_id,
          privado.versao_de_modelo_usavel(v_perfil, coalesce(p_modelo_versao, v_rasc.modelo_versao_id), 'oficio_resposta'))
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

drop function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text, uuid, integer);
create function public.salvar_rascunho(
  p_perfil uuid, p_processo uuid, p_tipo public.documento_tipo, p_texto text,
  p_rascunho uuid default null, p_versao integer default null, p_modelo_versao uuid default null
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
    insert into public.rascunho (entidade_id, processo_id, area_id, tipo, texto, autor_nome, criado_por, atualizado_por, modelo_versao_id)
    values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, p_tipo, btrim(p_texto), v_perfil.nome_exibicao, v_perfil.user_id, v_perfil.user_id,
            privado.versao_de_modelo_usavel(v_perfil, p_modelo_versao, p_tipo))
    returning id, versao into v_id, v_versao;
  else
    update public.rascunho
    set texto = btrim(p_texto), autor_nome = v_perfil.nome_exibicao, atualizado_por = v_perfil.user_id,
        atualizado_em = now(), versao = versao + 1,
        modelo_versao_id = coalesce(privado.versao_de_modelo_usavel(v_perfil, p_modelo_versao, p_tipo), modelo_versao_id)
    where id = v_atual.id
    returning id, versao into v_id, v_versao;
  end if;
  return jsonb_build_object('id', v_id, 'versao', v_versao);
end $$;

drop function public.finalizar_despacho(uuid, uuid, text, uuid, integer);
create function public.finalizar_despacho(
  p_perfil uuid, p_processo uuid, p_texto text, p_rascunho uuid default null, p_versao integer default null,
  p_modelo_versao uuid default null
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
  v_doc := public.despachar(p_perfil, v_proc.id, p_texto, coalesce(p_modelo_versao, v_rasc.modelo_versao_id));
  if v_rasc.id is not null then
    delete from public.rascunho where id = v_rasc.id;
  end if;
  return v_doc;
end $$;

create or replace function public.ler_documento(p_processo uuid, p_documento uuid, p_perfil uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_doc public.documento;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_doc from public.documento where id = p_documento and processo_id = p_processo;
  select * into v_proc from public.processo where id = v_doc.processo_id;
  -- Existência: o que o perfil em uso vê (os metadados). Conteúdo: só se o processo passou pela área dele.
  if v_doc.id is null or v_proc.entidade_id <> v_perfil.entidade_id
     or not privado.perfil_ve_processo(v_perfil.id, v_proc.entidade_id, v_proc.unidade_id, v_proc.id) then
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

revoke all on function public.despachar(uuid, uuid, text, uuid) from public, anon;
revoke all on function public.responder(uuid, uuid, text, uuid, integer, text, uuid) from public, anon;
revoke all on function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text, uuid, integer, uuid) from public, anon;
revoke all on function public.finalizar_despacho(uuid, uuid, text, uuid, integer, uuid) from public, anon;
grant execute on function public.despachar(uuid, uuid, text, uuid) to authenticated;
grant execute on function public.responder(uuid, uuid, text, uuid, integer, text, uuid) to authenticated;
grant execute on function public.salvar_rascunho(uuid, uuid, public.documento_tipo, text, uuid, integer, uuid) to authenticated;
grant execute on function public.finalizar_despacho(uuid, uuid, text, uuid, integer, uuid) to authenticated;

-- ---------------------------------------------------------------- apoio: processo que o perfil em uso vê

-- Processo visível pelo perfil (com área), sem travar e sem exigir que esteja aberto. Usado pelas
-- ferramentas da área (marcadores, anotação, acompanhamento), que valem também para concluídos.
create function privado.processo_visivel_na_area(p_perfil public.perfil, p_processo uuid) returns public.processo
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.processo;
begin
  select * into v from public.processo where id = p_processo;
  if v.id is null or v.entidade_id <> p_perfil.entidade_id
     or not privado.perfil_ve_processo(p_perfil.id, v.entidade_id, v.unidade_id, v.id) then
    raise exception 'Processo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if p_perfil.area_id is null or p_perfil.papel not in ('admin_entidade', 'diretor', 'area') then
    raise exception 'Escolha a área em que está' using errcode = 'insufficient_privilege', hint = 'sem_area';
  end if;
  return v;
end $$;
revoke all on function privado.processo_visivel_na_area(public.perfil, uuid) from public;

-- Perfil com área (as ferramentas são da área em que se está).
create function privado.perfil_com_area(p_perfil uuid) returns public.perfil
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.perfil;
begin
  v := privado.perfil_atuante(p_perfil);
  if v.area_id is null or v.papel not in ('admin_entidade', 'diretor', 'area') then
    raise exception 'Escolha a área em que está' using errcode = 'insufficient_privilege', hint = 'sem_area';
  end if;
  return v;
end $$;
revoke all on function privado.perfil_com_area(uuid) from public;

-- Listas de processos pedidas pela tela: no máximo uma página (as listas grandes se paginam no banco).
create function privado.limite_de_processos(p_processos uuid[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(cardinality(p_processos), 0) > 200 then
    raise exception 'Peça no máximo 200 processos de cada vez' using errcode = 'check_violation', hint = 'lista_grande';
  end if;
end $$;

-- ---------------------------------------------------------------- marcadores (importante 3)

create type public.cor_marcador as enum ('vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'cinza');

create table public.marcador (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null,
  area_id     uuid not null,
  nome        text not null check (char_length(btrim(nome)) between 2 and 40),
  cor         public.cor_marcador not null,
  ativo       boolean not null default true,
  criado_por  uuid references auth.users (id),
  criado_em   timestamptz not null default now(),
  unique (id, area_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
create unique index marcador_nome_unico on public.marcador (area_id, lower(btrim(nome)));
comment on table public.marcador is 'Marcador da área (nome e cor de uma paleta fixa). Só a área vê. Escrita só pelas funções.';
create trigger marcador_entidade_fixa before update on public.marcador
  for each row execute function privado.impede_troca_de_entidade();

-- Marcações atuais: vários marcadores por processo, cada um uma vez. A chave (marcador, área)
-- garante que o marcador é da mesma área da marcação.
create table public.processo_marcador (
  entidade_id uuid not null,
  processo_id uuid not null,
  area_id     uuid not null,
  marcador_id uuid not null,
  texto       text check (char_length(texto) <= 200),
  marcado_por uuid references auth.users (id),
  marcado_em  timestamptz not null default now(),
  primary key (processo_id, marcador_id),
  foreign key (marcador_id, area_id) references public.marcador (id, area_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
create index processo_marcador_area on public.processo_marcador (area_id, marcador_id);

-- Histórico imutável das marcações, com o nome e a cor do momento.
create table public.marcador_evento (
  id           uuid primary key default gen_random_uuid(),
  entidade_id  uuid not null,
  processo_id  uuid not null,
  area_id      uuid not null,
  marcador_id  uuid not null,
  evento       text not null check (evento in ('marcado', 'texto_alterado', 'desmarcado', 'marcador_desativado')),
  nome         text not null,
  cor          public.cor_marcador not null,
  texto        text,
  usuario_id   uuid references auth.users (id),
  usuario_nome text not null,
  em           timestamptz not null default now(),
  ordem        bigint generated always as identity,
  foreign key (marcador_id, area_id) references public.marcador (id, area_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id)
);
create index marcador_evento_processo on public.marcador_evento (processo_id, area_id, ordem);
create trigger marcador_evento_imutavel before update or delete on public.marcador_evento
  for each row execute function privado.impede_alteracao();
create trigger marcador_evento_sem_truncate before truncate on public.marcador_evento
  for each statement execute function privado.impede_alteracao();

-- Marcador da área do perfil, com trava na linha: compartilhada para marcar/desmarcar (várias
-- marcações ao mesmo tempo) e exclusiva para alterar/desativar. Quem marca espera a desativação
-- ou a mudança de nome/cor terminar e relê o marcador já atualizado (ativo, nome e cor), então
-- nunca fica marcação de marcador desativado nem evento com nome antigo.
create function privado.marcador_da_area(p_perfil public.perfil, p_marcador uuid, p_exclusiva boolean) returns public.marcador
language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.marcador;
begin
  if p_exclusiva then
    select * into v from public.marcador where id = p_marcador and area_id = p_perfil.area_id for update;
  else
    select * into v from public.marcador where id = p_marcador and area_id = p_perfil.area_id for share;
  end if;
  if v.id is null then
    raise exception 'Marcador não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return v;
end $$;
revoke all on function privado.marcador_da_area(public.perfil, uuid, boolean) from public;

create function public.criar_marcador(p_perfil uuid, p_nome text, p_cor public.cor_marcador) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_id uuid;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  if char_length(btrim(coalesce(p_nome, ''))) < 2 or p_cor is null then
    raise exception 'Dê nome e cor ao marcador' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  if exists (select 1 from public.marcador m where m.area_id = v_perfil.area_id and lower(btrim(m.nome)) = lower(btrim(p_nome))) then
    raise exception 'A área já tem um marcador com esse nome' using errcode = 'unique_violation', hint = 'marcador_repetido';
  end if;
  begin
    insert into public.marcador (entidade_id, area_id, nome, cor, criado_por)
    values (v_perfil.entidade_id, v_perfil.area_id, btrim(p_nome), p_cor, v_perfil.user_id)
    returning id into v_id;
  exception when unique_violation then  -- outra pessoa criou o mesmo nome ao mesmo tempo
    raise exception 'A área já tem um marcador com esse nome' using errcode = 'unique_violation', hint = 'marcador_repetido';
  end;
  return v_id;
end $$;

create function public.alterar_marcador(p_perfil uuid, p_marcador uuid, p_nome text, p_cor public.cor_marcador) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_m public.marcador;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_m := privado.marcador_da_area(v_perfil, p_marcador, true);
  if char_length(btrim(coalesce(p_nome, ''))) < 2 or p_cor is null then
    raise exception 'Dê nome e cor ao marcador' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  if exists (select 1 from public.marcador m where m.area_id = v_perfil.area_id and m.id <> v_m.id
             and lower(btrim(m.nome)) = lower(btrim(p_nome))) then
    raise exception 'A área já tem um marcador com esse nome' using errcode = 'unique_violation', hint = 'marcador_repetido';
  end if;
  begin
    update public.marcador set nome = btrim(p_nome), cor = p_cor where id = v_m.id;
  exception when unique_violation then
    raise exception 'A área já tem um marcador com esse nome' using errcode = 'unique_violation', hint = 'marcador_repetido';
  end;
end $$;

-- Desativar tira as marcações atuais (com evento); o histórico fica. Reativar volta a permitir marcar.
create function public.ativar_marcador(p_perfil uuid, p_marcador uuid, p_ativo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_m public.marcador;
  v_pm public.processo_marcador;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_m := privado.marcador_da_area(v_perfil, p_marcador, true);
  update public.marcador set ativo = coalesce(p_ativo, false) where id = v_m.id;
  if not coalesce(p_ativo, false) then
    for v_pm in delete from public.processo_marcador where marcador_id = v_m.id returning * loop
      insert into public.marcador_evento (entidade_id, processo_id, area_id, marcador_id, evento, nome, cor, texto, usuario_id, usuario_nome)
      values (v_pm.entidade_id, v_pm.processo_id, v_pm.area_id, v_m.id, 'marcador_desativado', v_m.nome, v_m.cor, v_pm.texto,
              v_perfil.user_id, v_perfil.nome_exibicao);
    end loop;
  end if;
end $$;

-- Marcar (ou mudar o texto de uma marcação já feita).
create function public.marcar(p_perfil uuid, p_processo uuid, p_marcador uuid, p_texto text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_m public.marcador;
  v_atual public.processo_marcador;
  v_texto text := nullif(btrim(coalesce(p_texto, '')), '');
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_proc := privado.processo_visivel_na_area(v_perfil, p_processo);
  -- Trava compartilhada: espera desativação/alteração em curso e confere o estado já gravado.
  v_m := privado.marcador_da_area(v_perfil, p_marcador, false);
  if not v_m.ativo then
    raise exception 'Marcador desativado' using errcode = 'check_violation', hint = 'marcador_inativo';
  end if;
  -- Duas pessoas marcando o mesmo processo ao mesmo tempo: uma insere, a outra cai na atualização.
  insert into public.processo_marcador (entidade_id, processo_id, area_id, marcador_id, texto, marcado_por)
  values (v_proc.entidade_id, v_proc.id, v_m.area_id, v_m.id, v_texto, v_perfil.user_id)
  on conflict (processo_id, marcador_id) do nothing;
  if found then
    insert into public.marcador_evento (entidade_id, processo_id, area_id, marcador_id, evento, nome, cor, texto, usuario_id, usuario_nome)
    values (v_proc.entidade_id, v_proc.id, v_m.area_id, v_m.id, 'marcado', v_m.nome, v_m.cor, v_texto, v_perfil.user_id, v_perfil.nome_exibicao);
    return;
  end if;
  select * into v_atual from public.processo_marcador where processo_id = v_proc.id and marcador_id = v_m.id for update;
  if v_atual.texto is distinct from v_texto then
    update public.processo_marcador set texto = v_texto, marcado_por = v_perfil.user_id, marcado_em = now()
    where processo_id = v_proc.id and marcador_id = v_m.id;
    insert into public.marcador_evento (entidade_id, processo_id, area_id, marcador_id, evento, nome, cor, texto, usuario_id, usuario_nome)
    values (v_proc.entidade_id, v_proc.id, v_m.area_id, v_m.id, 'texto_alterado', v_m.nome, v_m.cor, v_texto, v_perfil.user_id, v_perfil.nome_exibicao);
  end if;
end $$;

create function public.desmarcar(p_perfil uuid, p_processo uuid, p_marcador uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_m public.marcador;
  v_pm public.processo_marcador;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_proc := privado.processo_visivel_na_area(v_perfil, p_processo);
  v_m := privado.marcador_da_area(v_perfil, p_marcador, false);
  delete from public.processo_marcador where processo_id = v_proc.id and marcador_id = v_m.id returning * into v_pm;
  if v_pm.processo_id is not null then
    insert into public.marcador_evento (entidade_id, processo_id, area_id, marcador_id, evento, nome, cor, texto, usuario_id, usuario_nome)
    values (v_proc.entidade_id, v_proc.id, v_m.area_id, v_m.id, 'desmarcado', v_m.nome, v_m.cor, v_pm.texto, v_perfil.user_id, v_perfil.nome_exibicao);
  end if;
end $$;

-- Marcadores da área em que se está (p_todos inclui os desativados, para a gestão).
create function public.marcadores(p_perfil uuid, p_todos boolean default false)
returns table (id uuid, nome text, cor public.cor_marcador, ativo boolean, em_uso integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select m.id, m.nome, m.cor, m.ativo,
           (select count(*)::integer from public.processo_marcador pm join public.processo p on p.id = pm.processo_id
            where pm.marcador_id = m.id and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id))
    from public.marcador m
    where m.area_id = v_perfil.area_id and (p_todos or m.ativo)
    order by m.nome;
end $$;

-- Marcações da área nos processos pedidos (a página que está na tela: até 200), só nos que o perfil vê.
-- Uma linha por processo, com os marcadores agrupados em JSON: no máximo 200 linhas, qualquer que
-- seja o número de marcadores por processo (o limite de 1.000 linhas da API nunca corta marcadores).
create function public.marcacoes(p_perfil uuid, p_processos uuid[])
returns table (processo_id uuid, marcadores jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  perform privado.limite_de_processos(p_processos);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select pm.processo_id,
           jsonb_agg(jsonb_build_object('marcador_id', m.id, 'nome', m.nome, 'cor', m.cor, 'texto', pm.texto, 'marcado_em', pm.marcado_em)
                     order by m.nome, m.id)
    from public.processo_marcador pm
    join public.marcador m on m.id = pm.marcador_id
    join public.processo p on p.id = pm.processo_id
    where pm.area_id = v_perfil.area_id and pm.processo_id = any (p_processos)
      and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id)
    group by pm.processo_id
    order by pm.processo_id;
end $$;

-- Processos da área do perfil em uso marcados com um marcador da área (para o filtro do Controle).
create function privado.processos_com_marcador(p_perfil uuid, p_marcador uuid) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select pm.processo_id from public.processo_marcador pm
    where pm.marcador_id = p_marcador and pm.area_id = v_perfil.area_id;
end $$;
revoke all on function privado.processos_com_marcador(uuid, uuid) from public;
grant execute on function privado.processos_com_marcador(uuid, uuid) to authenticated;

-- Controle filtrado por marcador, no banco: o app pagina e conta como na própria visão (sem
-- trazer a lista de processos marcados para a tela). security invoker: o RLS de vw_controle vale.
create function public.controle_com_marcador(p_perfil uuid, p_marcador uuid) returns setof public.vw_controle
language sql stable security invoker set search_path = '' as $$
  select c.* from public.vw_controle c
  where c.id in (select privado.processos_com_marcador(p_perfil, p_marcador));
$$;

-- Histórico dos marcadores da área num processo (inclui marcadores desativados).
create function public.historico_marcadores(p_perfil uuid, p_processo uuid)
returns table (evento text, nome text, cor public.cor_marcador, texto text, usuario_nome text, em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_proc := privado.processo_visivel_na_area(v_perfil, p_processo);
  return query
    select e.evento, e.nome, e.cor, e.texto, e.usuario_nome, e.em
    from public.marcador_evento e
    where e.processo_id = v_proc.id and e.area_id = v_perfil.area_id
    order by e.em desc, e.ordem desc;
end $$;

-- ---------------------------------------------------------------- anotação (importante 2)

-- Recado interno da área sobre o processo: um por área e processo, fora dos autos. Continua
-- quando o processo sai e volta. Nunca aparece no andamento, para outras áreas ou para o monitor.
create table public.anotacao (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null,
  processo_id      uuid not null,
  area_id          uuid not null,
  texto            text not null check (char_length(texto) between 1 and 2000),
  prioridade       boolean not null default false,
  versao           integer not null default 1,
  criado_por       uuid references auth.users (id),
  criado_nome      text not null,
  criado_em        timestamptz not null default now(),
  atualizado_por   uuid references auth.users (id),
  atualizado_nome  text not null,
  atualizado_em    timestamptz not null default now(),
  unique (processo_id, area_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
comment on table public.anotacao is 'Anotação interna da área (fora dos autos). Só a área lê, por public.anotacao_da_area. Escrita só pelas funções.';
create trigger anotacao_entidade_fixa before update on public.anotacao
  for each row execute function privado.impede_troca_de_entidade();

-- Grava a anotação como a pessoa a abriu (p_anotacao/p_versao; ambos nulos = nova). Confere
-- identidade e versão juntas: se outra pessoa da área gravou ou removeu antes, anotacao_alterada.
create function public.salvar_anotacao(
  p_perfil uuid, p_processo uuid, p_texto text, p_prioridade boolean default false,
  p_anotacao uuid default null, p_versao integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_atual public.anotacao;
  v_id uuid;
  v_versao integer;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_proc := privado.processo_visivel_na_area(v_perfil, p_processo);
  if char_length(btrim(coalesce(p_texto, ''))) < 1 then
    raise exception 'Escreva a anotação' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  select * into v_atual from public.anotacao where processo_id = v_proc.id and area_id = v_perfil.area_id for update;
  if v_atual.id is distinct from p_anotacao or v_atual.versao is distinct from p_versao then
    raise exception 'Outra pessoa da área alterou ou removeu a anotação' using errcode = 'check_violation', hint = 'anotacao_alterada';
  end if;
  if v_atual.id is null then
    insert into public.anotacao (entidade_id, processo_id, area_id, texto, prioridade, criado_por, criado_nome, atualizado_por, atualizado_nome)
    values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, btrim(p_texto), coalesce(p_prioridade, false),
            v_perfil.user_id, v_perfil.nome_exibicao, v_perfil.user_id, v_perfil.nome_exibicao)
    returning id, versao into v_id, v_versao;
  else
    update public.anotacao
    set texto = btrim(p_texto), prioridade = coalesce(p_prioridade, false), versao = versao + 1,
        atualizado_por = v_perfil.user_id, atualizado_nome = v_perfil.nome_exibicao, atualizado_em = now()
    where id = v_atual.id
    returning id, versao into v_id, v_versao;
  end if;
  return jsonb_build_object('id', v_id, 'versao', v_versao);
end $$;

create function public.remover_anotacao(p_perfil uuid, p_anotacao uuid, p_versao integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_atual public.anotacao;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  select * into v_atual from public.anotacao where id = p_anotacao for update;
  if v_atual.id is not null and v_atual.area_id is distinct from v_perfil.area_id then
    raise exception 'Anotação não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_atual.id is null or v_atual.versao is distinct from p_versao then
    raise exception 'Outra pessoa da área alterou ou removeu a anotação' using errcode = 'check_violation', hint = 'anotacao_alterada';
  end if;
  perform privado.processo_visivel_na_area(v_perfil, v_atual.processo_id);
  delete from public.anotacao where id = v_atual.id;
end $$;

-- Anotações da área nos processos pedidos (a página que está na tela: até 200), só nos que o perfil vê.
create function public.anotacoes(p_perfil uuid, p_processos uuid[])
returns table (id uuid, processo_id uuid, texto text, prioridade boolean, versao integer,
               criado_nome text, criado_em timestamptz, atualizado_nome text, atualizado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  perform privado.limite_de_processos(p_processos);
  if v_perfil.area_id is null or v_perfil.papel not in ('admin_entidade', 'diretor', 'area') then
    return;
  end if;
  return query
    select a.id, a.processo_id, a.texto, a.prioridade, a.versao, a.criado_nome, a.criado_em, a.atualizado_nome, a.atualizado_em
    from public.anotacao a join public.processo p on p.id = a.processo_id
    where a.area_id = v_perfil.area_id and a.processo_id = any (p_processos)
      and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id);
end $$;

-- Alerta do Controle: quantos processos abertos na área têm anotação prioritária (contado no banco).
create function public.contar_anotacoes_prioritarias(p_perfil uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null or v_perfil.papel not in ('admin_entidade', 'diretor', 'area') then
    return 0;
  end if;
  return (select count(*)::integer
          from public.anotacao a
          join public.processo_area pa on pa.processo_id = a.processo_id and pa.area_id = a.area_id and pa.aberta
          where a.area_id = v_perfil.area_id and a.prioridade);
end $$;

-- ---------------------------------------------------------------- relacionar processos (bloqueante 2)

create table public.processo_relacionado (
  id              uuid primary key default gen_random_uuid(),
  entidade_id     uuid not null,
  processo_a      uuid not null,   -- o menor id do par: o vínculo não tem sentido
  processo_b      uuid not null,
  criado_por      uuid references auth.users (id),
  criado_area_id  uuid not null,
  criado_em       timestamptz not null default now(),
  desfeito_em     timestamptz,
  desfeito_por    uuid references auth.users (id),
  desfeito_area_id uuid,
  check (processo_a < processo_b),
  check ((desfeito_em is null) = (desfeito_area_id is null)),
  foreign key (processo_a, entidade_id) references public.processo (id, entidade_id),
  foreign key (processo_b, entidade_id) references public.processo (id, entidade_id),
  foreign key (criado_area_id, entidade_id) references public.area (id, entidade_id),
  foreign key (desfeito_area_id, entidade_id) references public.area (id, entidade_id)
);
comment on table public.processo_relacionado is 'Vínculo entre dois processos da mesma entidade, sem hierarquia. Desfazer marca a data; nunca se apaga. Escrita só pelas funções.';
create unique index relacionamento_ativo_unico on public.processo_relacionado (processo_a, processo_b) where desfeito_em is null;
create index relacionamento_b on public.processo_relacionado (processo_b);

-- Só se registra o desfazer (uma vez); o resto do vínculo é imutável.
create function privado.relacionamento_so_desfaz() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'O vínculo entre processos não é apagado' using errcode = 'insufficient_privilege', hint = 'registro_imutavel';
  end if;
  if old.desfeito_em is not null
     or (new.id, new.entidade_id, new.processo_a, new.processo_b, new.criado_por, new.criado_area_id, new.criado_em)
        is distinct from (old.id, old.entidade_id, old.processo_a, old.processo_b, old.criado_por, old.criado_area_id, old.criado_em) then
    raise exception 'O vínculo entre processos só pode ser desfeito' using errcode = 'insufficient_privilege', hint = 'registro_imutavel';
  end if;
  return new;
end $$;
revoke all on function privado.relacionamento_so_desfaz() from public;
create trigger relacionamento_imutavel before update or delete on public.processo_relacionado
  for each row execute function privado.relacionamento_so_desfaz();
create trigger relacionamento_sem_truncate before truncate on public.processo_relacionado
  for each statement execute function privado.impede_alteracao();

-- Relacionar: o perfil em uso precisa ver os dois processos e ter o de origem aberto na área.
-- Processo sem acesso responde como inexistente. Os dois são travados em ordem fixa.
create function public.relacionar(p_perfil uuid, p_processo uuid, p_outro uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_outro public.processo;
  v_id uuid;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  if p_processo is null or p_outro is null or p_processo = p_outro then
    raise exception 'Escolha outro processo para relacionar' using errcode = 'check_violation', hint = 'relacionamento_invalido';
  end if;
  perform 1 from public.processo where id in (p_processo, p_outro) order by id for update;
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if (privado.linha_aberta(v_proc.id, v_perfil.area_id)).processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  select * into v_outro from public.processo where id = p_outro;
  if v_outro.id is null or v_outro.entidade_id <> v_proc.entidade_id
     or not privado.perfil_ve_processo(v_perfil.id, v_outro.entidade_id, v_outro.unidade_id, v_outro.id) then
    raise exception 'Processo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if exists (select 1 from public.processo_relacionado r
             where r.processo_a = least(v_proc.id, v_outro.id) and r.processo_b = greatest(v_proc.id, v_outro.id)
               and r.desfeito_em is null) then
    raise exception 'Os processos já estão relacionados' using errcode = 'unique_violation', hint = 'ja_relacionado';
  end if;
  insert into public.processo_relacionado (entidade_id, processo_a, processo_b, criado_por, criado_area_id)
  values (v_proc.entidade_id, least(v_proc.id, v_outro.id), greatest(v_proc.id, v_outro.id), v_perfil.user_id, v_perfil.area_id)
  returning id into v_id;
  -- Andamento (visível a quem vê cada processo): só o NUP do outro. Data, autor e área do evento
  -- são a auditoria do próprio processo; o id do vínculo e os dados do outro processo, não.
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'relacionado', jsonb_build_object('nup', v_outro.nup));
  perform privado.registrar_andamento(v_perfil, v_outro.id, 'relacionado', jsonb_build_object('nup', v_proc.nup));
  return v_id;
end $$;

-- Desfazer: o perfil em uso precisa ver os dois e ter um deles aberto na área. Registro nos dois.
create function public.desfazer_relacionamento(p_perfil uuid, p_relacionamento uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_rel public.processo_relacionado;
  v_a public.processo;
  v_b public.processo;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  select * into v_rel from public.processo_relacionado where id = p_relacionamento;
  if v_rel.id is null or v_rel.entidade_id <> v_perfil.entidade_id then
    raise exception 'Vínculo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  perform 1 from public.processo where id in (v_rel.processo_a, v_rel.processo_b) order by id for update;
  select * into v_rel from public.processo_relacionado where id = p_relacionamento for update;
  select * into v_a from public.processo where id = v_rel.processo_a;
  select * into v_b from public.processo where id = v_rel.processo_b;
  if not privado.perfil_ve_processo(v_perfil.id, v_a.entidade_id, v_a.unidade_id, v_a.id)
     or not privado.perfil_ve_processo(v_perfil.id, v_b.entidade_id, v_b.unidade_id, v_b.id) then
    raise exception 'Vínculo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_rel.desfeito_em is not null then
    raise exception 'Este vínculo já foi desfeito' using errcode = 'check_violation', hint = 'relacionamento_desfeito';
  end if;
  if (privado.linha_aberta(v_a.id, v_perfil.area_id)).processo_id is null
     and (privado.linha_aberta(v_b.id, v_perfil.area_id)).processo_id is null then
    raise exception 'Nenhum dos processos está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  update public.processo_relacionado
  set desfeito_em = now(), desfeito_por = v_perfil.user_id, desfeito_area_id = v_perfil.area_id
  where id = v_rel.id;
  perform privado.registrar_andamento(v_perfil, v_a.id, 'relacionamento_desfeito', jsonb_build_object('nup', v_b.nup));
  perform privado.registrar_andamento(v_perfil, v_b.id, 'relacionamento_desfeito', jsonb_build_object('nup', v_a.nup));
end $$;

-- Relacionados de um processo (vínculos ativos). Assunto e situação só se o perfil em uso vê o outro.
create function public.relacionados(p_perfil uuid, p_processo uuid)
returns table (id uuid, outro_id uuid, nup text, com_acesso boolean, assunto text, concluido_em date, prazo date,
               criado_em timestamptz, area_caminho text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_proc from public.processo where id = p_processo;
  if v_proc.id is null or v_proc.entidade_id <> v_perfil.entidade_id
     or not privado.perfil_ve_processo(v_perfil.id, v_proc.entidade_id, v_proc.unidade_id, v_proc.id) then
    raise exception 'Processo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return query
    with r as (
      select x.id, case when x.processo_a = v_proc.id then x.processo_b else x.processo_a end as outro, x.criado_em, x.criado_area_id
      from public.processo_relacionado x
      where (x.processo_a = v_proc.id or x.processo_b = v_proc.id) and x.desfeito_em is null
    ), v as (
      select r.*, o.nup, privado.perfil_ve_processo(v_perfil.id, o.entidade_id, o.unidade_id, o.id) as ve, o.assunto, o.concluido_em, o.prazo
      from r join public.processo o on o.id = r.outro
    )
    -- Sem acesso ao outro processo: só o NUP e com_acesso = false. Nada que identifique o processo
    -- ou o vínculo (ids), quando nem quem o relacionou (quem não vê o outro também não desfaz).
    select case when v.ve then v.id end, case when v.ve then v.outro end, v.nup, v.ve,
           case when v.ve then v.assunto end, case when v.ve then v.concluido_em end, case when v.ve then v.prazo end,
           case when v.ve then v.criado_em end, case when v.ve then privado.caminho_area(v.criado_area_id) end
    from v order by v.criado_em, v.id;
end $$;

-- Busca, pelo NUP, um processo que o perfil em uso pode relacionar (vê). Não revela os demais.
create function public.processo_por_nup(p_perfil uuid, p_nup text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_id uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select p.id into v_id from public.processo p
  where p.entidade_id = v_perfil.entidade_id and p.nup = upper(btrim(coalesce(p_nup, '')))
    and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id);
  return v_id;
end $$;

-- ---------------------------------------------------------------- acompanhamento especial (importante 4)

create table public.grupo_acompanhamento (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null,
  area_id     uuid not null,
  nome        text not null check (char_length(btrim(nome)) between 2 and 60),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (id, area_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
create unique index grupo_acompanhamento_nome on public.grupo_acompanhamento (area_id, lower(btrim(nome)));
create trigger grupo_acompanhamento_entidade_fixa before update on public.grupo_acompanhamento
  for each row execute function privado.impede_troca_de_entidade();

create table public.acompanhamento (
  id          uuid primary key default gen_random_uuid(),
  entidade_id uuid not null,
  area_id     uuid not null,
  processo_id uuid not null,
  grupo_id    uuid,
  observacao  text check (char_length(observacao) <= 500),
  criado_por  uuid references auth.users (id),
  criado_em   timestamptz not null default now(),
  unique (area_id, processo_id),
  foreign key (grupo_id, area_id) references public.grupo_acompanhamento (id, area_id),
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (area_id, entidade_id) references public.area (id, entidade_id)
);
comment on table public.acompanhamento is 'Acompanhamento especial: processos que a área quer seguir. Não amplia acesso: a visibilidade é conferida a cada consulta. Escrita só pelas funções.';
create trigger acompanhamento_entidade_fixa before update on public.acompanhamento
  for each row execute function privado.impede_troca_de_entidade();

create function privado.grupo_da_area(p_perfil public.perfil, p_grupo uuid) returns public.grupo_acompanhamento
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.grupo_acompanhamento;
begin
  if p_grupo is null then
    return null;
  end if;
  select * into v from public.grupo_acompanhamento where id = p_grupo;
  if v.id is null or v.area_id is distinct from p_perfil.area_id then
    raise exception 'Grupo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return v;
end $$;
revoke all on function privado.grupo_da_area(public.perfil, uuid) from public;

create function public.criar_grupo_acompanhamento(p_perfil uuid, p_nome text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_id uuid;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  if char_length(btrim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome ao grupo' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  if exists (select 1 from public.grupo_acompanhamento g where g.area_id = v_perfil.area_id and lower(btrim(g.nome)) = lower(btrim(p_nome))) then
    raise exception 'A área já tem um grupo com esse nome' using errcode = 'unique_violation', hint = 'grupo_repetido';
  end if;
  insert into public.grupo_acompanhamento (entidade_id, area_id, nome) values (v_perfil.entidade_id, v_perfil.area_id, btrim(p_nome))
  returning id into v_id;
  return v_id;
end $$;

-- Renomear e/ou ativar/desativar um grupo; as associações ficam.
create function public.alterar_grupo_acompanhamento(p_perfil uuid, p_grupo uuid, p_nome text, p_ativo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_g public.grupo_acompanhamento;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_g := privado.grupo_da_area(v_perfil, p_grupo);
  if v_g.id is null then
    raise exception 'Grupo não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if char_length(btrim(coalesce(p_nome, ''))) < 2 then
    raise exception 'Dê um nome ao grupo' using errcode = 'check_violation', hint = 'texto_vazio';
  end if;
  if exists (select 1 from public.grupo_acompanhamento g where g.area_id = v_perfil.area_id and g.id <> v_g.id
             and lower(btrim(g.nome)) = lower(btrim(p_nome))) then
    raise exception 'A área já tem um grupo com esse nome' using errcode = 'unique_violation', hint = 'grupo_repetido';
  end if;
  update public.grupo_acompanhamento set nome = btrim(p_nome), ativo = coalesce(p_ativo, ativo) where id = v_g.id;
end $$;

-- Acompanhar (ou mudar grupo/observação). Só processos que o perfil em uso vê.
create function public.acompanhar(p_perfil uuid, p_processo uuid, p_grupo uuid default null, p_observacao text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_g public.grupo_acompanhamento;
  v_id uuid;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  v_proc := privado.processo_visivel_na_area(v_perfil, p_processo);
  v_g := privado.grupo_da_area(v_perfil, p_grupo);
  if v_g.id is not null and not v_g.ativo then
    raise exception 'Grupo desativado' using errcode = 'check_violation', hint = 'grupo_inativo';
  end if;
  insert into public.acompanhamento (entidade_id, area_id, processo_id, grupo_id, observacao, criado_por)
  values (v_proc.entidade_id, v_perfil.area_id, v_proc.id, v_g.id, nullif(btrim(coalesce(p_observacao, '')), ''), v_perfil.user_id)
  on conflict (area_id, processo_id) do update set grupo_id = excluded.grupo_id, observacao = excluded.observacao
  returning id into v_id;
  return v_id;
end $$;

create function public.deixar_de_acompanhar(p_perfil uuid, p_processo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_com_area(p_perfil);
  delete from public.acompanhamento where area_id = v_perfil.area_id and processo_id = p_processo;
end $$;

create function public.grupos_acompanhamento(p_perfil uuid)
returns table (id uuid, nome text, ativo boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  return query select g.id, g.nome, g.ativo from public.grupo_acompanhamento g
    where g.area_id = v_perfil.area_id order by g.ativo desc, g.nome;
end $$;

-- Acompanhamentos da área: a visibilidade é conferida agora; o que a área deixou de ver some.
-- p_processo opcional (para a tela do processo).
create function public.acompanhamentos(p_perfil uuid, p_processo uuid default null)
returns table (processo_id uuid, nup text, assunto text, prazo date, concluido_em date,
               grupo_id uuid, grupo_nome text, grupo_ativo boolean, observacao text, criado_em timestamptz,
               abertas text[], retornos integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select p.id, p.nup, p.assunto, p.prazo, p.concluido_em, g.id, g.nome, g.ativo, a.observacao, a.criado_em,
           coalesce((select array_agg(privado.caminho_area(pa.area_id) order by privado.caminho_area(pa.area_id))
                     from public.processo_area pa where pa.processo_id = p.id and pa.aberta), '{}'),
           (select count(*)::integer from public.retorno_programado r where r.processo_id = p.id and r.situacao = 'pendente')
    from public.acompanhamento a
    join public.processo p on p.id = a.processo_id
    left join public.grupo_acompanhamento g on g.id = a.grupo_id
    where a.area_id = v_perfil.area_id and (p_processo is null or a.processo_id = p_processo)
      and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id)
    order by g.nome nulls first, p.prazo nulls last, p.nup, p.id;
end $$;

-- ---------------------------------------------------------------- acesso

-- Sem leitura direta: tudo sai por funções que recebem o perfil em uso (como o rascunho).
alter table public.modelo_documento        enable row level security;
alter table public.modelo_documento_versao enable row level security;
alter table public.marcador                enable row level security;
alter table public.processo_marcador       enable row level security;
alter table public.marcador_evento         enable row level security;
alter table public.anotacao                enable row level security;
alter table public.processo_relacionado    enable row level security;
alter table public.grupo_acompanhamento    enable row level security;
alter table public.acompanhamento          enable row level security;
revoke all on table public.modelo_documento, public.modelo_documento_versao, public.marcador, public.processo_marcador,
  public.marcador_evento, public.anotacao, public.processo_relacionado, public.grupo_acompanhamento, public.acompanhamento
  from anon, authenticated;

revoke all on function privado.variaveis_do_modelo() from public;
revoke all on function privado.validar_texto_modelo(text) from public;
revoke all on function privado.pode_gerir_modelo(public.perfil, public.modelo_documento) from public;
revoke all on function privado.versao_de_modelo_usavel(public.perfil, uuid, public.documento_tipo) from public;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.criar_modelo(uuid, public.documento_tipo, text, text, boolean)',
    'public.alterar_modelo(uuid, uuid, text, text, integer)',
    'public.ativar_modelo(uuid, uuid, boolean)',
    'public.modelos(uuid, public.documento_tipo, boolean)',
    'public.versoes_do_modelo(uuid, uuid)',
    'public.aplicar_modelo(uuid, uuid, uuid)',
    'public.criar_marcador(uuid, text, public.cor_marcador)',
    'public.alterar_marcador(uuid, uuid, text, public.cor_marcador)',
    'public.ativar_marcador(uuid, uuid, boolean)',
    'public.marcar(uuid, uuid, uuid, text)',
    'public.desmarcar(uuid, uuid, uuid)',
    'public.marcadores(uuid, boolean)',
    'public.marcacoes(uuid, uuid[])',
    'public.historico_marcadores(uuid, uuid)',
    'public.salvar_anotacao(uuid, uuid, text, boolean, uuid, integer)',
    'public.remover_anotacao(uuid, uuid, integer)',
    'public.anotacoes(uuid, uuid[])', 'public.contar_anotacoes_prioritarias(uuid)', 'public.controle_com_marcador(uuid, uuid)',
    'public.relacionar(uuid, uuid, uuid)',
    'public.desfazer_relacionamento(uuid, uuid)',
    'public.relacionados(uuid, uuid)',
    'public.processo_por_nup(uuid, text)',
    'public.criar_grupo_acompanhamento(uuid, text)',
    'public.alterar_grupo_acompanhamento(uuid, uuid, text, boolean)',
    'public.acompanhar(uuid, uuid, uuid, text)',
    'public.deixar_de_acompanhar(uuid, uuid)',
    'public.grupos_acompanhamento(uuid)',
    'public.acompanhamentos(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
