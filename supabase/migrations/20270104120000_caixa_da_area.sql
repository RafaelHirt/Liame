-- Pacote Cliente, etapa 1 (docs/PLANO-pacote-cliente.md, item 1.1): abas da caixa da área
-- (Entrada · Gerados · Encaminhados · Todos). Só uma visão de leitura nova: nenhuma tabela,
-- coluna, função ou permissão de escrita muda. security_invoker: o RLS de quem consulta vale
-- (processo, processo_area, andamento e retorno_programado já são legíveis por quem vê o processo).
--
-- Uma linha por processo e área que participou dele (aberta ou não):
--   Entrada      = aberta e origem 'recebido'   (igual ao vw_controle)
--   Gerados      = aberta e origem 'gerado'     (igual ao vw_controle)
--   Encaminhados = fechada, e o último ato de saída da área foi enviar a outras áreas ('tramitado').
--                  Concluir na área (e a devolução automática à diretoria que vem junto) não conta.
--   Todos        = todas as linhas da área.
-- Ato que fechou a linha: o mais recente, até fechada_em, entre os atos que podem fechá-la — os da
-- própria área que a tiram do processo (enviar sem "manter aberto", concluir na área, ciência,
-- devolver à diretoria, responder) e os de qualquer área que fecham todas as linhas (resposta ao
-- órgão, conclusão excepcional, redistribuição). Desempate pela ordem do andamento (atos da mesma
-- transação têm o mesmo criado_em). Encaminhado só se esse ato for o envio da própria área: se
-- outra área fechou a linha, ou o envio é de um ciclo anterior, não é. O andamento é imutável.

create view public.vw_caixa_area with (security_invoker = true) as
select
  pa.processo_id as id,
  pa.entidade_id,
  pa.area_id,
  pa.aberta,
  pa.papel,
  pa.origem,
  pa.aberta_em,
  pa.fechada_em,
  pa.recebida_em,
  pa.atribuida_a,
  pa.atribuida_nome,
  p.nup,
  p.tipo,
  p.assunto,
  p.numero_documento,
  o.sigla as orgao_sigla,
  p.prazo,
  p.concluido_em,
  coalesce((
    select array_agg(va.caminho order by va.caminho)
    from public.processo_area pp join public.vw_area va on va.id = pp.area_id
    where pp.processo_id = pa.processo_id and pp.aberta and pp.papel = 'providencias'
  ), '{}') as providencias_abertas,
  coalesce(not pa.aberta and saida.acao = 'tramitado' and saida.area_id = pa.area_id, false) as encaminhado,
  case when not pa.aberta and saida.acao = 'tramitado' and saida.area_id = pa.area_id then saida.criado_em end as enviado_em,
  case when not pa.aberta and saida.acao = 'tramitado' and saida.area_id = pa.area_id then
    coalesce((select array_agg(d order by d) from jsonb_array_elements_text(saida.detalhe -> 'destinos') d), '{}')
  end as enviado_para,
  -- Retorno pendente em que a área está: devolver (ela é o destino) ou aguardar (ela é a origem).
  rd.data as retorno_data,
  vo.caminho as retorno_origem,
  ra.data as aguardando_data,
  vd.caminho as aguardando_de
from public.processo_area pa
join public.processo p on p.id = pa.processo_id
join public.orgao_externo o on o.id = p.orgao_id
left join lateral (
  select an.acao, an.area_id, an.criado_em, an.detalhe
  from public.andamento an
  where an.processo_id = pa.processo_id
    and not pa.aberta
    and an.criado_em <= pa.fechada_em
    and (
      (an.area_id = pa.area_id
        and an.acao in ('tramitado', 'concluido_area', 'ciencia', 'devolvido_diretoria', 'respondido', 'conclusao_excepcional')
        and not coalesce((an.detalhe ->> 'manteve_aberto')::boolean, false))
      or an.acao in ('respondido', 'conclusao_excepcional', 'redistribuido')
    )
  order by an.criado_em desc, an.ordem desc
  limit 1
) saida on true
left join public.retorno_programado rd
  on rd.processo_id = pa.processo_id and rd.area_destino_id = pa.area_id and rd.situacao = 'pendente'
left join public.vw_area vo on vo.id = rd.area_origem_id
left join lateral (
  select r.data, r.area_destino_id
  from public.retorno_programado r
  where r.processo_id = pa.processo_id and r.area_origem_id = pa.area_id and r.situacao = 'pendente'
  order by r.data
  limit 1
) ra on true
left join public.vw_area vd on vd.id = ra.area_destino_id;

comment on view public.vw_caixa_area is 'Caixa da área (Entrada, Gerados, Encaminhados, Todos): uma linha por processo e área que participou. Só leitura.';

revoke all on table public.vw_caixa_area from anon, authenticated;
grant select on table public.vw_caixa_area to authenticated;
