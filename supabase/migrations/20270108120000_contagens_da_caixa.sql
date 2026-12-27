-- Mega pacote · Desempenho do Controle de Processos.
-- Antes: 13 contagens das abas e dos filtros rápidos e 4 dos alertas, cada uma uma ida ao banco.
-- Agora: uma função que devolve todas, lendo as mesmas visões com as mesmas regras de acesso
-- (security invoker: o RLS e o perfil em uso valem como em cada consulta separada). As regras de
-- cada número são as de src/lib/caixa-abas.ts (condicoesDaAba e condicoesDoFiltro); um teste de
-- banco confere que os números são os mesmos das consultas separadas.

create function public.contagens_caixa(
  p_perfil uuid, p_entidade uuid, p_area uuid, p_aba text, p_hoje date, p_marcador uuid default null
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with
  ctrl as (
    select c.origem, c.papel, c.prazo, c.retorno_data, c.atribuida_a
    from public.vw_controle c
    where c.entidade_id = p_entidade and c.area_id = p_area
  ),
  -- Com marcador escolhido, Entrada e Gerados contam só os marcados (o marcador é da caixa).
  ctrl_m as (
    select * from ctrl where p_marcador is null
    union all
    select c.origem, c.papel, c.prazo, c.retorno_data, c.atribuida_a
    from public.controle_com_marcador(p_perfil, p_marcador) c
    where p_marcador is not null and c.entidade_id = p_entidade and c.area_id = p_area
  ),
  caixa as (
    select c.encaminhado, c.papel, c.prazo, c.retorno_data, c.aguardando_data, c.atribuida_a, c.concluido_em
    from public.vw_caixa_area c
    where c.entidade_id = p_entidade and c.area_id = p_area
  ),
  -- Aba dos filtros rápidos: endereço antigo ("abertos") conta como a Entrada.
  aba as (select case when p_aba = 'abertos' then 'entrada' else p_aba end as a),
  alvo as (
    select m.papel, m.prazo, m.retorno_data, null::date as aguardando_data, m.atribuida_a, null::date as concluido_em
    from ctrl_m m, aba
    where aba.a in ('entrada', 'gerados') and m.origem = case aba.a when 'entrada' then 'recebido' else 'gerado' end
    union all
    select x.papel, x.prazo, x.retorno_data, x.aguardando_data, x.atribuida_a, x.concluido_em
    from caixa x, aba
    where aba.a = 'todos' or (aba.a = 'encaminhados' and x.encaminhado)
  )
  select jsonb_build_object(
    'abas', jsonb_build_object(
      'entrada', (select count(*) from ctrl_m where origem = 'recebido'),
      'gerados', (select count(*) from ctrl_m where origem = 'gerado'),
      'encaminhados', (select count(*) from caixa where encaminhado),
      'todos', (select count(*) from caixa)),
    'filtros', (
      select jsonb_build_object(
        'vencidos', count(*) filter (where t.papel = 'providencias' and t.concluido_em is null and t.prazo < p_hoje),
        'ate-3-dias', count(*) filter (where t.papel = 'providencias' and t.concluido_em is null and t.prazo between p_hoje and p_hoje + 3),
        'mais-de-3-dias', count(*) filter (where t.papel = 'providencias' and t.concluido_em is null and t.prazo > p_hoje + 3),
        'meus', count(*) filter (where t.atribuida_a = auth.uid()),
        'retorno', count(*) filter (where case (select a from aba)
          when 'encaminhados' then t.aguardando_data is not null
          when 'todos' then t.retorno_data is not null or t.aguardando_data is not null
          else t.retorno_data is not null end))
      from alvo t),
    'alertas', (
      select jsonb_build_object(
        'vencidos', count(*) filter (where c.papel = 'providencias' and c.prazo < p_hoje),
        'venceHoje', count(*) filter (where c.papel = 'providencias' and c.prazo = p_hoje),
        'proximos', count(*) filter (where c.papel = 'providencias' and c.prazo > p_hoje and c.prazo <= p_hoje + 3),
        'retornosVencidos', count(*) filter (where c.retorno_data < p_hoje))
      from ctrl c)
  )
$$;
revoke all on function public.contagens_caixa(uuid, uuid, uuid, text, date, uuid) from public, anon;
grant execute on function public.contagens_caixa(uuid, uuid, uuid, text, date, uuid) to authenticated;
