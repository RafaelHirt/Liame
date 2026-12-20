-- Fase 2.3 · Usabilidade do dia a dia (aprovada com ajustes pelo Codex em 20/12/2026).
-- Migração ADITIVA: colunas no fim das views (mesmos nomes, tipos e ordem das existentes,
-- security_invoker mantido), funções de leitura das pendências da área e a função
-- assumir_processo. Nenhuma tabela nova, nenhuma regra de acesso afrouxada.

-- ---------------------------------------------------------------- busca normalizada

-- Chave de busca: minúsculas, sem acentos e só com letras e dígitos ("Ofício nº 2.184/2026" →
-- "oficion21842026"; "LIA-2026.000412" → "lia2026000412"). Nulo ou sem letras e dígitos: nulo.
-- Independente da configuração regional do banco: nada de lower(); uma tabela fixa leva A–Z e as
-- letras acentuadas do português para a–z, e o resto (fora de a–z e 0–9) sai. O app usa a mesma
-- tabela (src/lib/busca.ts), conferida pelos mesmos exemplos (tests/fixtures/chave-busca.json).
create function privado.chave_busca(p_texto text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select nullif(
    regexp_replace(
      translate(p_texto,
        'ABCDEFGHIJKLMNOPQRSTUVWXYZÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
        'abcdefghijklmnopqrstuvwxyzaaaaaaaaaaaaeeeeeeeeiiiiiiiioooooooooouuuuuuuuccnnyyy'),
      '[^0-9a-z]', '', 'g'),
    '')
$$;
revoke all on function privado.chave_busca(text) from public;
grant execute on function privado.chave_busca(text) to authenticated;

-- vw_processo: duas chaves separadas no fim (nunca um campo só com tudo junto).
create or replace view public.vw_processo with (security_invoker = true) as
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
    as ultima_movimentacao,
  -- Fase 2.3
  privado.chave_busca(p.nup) as nup_busca,
  privado.chave_busca(p.numero_documento) as numero_busca
from public.processo p
join public.orgao_externo o on o.id = p.orgao_id
join public.unidade u on u.id = p.unidade_id;

-- ---------------------------------------------------------------- parado na área

-- Atos que contam como trabalho da área (lista fechada). Abrir/receber, atribuir, marcador,
-- anotação, relacionar, acompanhar, cobrança do monitor e atos de outras áreas não reiniciam.
create function privado.ato_relevante(p_acao public.acao_andamento) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_acao in ('autuado', 'encaminhado', 'tramitado', 'despacho', 'ciencia', 'concluido_area',
                    'respondido', 'reaberto', 'retorno_prorrogado', 'retorno_cancelado', 'conclusao_excepcional')
$$;
revoke all on function privado.ato_relevante(public.acao_andamento) from public;
grant execute on function privado.ato_relevante(public.acao_andamento) to authenticated;

-- Desde quando a área está parada no ciclo atual: o mais recente entre a abertura do ciclo
-- (entrada do ciclo atual) e o último ato relevante da própria área nesse ciclo.
-- security invoker: o andamento lido é o que o RLS mostra a quem consulta (que vê o processo).
-- O início do ciclo é a entrada registrada em evento_area para o ciclo atual: aberta_em não é
-- renovada quando um novo ciclo começa com a linha ainda aberta (devolução de retorno à área que
-- manteve o processo aberto, conhecimento que vira providências, redistribuição para quem já
-- participava). Sem evento (dados antigos), vale aberta_em.
create function privado.parado_desde(p_processo uuid, p_area uuid, p_ciclo integer, p_aberta_em timestamptz)
returns timestamptz
language sql stable set search_path = '' as $$
  with inicio as (
    select coalesce((
      select max(e.em) from public.evento_area e
      where e.processo_id = p_processo and e.area_id = p_area and e.ciclo = p_ciclo and e.evento = 'entrada'
    ), p_aberta_em) as em
  )
  select greatest(i.em, (
    select max(a.criado_em) from public.andamento a
    where a.processo_id = p_processo and a.area_id = p_area and a.criado_em >= i.em
      and privado.ato_relevante(a.acao)
  ))
  from inicio i
$$;
revoke all on function privado.parado_desde(uuid, uuid, integer, timestamptz) from public;
grant execute on function privado.parado_desde(uuid, uuid, integer, timestamptz) to authenticated;

-- vw_controle: uma linha por processo e área aberta, como antes. Colunas novas no fim; as áreas
-- com providências entram agregadas numa subconsulta (sem junção que multiplique linhas). A
-- atribuição continua a da própria linha (a área do Controle).
create or replace view public.vw_controle with (security_invoker = true) as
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
  vo.caminho as retorno_origem,
  -- Fase 2.3
  coalesce((
    select array_agg(va.caminho order by va.caminho)
    from public.processo_area pp join public.vw_area va on va.id = pp.area_id
    where pp.processo_id = pa.processo_id and pp.aberta and pp.papel = 'providencias'
  ), '{}') as providencias_abertas,
  privado.parado_desde(pa.processo_id, pa.area_id, pa.ciclo, pa.aberta_em) as parado_desde,
  r.area_origem_id as retorno_devido_origem_id
from public.processo_area pa
join public.processo p on p.id = pa.processo_id
join public.orgao_externo o on o.id = p.orgao_id
left join public.retorno_programado r
  on r.processo_id = pa.processo_id and r.area_destino_id = pa.area_id and r.situacao = 'pendente'
left join public.vw_area vo on vo.id = r.area_origem_id
where pa.aberta;

-- ---------------------------------------------------------------- pendências da área (Início)

-- Lista de trabalho da área do perfil em uso: uma linha por processo, com as marcas de cada
-- contador. p_filtro escolhe um contador (nulo = tudo da área). Datas pelo fuso de São Paulo.
-- Prazo do órgão e prazo de devolução nunca se misturam. Restrita à área do perfil validado
-- (perfil passado = perfil em uso) e aos processos que ele vê.
create function public.pendencias(p_perfil uuid, p_filtro text default null)
returns table (
  id uuid, nup text, assunto text, prazo date, papel public.papel_processo, recebida_em timestamptz,
  atribuida_nome text, providencias_abertas text[], parado_desde timestamptz,
  devolver_data date, devolver_para text, aguardando_data date, aguardando_de text,
  vencido boolean, vence_hoje boolean, proximos boolean, para_devolver boolean,
  novo boolean, sem_responsavel boolean, parado boolean, aguardando boolean, urgencia date,
  aguardando_total integer, aguardando_apos_prazo integer
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_perfil public.perfil;
  v_hoje date := privado.hoje();
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if p_filtro is not null and p_filtro not in
     ('vencidos', 'vence_hoje', 'proximos', 'para_devolver', 'novos', 'sem_responsavel', 'parados', 'aguardando') then
    raise exception 'Filtro inválido' using errcode = 'check_violation', hint = 'filtro_invalido';
  end if;
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    with linha as (
      select pa.processo_id, pa.papel, pa.recebida_em, pa.atribuida_a, pa.atribuida_nome,
             privado.parado_desde(pa.processo_id, pa.area_id, pa.ciclo, pa.aberta_em) as desde
      from public.processo_area pa
      where pa.area_id = v_perfil.area_id and pa.aberta
    ), devolver as (
      select distinct on (r.processo_id) r.processo_id, r.data, r.area_origem_id
      from public.retorno_programado r
      where r.area_destino_id = v_perfil.area_id and r.situacao = 'pendente'
      order by r.processo_id, r.data
    ), aguardar as (
      select distinct on (r.processo_id) r.processo_id, r.data, r.area_destino_id
      from public.retorno_programado r
      where r.area_origem_id = v_perfil.area_id and r.situacao = 'pendente'
      order by r.processo_id, r.data
    ), aguardar_resumo as (
      -- Vários retornos pendentes da área no mesmo processo: o mais próximo fica em destaque
      -- (aguardar), e aqui se conta quantos são e quantos vencem depois do prazo do órgão.
      -- Uma linha por processo: os contadores continuam contando o processo uma vez.
      select r.processo_id, count(*)::integer as total,
             (count(*) filter (where r.data > p.prazo))::integer as apos_prazo
      from public.retorno_programado r
      join public.processo p on p.id = r.processo_id
      where r.area_origem_id = v_perfil.area_id and r.situacao = 'pendente'
      group by r.processo_id
    ), ids as (
      select processo_id from linha union select processo_id from devolver union select processo_id from aguardar
    ), m as (
      select p.id, p.nup, p.assunto, p.prazo, l.papel, l.recebida_em, l.atribuida_nome, l.desde,
             d.data as d_data, d.area_origem_id as d_area, g.data as g_data, g.area_destino_id as g_area,
             (l.papel = 'providencias' and p.prazo < v_hoje) as f_vencido,
             (l.papel = 'providencias' and p.prazo = v_hoje) as f_hoje,
             (l.papel = 'providencias' and p.prazo between v_hoje + 1 and v_hoje + 3) as f_proximos,
             (d.processo_id is not null) as f_devolver,
             (l.processo_id is not null and l.recebida_em is null) as f_novo,
             (l.papel = 'providencias' and l.atribuida_a is null) as f_sem,
             (l.papel = 'providencias' and v_hoje - (l.desde at time zone 'America/Sao_Paulo')::date >= 4) as f_parado,
             (g.processo_id is not null) as f_aguardando,
             gr.total as g_total, gr.apos_prazo as g_apos
      from ids
      join public.processo p on p.id = ids.processo_id
      left join linha l on l.processo_id = p.id
      left join devolver d on d.processo_id = p.id
      left join aguardar g on g.processo_id = p.id
      left join aguardar_resumo gr on gr.processo_id = p.id
      where p.entidade_id = v_perfil.entidade_id and p.concluido_em is null
        and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id)
    )
    select m.id, m.nup, m.assunto, m.prazo, m.papel, m.recebida_em, m.atribuida_nome,
           coalesce((select array_agg(privado.caminho_area(pp.area_id) order by privado.caminho_area(pp.area_id))
                     from public.processo_area pp
                     where pp.processo_id = m.id and pp.aberta and pp.papel = 'providencias'), '{}'),
           m.desde, m.d_data, privado.caminho_area(m.d_area), m.g_data, privado.caminho_area(m.g_area),
           coalesce(m.f_vencido, false), coalesce(m.f_hoje, false), coalesce(m.f_proximos, false), m.f_devolver,
           m.f_novo, coalesce(m.f_sem, false), coalesce(m.f_parado, false), m.f_aguardando,
           least(m.prazo, m.d_data, m.g_data),
           coalesce(m.g_total, 0), coalesce(m.g_apos, 0)
    from m
    where case p_filtro
            when 'vencidos' then coalesce(m.f_vencido, false)
            when 'vence_hoje' then coalesce(m.f_hoje, false)
            when 'proximos' then coalesce(m.f_proximos, false)
            when 'para_devolver' then m.f_devolver
            when 'novos' then m.f_novo
            when 'sem_responsavel' then coalesce(m.f_sem, false)
            when 'parados' then coalesce(m.f_parado, false)
            when 'aguardando' then m.f_aguardando
            else true
          end
    order by 22, m.nup, m.id;
end $$;

-- Contadores do Início, da mesma fonte da lista (cada processo conta uma vez por contador).
create function public.pendencias_da_area(p_perfil uuid)
returns table (vencidos integer, vence_hoje integer, proximos integer, para_devolver integer,
               novos integer, sem_responsavel integer, parados integer, aguardando integer)
language sql stable security definer set search_path = '' as $$
  select count(*) filter (where x.vencido)::integer,
         count(*) filter (where x.vence_hoje)::integer,
         count(*) filter (where x.proximos)::integer,
         count(*) filter (where x.para_devolver)::integer,
         count(*) filter (where x.novo)::integer,
         count(*) filter (where x.sem_responsavel)::integer,
         count(*) filter (where x.parado)::integer,
         count(*) filter (where x.aguardando)::integer
  from public.pendencias(p_perfil, null) x
$$;

-- ---------------------------------------------------------------- assumir processo

-- Assumir: só quando a linha da área está sem responsável. A trava do processo
-- (processo_para_agir, for update) serializa quem tenta ao mesmo tempo, e a linha é relida
-- depois da trava: quem chega depois recebe ja_atribuido com o nome de quem assumiu (nunca
-- sobrescreve). Trocar de responsável de propósito continua sendo atribuir (reatribuir).
create function public.assumir_processo(p_perfil uuid, p_processo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_linha public.processo_area;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  select * into v_linha from public.processo_area
  where processo_id = v_proc.id and area_id = v_perfil.area_id and aberta
  for update;
  if v_linha.processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  if v_linha.papel <> 'providencias' then
    raise exception 'Processo recebido só para conhecimento' using errcode = 'check_violation', hint = 'so_providencias';
  end if;
  if v_linha.recebida_em is null then
    raise exception 'Receba o processo antes de assumi-lo' using errcode = 'check_violation', hint = 'nao_recebido';
  end if;
  if v_linha.atribuida_a = v_perfil.user_id then
    return;
  end if;
  if v_linha.atribuida_a is not null then
    raise exception 'Este processo acabou de ser assumido por %.', v_linha.atribuida_nome
      using errcode = 'check_violation', hint = 'ja_atribuido', detail = v_linha.atribuida_nome;
  end if;
  update public.processo_area
  set atribuida_a = v_perfil.user_id, atribuida_nome = v_perfil.nome_exibicao, atribuida_em = now()
  where processo_id = v_proc.id and area_id = v_perfil.area_id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'atribuido', jsonb_build_object('para', v_perfil.nome_exibicao));
end $$;

-- ---------------------------------------------------------------- acesso

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.pendencias(uuid, text)',
    'public.pendencias_da_area(uuid)',
    'public.assumir_processo(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
