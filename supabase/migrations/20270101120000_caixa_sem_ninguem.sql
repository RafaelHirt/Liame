-- Caixa sem ninguém não recebe (plano v3, docs/PLANO-caixa-sem-ninguem.md; decisão A do Rafael).
--
-- Uma caixa sem pessoa habilitada continua no organograma, mas não recebe processos: o que iria para
-- ela vai para a área de cima, a diretoria da unidade ou a caixa máxima. A pessoa escolhe o destino e
-- o Liame cuida do encaminhamento, sem etapa, confirmação ou campo novo. Migração aditiva: as funções
-- de tramitação são redefinidas com a mesma lógica de antes mais a resolução; nada mergeado é editado.

-- ================================================================ 1. caixa máxima

-- Recebe quando a diretoria da unidade está sem ninguém. Nula = Diretoria Executiva (padrão).
alter table public.unidade add column caixa_maxima_id uuid;
alter table public.unidade add constraint unidade_caixa_maxima_da_entidade
  foreign key (caixa_maxima_id, entidade_id) references public.area (id, entidade_id);
comment on column public.unidade.caixa_maxima_id is
  'Caixa máxima: recebe e responde quando a diretoria da unidade está sem pessoas habilitadas. Nula = Diretoria Executiva.';

-- No Corporativo a configuração fica na entidade.
alter table public.entidade add column caixa_maxima_id uuid;
alter table public.entidade add constraint entidade_caixa_maxima_da_entidade
  foreign key (caixa_maxima_id, id) references public.area (id, entidade_id);
comment on column public.entidade.caixa_maxima_id is
  'Caixa máxima do Corporativo: recebe quando a cadeia corporativa e a Diretoria Executiva estão sem ninguém. Nula = Diretoria Executiva.';

-- Quais caixas podem: ativa, do Corporativo ou da própria unidade, diferente da diretoria da unidade.
-- Não há ciclo possível: a caixa máxima é o último degrau da resolução (nunca se resolve de novo).
create function privado.valida_caixa_maxima() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.area%rowtype;
  v_unidade uuid := case when tg_table_name = 'unidade' then new.id end;
begin
  if tg_op = 'INSERT' and new.caixa_maxima_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.caixa_maxima_id is not distinct from old.caixa_maxima_id then
    return new;
  end if;
  -- Só por definir_caixa_maxima (B2 da auditoria do PR #17): as políticas de alteração da estrutura
  -- não bastam para trocar quem pode responder ao órgão. Fora das requisições (migrações, seed), passa.
  if coalesce(current_setting('liame.definindo_caixa_maxima', true), '') <> '1'
     and current_setting('role') in ('authenticated', 'anon') then
    raise exception 'A caixa máxima só é alterada pela configuração própria' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if new.caixa_maxima_id is null then
    return new;
  end if;
  select * into v from public.area where id = new.caixa_maxima_id;
  if not v.ativa then
    raise exception 'A caixa máxima precisa estar ativa' using errcode = 'check_violation', hint = 'caixa_maxima_inativa';
  end if;
  if v.unidade_id is not null and v.unidade_id is distinct from v_unidade then
    raise exception 'A caixa máxima é do Corporativo ou da própria unidade' using errcode = 'check_violation', hint = 'caixa_maxima_outra_unidade';
  end if;
  if v.e_diretoria then
    raise exception 'A caixa máxima é diferente da diretoria da unidade' using errcode = 'check_violation', hint = 'caixa_maxima_diretoria';
  end if;
  return new;
end $$;
create trigger unidade_caixa_maxima before insert or update of caixa_maxima_id on public.unidade
  for each row execute function privado.valida_caixa_maxima();
create trigger entidade_caixa_maxima before insert or update of caixa_maxima_id on public.entidade
  for each row execute function privado.valida_caixa_maxima();

-- Quem escolhe (B2 da auditoria do PR #17): na implantação, a equipe Liame; com a entidade ativa,
-- só a administração da entidade; suspensa ou encerrada, ninguém. A caixa máxima pode ganhar
-- competência para responder ao órgão, então a regra é própria (não pode_configurar, que vale para a
-- equipe em qualquer etapa). A situação é relida com trava na gravação. A troca entra no registro de
-- alterações (antes e depois, via campos_registro). Escolher a Diretoria Executiva = voltar ao padrão.
create function privado.pode_definir_caixa_maxima(p_entidade uuid, p_situacao public.situacao_entidade) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_situacao
    when 'implantacao' then privado.e_equipe_liame()
    when 'ativa' then privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[])
    else false end
$$;
revoke all on function privado.pode_definir_caixa_maxima(uuid, public.situacao_entidade) from public;

create function public.definir_caixa_maxima(p_entidade uuid, p_unidade uuid, p_area uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_area uuid := p_area;
  v_situacao public.situacao_entidade;
begin
  -- Trava a entidade: a troca de situação (ativação, suspensão) espera, ou é esperada.
  select e.situacao into v_situacao from public.entidade e where e.id = p_entidade for no key update;
  if v_situacao is null or not privado.pode_definir_caixa_maxima(p_entidade, v_situacao) then
    return privado.recusar(p_entidade, 'caixa_maxima.definir',
                           case when v_situacao in ('implantacao', 'ativa') or v_situacao is null then 'sem_permissao'
                                else 'entidade_suspensa' end);
  end if;
  if v_area is not null and not exists (select 1 from public.area a where a.id = v_area and a.entidade_id = p_entidade) then
    raise exception 'Caixa inválida' using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
  if exists (select 1 from public.area a where a.id = v_area and a.e_diretoria_executiva) then
    v_area := null;
  end if;
  perform set_config('liame.definindo_caixa_maxima', '1', true);
  if p_unidade is null then
    update public.entidade set caixa_maxima_id = v_area where id = p_entidade;
  else
    update public.unidade set caixa_maxima_id = v_area where id = p_unidade and entidade_id = p_entidade;
    if not found then
      perform set_config('liame.definindo_caixa_maxima', '', true);
      raise exception 'Unidade inválida' using errcode = 'check_violation', hint = 'unidade_inativa';
    end if;
  end if;
  perform set_config('liame.definindo_caixa_maxima', '', true);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.definir_caixa_maxima(uuid, uuid, uuid) from public, anon;
grant execute on function public.definir_caixa_maxima(uuid, uuid, uuid) to authenticated;

-- ================================================================ 2. quem conta como "alguém" (seção 1)

-- Perfil operacional (servidor, diretor ou administrador) lotado na própria área, ativo, com a entidade
-- ativa. Calculado na hora, nunca gravado. p_simular: na implantação, simula a entidade já ativa
-- (os perfis só existem depois do aceite do convite).
create function privado.areas_com_alguem(p_areas uuid[], p_simular boolean default false) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct p.area_id from public.perfil p
  where p.area_id = any (p_areas)
    and p.papel in ('admin_entidade', 'diretor', 'area')
    and (privado.perfil_vigente(p, 'operacao')
         or (p_simular and p.ativo and exists (
               select 1 from public.entidade e where e.id = p.entidade_id and e.situacao = 'implantacao')))
$$;
revoke all on function privado.areas_com_alguem(uuid[], boolean) from public;
create index perfil_area_ativo on public.perfil (area_id) where ativo and area_id is not null;

-- Mudança de lotação (entrada, saída, troca de área ou de função) trava as linhas das áreas envolvidas,
-- em ordem fixa. Os encaminhamentos travam as mesmas linhas para leitura antes de resolver (seção 4):
-- o resultado segue a ordem em que as operações são efetivadas.
create function privado.trava_lotacao() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_areas uuid[];
begin
  v_areas := case tg_op
    when 'INSERT' then array[new.area_id]
    when 'DELETE' then array[old.area_id]
    else array[old.area_id, new.area_id] end;
  perform 1 from public.area a where a.id = any (v_areas) order by a.id for no key update;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger perfil_trava_lotacao before insert or delete or update of ativo, area_id, papel on public.perfil
  for each row execute function privado.trava_lotacao();

-- ================================================================ 3. regra única de resolução (seção 2)

create type privado.resolucao as (pretendida uuid, efetiva uuid, motivo text);

-- Para cada área pretendida, a caixa que efetivamente recebe e o motivo, numa consulta agrupada:
--   propria       a própria área tem alguém;
--   superior      subiu pelo organograma (ligada_a_id), dentro da unidade, sem passar da diretoria;
--   diretoria     a diretoria da unidade (no Corporativo, a Diretoria Executiva);
--   caixa_maxima  a caixa máxima da unidade (ou do Corporativo); último degrau, nunca trocada em silêncio;
--   sem_destino   ninguém pode receber: o processo fica na origem (efetiva nula).
-- Sem ciclo: conjunto de visitadas e limite de profundidade. Sem trava: leitura (tela e simulação).
create function privado.resolver_caixas(p_entidade uuid, p_areas uuid[], p_simular boolean default false)
returns setof privado.resolucao
language sql stable security definer set search_path = '' as $$
  with recursive
  alvo as materialized (
    select a.id, a.unidade_id from public.area a where a.id = any (p_areas) and a.entidade_id = p_entidade
  ),
  subida (pretendida, area, nivel, visitadas) as (
    select a.id, a.id, 0, array[a.id] from alvo a
    union all
    select s.pretendida, sup.id, s.nivel + 1, s.visitadas || sup.id
    from subida s
    join public.area cur on cur.id = s.area
    join public.area sup on sup.id = cur.ligada_a_id
    join alvo p on p.id = s.pretendida
    where s.nivel < 60
      and not cur.e_diretoria and not cur.e_diretoria_executiva
      and sup.ativa
      and sup.id <> all (s.visitadas)
      and sup.unidade_id is not distinct from p.unidade_id
  ),
  dex as (
    select a.id from public.area a where a.entidade_id = p_entidade and a.e_diretoria_executiva and a.ativa
  ),
  candidatas (pretendida, area, ordem, motivo) as (
    select s.pretendida, s.area, s.nivel, case when s.nivel = 0 then 'propria' else 'superior' end from subida s
    union all
    select p.id, d.id, 1000, 'diretoria'
    from alvo p join public.area d on d.unidade_id = p.unidade_id and d.e_diretoria and d.ativa
    where p.unidade_id is not null
    union all
    select p.id, dex.id, 1000, 'diretoria' from alvo p cross join dex where p.unidade_id is null
    union all
    select p.id, coalesce(case when p.unidade_id is null then e.caixa_maxima_id else u.caixa_maxima_id end,
                          (select dex.id from dex)), 2000, 'caixa_maxima'
    from alvo p
    join public.entidade e on e.id = p_entidade
    left join public.unidade u on u.id = p.unidade_id
  ),
  com_alguem as materialized (
    select x.id from privado.areas_com_alguem(
      array(select distinct c.area from candidatas c where c.area is not null), p_simular) as x(id)
  ),
  escolha as (
    select distinct on (c.pretendida) c.pretendida, c.area, c.motivo
    from candidatas c
    join public.area a on a.id = c.area and a.ativa
    join com_alguem ca on ca.id = c.area
    order by c.pretendida, c.ordem
  )
  select a.id, e.area, coalesce(e.motivo, 'sem_destino') from alvo a left join escolha e on e.pretendida = a.id
$$;
revoke all on function privado.resolver_caixas(uuid, uuid[], boolean) from public;

-- Versão de gravação: trava (para leitura, em ordem fixa: entidade, unidades, áreas) tudo o que a
-- resolução consulta e só então resolve, com uma nova leitura. Revalida a disponibilidade dentro da
-- transação que encaminha (seção 4). Só a entidade inteira não é travada para escrita.
create function privado.caixas_que_recebem(p_entidade uuid, p_areas uuid[]) returns setof privado.resolucao
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_unidades uuid[];
  v_candidatas uuid[];
  v_travadas uuid[] := '{}';
  v_voltas integer := 0;
begin
  v_unidades := array(select distinct a.unidade_id from public.area a
                      where a.id = any (p_areas) and a.entidade_id = p_entidade and a.unidade_id is not null);
  if exists (select 1 from public.area a where a.id = any (p_areas) and a.entidade_id = p_entidade and a.unidade_id is null) then
    perform 1 from public.entidade e where e.id = p_entidade for share;
  end if;
  perform 1 from public.unidade u where u.id = any (v_unidades) order by u.id for share;
  -- Todas as caixas que a resolução pode consultar: as cadeias, as diretorias, a DEX e as caixas máximas.
  -- Em laço (I8 da auditoria do PR #17): se o organograma mudou enquanto esta transação esperava uma
  -- trava (outro superior, outra diretoria), as caixas novas também são travadas antes de resolver.
  loop
    v_candidatas := array(
      with recursive cadeia(id, nivel) as (
        select a.id, 0 from public.area a where a.id = any (p_areas) and a.entidade_id = p_entidade
        union
        select a.ligada_a_id, c.nivel + 1 from public.area a join cadeia c on a.id = c.id
        where a.ligada_a_id is not null and c.nivel < 60
      )
      select id from cadeia
      union select a.id from public.area a where a.entidade_id = p_entidade and a.ativa
        and (a.e_diretoria_executiva or (a.e_diretoria and a.unidade_id = any (v_unidades)))
      union select u.caixa_maxima_id from public.unidade u where u.id = any (v_unidades) and u.caixa_maxima_id is not null
      union select e.caixa_maxima_id from public.entidade e where e.id = p_entidade and e.caixa_maxima_id is not null
    );
    exit when v_candidatas <@ v_travadas;
    v_voltas := v_voltas + 1;
    if v_voltas > 20 then
      raise exception 'O organograma está sendo alterado. Tente de novo.' using errcode = 'serialization_failure', hint = 'organograma_em_alteracao';
    end if;
    perform 1 from public.area a where a.id = any (v_candidatas) and a.id <> all (v_travadas) order by a.id for share;
    v_travadas := v_travadas || v_candidatas;
  end loop;
  return query select * from privado.resolver_caixas(p_entidade, p_areas, false);
end $$;
revoke all on function privado.caixas_que_recebem(uuid, uuid[]) from public;

-- Retrato de uma área no momento do envio (o histórico não muda quando o organograma muda).
create function privado.retrato_area(p_area uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'sigla', a.sigla, 'nome', a.nome, 'caminho', privado.caminho_area(a.id))
  from public.area a where a.id = p_area
$$;
revoke all on function privado.retrato_area(uuid) from public;

-- Redirecionamentos de uma resolução, para o histórico: pretendida, efetiva (nula = não entregue),
-- motivo e tipo de participação. Só os que não foram para a própria área pretendida.
create function privado.redirecionamentos(p_res privado.resolucao[], p_participacao text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'pretendida', privado.retrato_area(r.pretendida),
           'efetiva', privado.retrato_area(r.efetiva),
           'motivo', r.motivo,
           'participacao', p_participacao) order by privado.caminho_area(r.pretendida)), '[]'::jsonb)
  from unnest(p_res) r
  where r.efetiva is distinct from r.pretendida
$$;
revoke all on function privado.redirecionamentos(privado.resolucao[], text) from public;

-- Em nome de quem uma caixa efetiva recebe: ela mesma, se foi escolhida; senão a primeira escolhida
-- (pelo caminho) que caiu nela. Duas caixas vazias com o mesmo superior geram uma única entrega.
create function privado.pretendida_de(p_res privado.resolucao[], p_efetiva uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.pretendida from unnest(p_res) r where r.pretendida = p_efetiva and r.efetiva = p_efetiva limit 1),
    (select r.pretendida from unnest(p_res) r where r.efetiva = p_efetiva order by privado.caminho_area(r.pretendida) limit 1))
$$;
revoke all on function privado.pretendida_de(privado.resolucao[], uuid) from public;

-- ================================================================ 4. recebido em substituição

-- A passagem atual foi entregue no lugar de outra caixa (sem pessoas habilitadas). Serve ao painel
-- (lista filtrada dos processos recebidos em substituição) e ao destaque "Encaminhar para ...".
alter table public.processo_area add column substitui_area_id uuid;
alter table public.processo_area add constraint processo_area_substitui_da_entidade
  foreign key (substitui_area_id, entidade_id) references public.area (id, entidade_id);
comment on column public.processo_area.substitui_area_id is
  'A passagem atual chegou no lugar desta caixa, que estava sem pessoas habilitadas. Nula = entrega direta.';

-- Entrega numa caixa efetiva (abrir_na_area) e marca a substituição só quando a passagem é nova ou
-- passa de ciência a providências. Ciência nunca reduz uma providência aberta.
create function privado.entregar(p_proc public.processo, p_pretendida uuid, p_efetiva uuid, p_papel public.papel_processo)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_antes public.processo_area;
begin
  v_antes := privado.linha_aberta(p_proc.id, p_efetiva);
  perform privado.abrir_na_area(p_proc, p_efetiva, p_papel);
  if v_antes.processo_id is null or (v_antes.papel = 'conhecimento' and p_papel = 'providencias') then
    update public.processo_area
    set substitui_area_id = case when p_pretendida is distinct from p_efetiva then p_pretendida end
    where processo_id = p_proc.id and area_id = p_efetiva;
  end if;
end $$;
revoke all on function privado.entregar(public.processo, uuid, uuid, public.papel_processo) from public;

-- Cada passagem nova diz por si se é entrega direta ou substituição (I4 da auditoria do PR #17):
-- reabrir, chegar de novo, novo ciclo, passar de ciência a providências ou ser redistribuída zera a marca, salvo
-- se a mesma alteração a grava. O histórico (andamento) guarda as substituições anteriores.
create function privado.substituicao_por_passagem() returns trigger
language plpgsql set search_path = '' as $$
begin
  if ((new.aberta and not old.aberta)
      or (old.papel = 'conhecimento' and new.papel = 'providencias')
      or new.ciclo is distinct from old.ciclo
      or new.area_id is distinct from old.area_id)
     and new.substitui_area_id is not distinct from old.substitui_area_id then
    new.substitui_area_id := null;
  end if;
  return new;
end $$;
create trigger processo_area_substituicao before update on public.processo_area
  for each row execute function privado.substituicao_por_passagem();

-- ================================================================ 5. competência de resposta (seção 9)

-- Quem responde ao órgão por uma unidade: a diretoria, se tiver alguém; senão a caixa máxima (ativa e
-- com alguém); senão ninguém. Sem trava: leitura (botões da tela).
create function privado.resolver_resposta(p_unidade uuid)
returns table (area_id uuid, motivo text, diretoria_id uuid, caixa_maxima_id uuid)
language sql stable security definer set search_path = '' as $$
  with base as (
    select privado.diretoria_da_unidade(u.id) as dir,
           coalesce(u.caixa_maxima_id, (select a.id from public.area a
                                        where a.entidade_id = u.entidade_id and a.e_diretoria_executiva and a.ativa)) as cm
    from public.unidade u where u.id = p_unidade
  ),
  ca as (
    select x.id from base, privado.areas_com_alguem(array[base.dir, base.cm]) as x(id)
    join public.area a on a.id = x.id and a.ativa
  )
  select case when b.dir in (select id from ca) then b.dir
              when b.cm in (select id from ca) then b.cm end,
         case when b.dir in (select id from ca) then 'diretoria'
              when b.cm in (select id from ca) then 'caixa_maxima'
              else 'sem_quem_responda' end,
         b.dir, b.cm
  from base b
$$;
revoke all on function privado.resolver_resposta(uuid) from public;

-- Versão de gravação: trava a unidade e as duas caixas (leitura, ordem fixa) e revalida na transação.
create function privado.caixa_que_responde(p_processo uuid) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_unidade uuid;
  v_entidade uuid;
begin
  select p.unidade_id, p.entidade_id into v_unidade, v_entidade from public.processo p where p.id = p_processo;
  perform 1 from public.unidade u where u.id = v_unidade for share;
  perform 1 from public.area a
  where a.id in (select privado.diretoria_da_unidade(v_unidade)
                 union select coalesce(u.caixa_maxima_id, (select d.id from public.area d
                                       where d.entidade_id = v_entidade and d.e_diretoria_executiva and d.ativa))
                       from public.unidade u where u.id = v_unidade)
  order by a.id for share;
  return (select r.area_id from privado.resolver_resposta(v_unidade) r);
end $$;
revoke all on function privado.caixa_que_responde(uuid) from public;

-- Para a tela do processo: quem responde agora, e em nome de quem (sem expor nada a quem não vê o processo).
create function public.competencia_resposta(p_processo uuid)
returns table (area_id uuid, motivo text, diretoria_id uuid, unidade_sigla text, diretoria_caminho text)
language sql stable security definer set search_path = '' as $$
  select r.area_id, r.motivo, r.diretoria_id, u.sigla, privado.caminho_area(r.diretoria_id)
  from public.processo p
  join public.unidade u on u.id = p.unidade_id
  cross join lateral privado.resolver_resposta(p.unidade_id) r
  where p.id = p_processo and privado.pode_ver_processo(p.entidade_id, p.unidade_id, p.id)
$$;
revoke all on function public.competencia_resposta(uuid) from public, anon;
grant execute on function public.competencia_resposta(uuid) to authenticated;

-- Substituição registrada na resposta (seção 9, histórico estruturado). Nula quando a diretoria responde.
create function privado.substituicao_resposta(p_unidade uuid, p_area uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_area is distinct from d.dir then jsonb_build_object(
           'unidade', jsonb_build_object('id', u.id, 'sigla', u.sigla, 'nome', u.nome),
           'diretoria', privado.retrato_area(d.dir),
           'caixa_maxima', privado.retrato_area(p_area),
           'motivo', case when d.dir is null then 'unidade_sem_diretoria' else 'diretoria_sem_pessoas' end) end
  from public.unidade u cross join lateral (select privado.diretoria_da_unidade(u.id) as dir) d
  where u.id = p_unidade
$$;
revoke all on function privado.substituicao_resposta(uuid, uuid) from public;

-- ================================================================ 6. onde a regra vale (seção 3)

-- Autuação: cada destino escolhido (ou sugerido pelo tema: a tela envia o destino ORIGINAL) passa
-- pela resolução; a ciência automática também. Sem destino disponível para as providências, o
-- processo fica na área que o iniciou. Sem destinatário para a ciência, registra e segue (I2).
-- Duplicidades retiradas depois da resolução; providências prevalecem sobre ciência (I4).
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
  v_pedidas uuid[];        -- providências pretendidas
  v_ciencia uuid[];        -- ciência automática pretendida
  v_res_prov privado.resolucao[];
  v_res_cien privado.resolucao[];
  v_providencias uuid[];   -- caixas efetivas
  v_conhecimento uuid[];
  v_na_origem boolean := false;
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

  v_pedidas := array(select distinct x from unnest(coalesce(p_areas, '{}')) as t(x) where x is not null);
  if cardinality(v_pedidas) = 0 then
    v_pedidas := array[v_perfil.area_id]; -- como no SEI: o processo começa na área que o gerou
  end if;
  perform privado.validar_destinos(v_perfil.entidade_id, v_pedidas);
  -- Conhecimento: áreas marcadas para receber ciência e, sempre, a diretoria ativa da unidade
  -- (mesmo promovida depois, sem a marca), salvo se já recebe para providências.
  v_ciencia := array(
    select a.id from public.area a
    where a.unidade_id = p_unidade and (a.recebe_ciencia or a.e_diretoria) and a.ativa
      and a.id <> all (v_pedidas)
    order by a.sigla
  );

  v_res_prov := array(select r from privado.caixas_que_recebem(v_perfil.entidade_id, v_pedidas) r);
  v_providencias := array(select distinct r.efetiva from unnest(v_res_prov) r where r.efetiva is not null);
  -- Entrega parcial (I1 da auditoria do PR #17, mesma regra de tramitar): se alguma providência não
  -- pôde ser entregue (cadeia toda vazia, inclusive a caixa máxima), a área que iniciou continua com
  -- o processo aberto para providências. Ciência sem destinatário não segura nada.
  if exists (select 1 from unnest(v_res_prov) r where r.efetiva is null) then
    v_na_origem := true;
    if v_perfil.area_id <> all (v_providencias) then
      v_providencias := v_providencias || v_perfil.area_id;
    end if;
  end if;
  v_res_cien := array(select r from privado.caixas_que_recebem(v_perfil.entidade_id, v_ciencia) r);
  v_conhecimento := array(
    select distinct r.efetiva from unnest(v_res_cien) r
    where r.efetiva is not null and r.efetiva <> all (v_providencias)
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
    perform privado.entregar(v_proc, coalesce(privado.pretendida_de(v_res_prov, v_area), v_area), v_area, 'providencias');
  end loop;
  foreach v_area in array v_conhecimento loop
    perform privado.entregar(v_proc, privado.pretendida_de(v_res_cien, v_area), v_area, 'conhecimento');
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
    'conhecimento', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_conhecimento) x),
    'redirecionamentos', privado.redirecionamentos(v_res_prov, 'providencias') || privado.redirecionamentos(v_res_cien, 'conhecimento'),
    'atendidas', (select coalesce(jsonb_agg(distinct r.pretendida), '[]') from unnest(v_res_prov) r where r.efetiva is not null),
    'ficou_na_origem', v_na_origem and not exists (select 1 from unnest(v_res_prov) r where r.efetiva is not null),
    'origem_aberta', v_na_origem));
  return v_proc.id;
end $$;

-- Tramitar: resolução no servidor; destino vazio é redirecionado, nunca recusado (seção 3).
-- * Devolução (B2): ficam separados quem pediu o retorno, quem efetivamente recebe e o retorno
--   cumprido. Se a caixa efetiva for a própria área que devolve, o retorno é cumprido sem nova
--   passagem nem autocobrança. Se ninguém pode receber, o retorno continua pendente e o processo
--   fica na origem.
-- * Vários destinos com disponibilidade parcial (I7): as entregas possíveis acontecem; para quem não
--   recebeu não há retorno programado; a participação da origem continua aberta.
-- * Um redirecionamento que cai na própria origem não fecha a participação dela (I4).
-- * A verificação de retorno circular usa os destinos efetivos.
-- Devolve o resultado para a tela informar, sem confirmação: entregues, não entregues, redirecionados.
drop function public.tramitar(uuid, uuid, uuid[], text, boolean, date);
create function public.tramitar(
  p_perfil uuid, p_processo uuid, p_destinos uuid[], p_orientacao text, p_manter_aberto boolean,
  p_retorno date default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_pedidas uuid[];        -- destinos escolhidos (sem a própria área)
  v_pedidos uuid[];        -- áreas que esperam retorno desta área
  v_res privado.resolucao[];
  v_cumprir uuid[];        -- quem pediu retorno e tem quem receba por ela
  v_devolver uuid[];       -- caixas efetivas das devoluções (sem a própria área)
  v_novos uuid[];          -- caixas efetivas novas (sem providências abertas)
  v_nao_entregues uuid[];
  v_na_origem boolean;
  v_fecha boolean;
  v_area uuid;
  v_caminhos jsonb;
  v_cumpridos jsonb;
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

  v_pedidas := array(
    select distinct x from unnest(coalesce(p_destinos, '{}')) as t(x) where x is not null and x is distinct from v_perfil.area_id
  );
  v_pedidos := array(
    select r.area_origem_id from public.retorno_programado r
    where r.processo_id = v_proc.id and r.area_destino_id = v_perfil.area_id and r.situacao = 'pendente'
  );
  perform privado.validar_destinos(v_perfil.entidade_id, v_pedidas);
  v_res := array(select r from privado.caixas_que_recebem(v_perfil.entidade_id, v_pedidas) r);

  v_cumprir := array(select r.pretendida from unnest(v_res) r where r.pretendida = any (v_pedidos) and r.efetiva is not null);
  v_devolver := array(
    select distinct r.efetiva from unnest(v_res) r
    where r.pretendida = any (v_cumprir) and r.efetiva <> v_perfil.area_id
  );
  v_novos := array(
    select distinct r.efetiva from unnest(v_res) r
    where r.pretendida <> all (v_pedidos) and r.efetiva is not null and r.efetiva <> v_perfil.area_id
      and r.efetiva <> all (v_devolver)
      and not exists (
        select 1 from public.processo_area pa
        where pa.processo_id = v_proc.id and pa.area_id = r.efetiva and pa.aberta and pa.papel = 'providencias')
  );
  v_nao_entregues := array(select r.pretendida from unnest(v_res) r where r.efetiva is null);
  v_na_origem := exists (select 1 from unnest(v_res) r where r.efetiva = v_perfil.area_id);

  if cardinality(v_novos) + cardinality(v_devolver) + cardinality(v_cumprir) + cardinality(v_nao_entregues) = 0
     and not v_na_origem then
    raise exception 'Escolha pelo menos uma área que ainda não tenha o processo aberto'
      using errcode = 'check_violation', hint = 'sem_destino';
  end if;
  -- A origem só fecha quando tudo foi entregue em outra caixa.
  v_fecha := not v_manter and cardinality(v_nao_entregues) = 0 and not v_na_origem;
  if v_fecha and exists (select 1 from unnest(v_pedidos) as t(x) where x <> all (v_cumprir)) then
    raise exception 'Há retorno programado pendente: devolva para quem pediu ou mantenha o processo aberto na sua área'
      using errcode = 'check_violation', hint = 'retorno_pendente';
  end if;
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

  -- Devolução: o retorno é cumprido e o processo chega (em vermelho) à caixa efetiva de quem pediu.
  with cumpridos as (
    update public.retorno_programado set situacao = 'devolvido', encerrado_em = now()
    where processo_id = v_proc.id and area_destino_id = v_perfil.area_id and situacao = 'pendente'
      and area_origem_id = any (v_cumprir)
    returning id, area_origem_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'retorno_id', c.id,
           'solicitante', privado.retrato_area(c.area_origem_id),
           'recebido_por', privado.retrato_area(r.efetiva),
           'motivo', r.motivo) order by privado.caminho_area(c.area_origem_id)), '[]'::jsonb)
  into v_cumpridos
  from cumpridos c join unnest(v_res) r on r.pretendida = c.area_origem_id;

  foreach v_area in array v_devolver loop
    if (privado.linha_aberta(v_proc.id, v_area)).processo_id is null then
      perform privado.entregar(v_proc, privado.pretendida_de(
        array(select r from unnest(v_res) r where r.pretendida = any (v_cumprir)), v_area), v_area, 'providencias');
    else
      -- Já aberta lá: o processo chega de novo (nova passagem, em vermelho). Como em entregar, a
      -- passagem nova (que zera a marca) e a substituição são gravadas em duas alterações: uma
      -- segunda devolução no lugar da mesma caixa mantém a marca (I4 da reauditoria do PR #17).
      update public.processo_area set ciclo = ciclo + 1, papel = 'providencias'
      where processo_id = v_proc.id and area_id = v_area;
      update public.processo_area
      set substitui_area_id = (select case when p is distinct from v_area then p end
                               from privado.pretendida_de(array(select r from unnest(v_res) r where r.pretendida = any (v_cumprir)), v_area) p)
      where processo_id = v_proc.id and area_id = v_area;
    end if;
  end loop;

  foreach v_area in array v_novos loop
    perform privado.entregar(v_proc, privado.pretendida_de(
      array(select r from unnest(v_res) r where r.pretendida <> all (v_pedidos)), v_area), v_area, 'providencias');
    if p_retorno is not null then
      insert into public.retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data, criado_por)
      values (v_proc.entidade_id, v_proc.id, v_perfil.area_id, v_area, p_retorno, v_perfil.user_id)
      -- Cada retorno tem identidade própria: um pendente de outra área nunca é sobrescrito.
      on conflict (processo_id, area_destino_id) where situacao = 'pendente' do nothing;
    end if;
  end loop;

  select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') into v_caminhos
  from unnest(v_novos || v_devolver) x;

  if v_fecha then
    update public.processo_area set aberta = false, fechada_em = now()
    where processo_id = v_proc.id and area_id = v_perfil.area_id and aberta;
  end if;

  if char_length(btrim(coalesce(p_orientacao, ''))) > 0 then
    insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por)
    values (v_proc.entidade_id, v_proc.id, 'despacho', 'Despacho de encaminhamento', v_perfil.area_id,
            privado.rotulo_perfil(v_perfil), v_perfil.nome_exibicao,
            format(E'À(s) %s,\n\n%s\n\n%s · %s',
                   coalesce((select string_agg(c, ', ') from jsonb_array_elements_text(v_caminhos) c),
                            (select string_agg(privado.caminho_area(x), ', ' order by privado.caminho_area(x)) from unnest(v_pedidas) x)),
                   btrim(p_orientacao), v_perfil.nome_exibicao, privado.rotulo_perfil(v_perfil)),
            v_perfil.user_id)
    returning id into v_doc;
  end if;

  perform privado.registrar_andamento(v_perfil, v_proc.id, 'tramitado', jsonb_build_object(
    'destinos', v_caminhos,
    'manteve_aberto', v_manter,
    'origem_aberta', not v_fecha,
    'documento_id', v_doc,
    'retorno', case when cardinality(v_novos) > 0 then p_retorno end,
    'devolvido_para', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_devolver) x),
    'redirecionamentos', privado.redirecionamentos(v_res, 'providencias'),
    -- Destinos pretendidos que receberam (direto ou pela área de cima): resolvem pendências anteriores.
    'atendidas', (select coalesce(jsonb_agg(distinct r.pretendida), '[]') from unnest(v_res) r where r.efetiva is not null),
    'retornos_cumpridos', v_cumpridos));

  return jsonb_build_object(
    'entregues', v_caminhos,
    'nao_entregues', (select coalesce(jsonb_agg(privado.caminho_area(x) order by privado.caminho_area(x)), '[]') from unnest(v_nao_entregues) x),
    'redirecionados', (select coalesce(jsonb_agg(jsonb_build_object(
                         'de', privado.caminho_area(r.pretendida), 'para', privado.caminho_area(r.efetiva), 'motivo', r.motivo)
                         order by privado.caminho_area(r.pretendida)), '[]')
                       from unnest(v_res) r where r.efetiva is not null and r.efetiva <> r.pretendida),
    'origem_aberta', not v_fecha);
end $$;
revoke all on function public.tramitar(uuid, uuid, uuid[], text, boolean, date) from public, anon;
grant execute on function public.tramitar(uuid, uuid, uuid[], text, boolean, date) to authenticated;

-- Conclusão da última providência (B1): passa pela mesma resolução da diretoria.
create or replace function public.concluir_na_area(p_perfil uuid, p_processo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_linha public.processo_area;
  v_diretoria uuid;
  v_resp uuid;
  v_ultima boolean;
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
  v_ultima := not exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.aberta and pa.papel = 'providencias' and pa.area_id <> v_perfil.area_id
  );
  if v_ultima then
    -- Mesma resolução da diretoria: ela, se tiver alguém; senão a caixa máxima (seção 9). Revalidada
    -- aqui, com trava. Quem responde não conclui para si mesmo (sem ciclo); sem quem responda, o
    -- processo continua na área (nenhum processo abandonado).
    v_resp := privado.caixa_que_responde(v_proc.id);
    if v_perfil.area_id = v_resp or (v_resp is null and v_perfil.area_id = v_diretoria) then
      raise exception 'A diretoria conclui o processo respondendo ao órgão'
        using errcode = 'check_violation', hint = 'diretoria_responde';
    end if;
    if v_resp is null and v_diretoria is null then
      raise exception 'A unidade não tem diretoria ativa nem caixa máxima com pessoas habilitadas'
        using errcode = 'check_violation', hint = 'unidade_sem_diretoria';
    end if;
    if v_resp is null then
      raise exception 'A diretoria e a caixa máxima da unidade estão sem pessoas habilitadas: o processo continua na sua área'
        using errcode = 'check_violation', hint = 'sem_quem_responda';
    end if;
  end if;

  update public.processo_area set aberta = false, fechada_em = now()
  where processo_id = v_proc.id and area_id = v_perfil.area_id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'concluido_area', '{}'::jsonb);

  if not exists (
    select 1 from public.processo_area pa
    where pa.processo_id = v_proc.id and pa.aberta and pa.papel = 'providencias'
  ) then
    if v_resp is null then
      v_resp := privado.caixa_que_responde(v_proc.id);
      if v_resp is null or v_resp = v_perfil.area_id then
        raise exception 'A diretoria e a caixa máxima da unidade estão sem pessoas habilitadas: o processo continua na sua área'
          using errcode = 'check_violation', hint = 'sem_quem_responda';
      end if;
    end if;
    perform privado.entregar(v_proc, coalesce(v_diretoria, v_resp), v_resp, 'providencias');
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'devolvido_diretoria', jsonb_build_object(
      'diretoria', privado.caminho_area(v_resp),
      'pretendida', privado.retrato_area(v_diretoria),
      'efetiva', privado.retrato_area(v_resp),
      'motivo', case when v_resp is not distinct from v_diretoria then 'diretoria' else 'caixa_maxima' end));
  end if;
end $$;


-- Resposta ao órgão: competência pela regra central; a substituição fica no histórico.
create or replace function public.responder(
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
  -- Competência de resposta (seção 9): a diretoria, ou a caixa máxima enquanto a diretoria estiver
  -- sem pessoas habilitadas. Revalidada aqui, com trava (coordenada com lotação e caixa máxima).
  if v_perfil.area_id is distinct from privado.caixa_que_responde(v_proc.id) then
    raise exception 'Só a diretoria da unidade responde ao órgão (ou a caixa máxima, enquanto a diretoria estiver sem pessoas habilitadas)'
      using errcode = 'insufficient_privilege', hint = 'so_diretoria_responde';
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
    'atraso_dias', greatest(v_hoje - v_proc.prazo, 0),
    'substituicao', privado.substituicao_resposta(v_proc.unidade_id, v_perfil.area_id)));
  return v_doc;
end $$;


-- Minuta de resposta: mesma competência. A minuta de quem perdeu a competência fica preservada
-- (consulta e descarte continuam), mas não é mais salva nem finalizada por essa caixa.
create or replace function public.salvar_rascunho(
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
  if p_tipo = 'oficio_resposta' and v_perfil.area_id is distinct from privado.caixa_que_responde(v_proc.id) then
    raise exception 'Só a diretoria da unidade responde ao órgão (ou a caixa máxima, enquanto a diretoria estiver sem pessoas habilitadas)'
      using errcode = 'insufficient_privilege', hint = 'so_diretoria_responde';
  end if;
  -- Só quem responde e tem o processo aberto para providências (ciência não basta), como na finalização.
  if p_tipo = 'oficio_resposta' and not privado.pode_comandar(v_perfil, v_proc) then
    raise exception 'O processo não está aberto para providências na sua área' using errcode = 'insufficient_privilege', hint = 'nao_aberto_na_area';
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


-- Redistribuir: o destino escolhido precisa ter alguém.
create or replace function public.redistribuir_processos(p_perfil uuid, p_origem uuid, p_destino uuid) returns jsonb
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
  -- Ação deliberada de quem administra: o destino precisa ter alguém (revalidado com trava).
  perform 1 from public.area a where a.id = p_destino for share;
  if not exists (select 1 from privado.areas_com_alguem(array[p_destino])) then
    raise exception 'A caixa de destino está sem pessoas habilitadas' using errcode = 'check_violation', hint = 'destino_sem_pessoas';
  end if;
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


-- Registro de alterações: a troca de caixa máxima entra no registro.
create or replace function privado.campos_registro(p_tabela text, p_linha jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_tabela
    when 'entidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'situacao', p_linha->'situacao',
      'cnpj', p_linha->'cnpj', 'caixa_maxima_id', p_linha->'caixa_maxima_id')
    when 'unidade' then jsonb_build_object('sigla', p_linha->'sigla', 'nome', p_linha->'nome', 'ativa', p_linha->'ativa',
      'caixa_maxima_id', p_linha->'caixa_maxima_id')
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


-- ================================================================ 7. telas: sugestão, busca, painéis

-- Sugestão por tema: a regra atual escolhe a caixa configurada (tema na unidade, tema no Corporativo,
-- diretoria) e só então aplica a subida (I5). Devolve o destino ORIGINAL (que a tela envia à
-- autuação, para o servidor resolver de novo) e a caixa efetiva. Na implantação, simula a entidade
-- ativa (o Testar mostra o encaminhamento depois da ativação).
drop function public.destinos_sugeridos(uuid, uuid);
create function public.destinos_sugeridos(p_entidade uuid, p_unidade uuid)
returns table (unidade_id uuid, especialidade_id uuid, area_id uuid, motivo text, efetiva_id uuid, motivo_efetivo text)
language sql stable security definer set search_path = '' as $$
  with base as (
    select p_unidade as unidade_id, e.id as especialidade_id, d.area_id, coalesce(d.motivo, 'sem_destino') as motivo
    from public.especialidade e
    left join lateral privado.destino_sugerido(p_entidade, p_unidade, e.id) d on true
    where e.ativa
      and (p_unidade is null or exists (select 1 from public.unidade un where un.id = p_unidade and un.entidade_id = p_entidade and un.ativa))
      and (privado.pode_configurar(p_entidade)
           or exists (select 1 from public.perfil p where p.user_id = (select auth.uid()) and p.entidade_id = p_entidade
                      and privado.perfil_vigente(p, 'operacao')))
  ),
  res as (
    select r.* from privado.resolver_caixas(
      p_entidade,
      array(select distinct b.area_id from base b where b.area_id is not null),
      exists (select 1 from public.entidade e where e.id = p_entidade and e.situacao = 'implantacao')) r
  )
  select b.unidade_id, b.especialidade_id, b.area_id, b.motivo, r.efetiva, r.motivo
  from base b left join res r on r.pretendida = b.area_id
$$;
revoke all on function public.destinos_sugeridos(uuid, uuid) from public, anon;
grant execute on function public.destinos_sugeridos(uuid, uuid) to authenticated;

-- Para a busca de destino e o organograma: cada caixa ativa, quantas pessoas cadastradas e
-- habilitadas tem e para onde vai o que for enviado a ela (S1: a caixa vazia aparece, com
-- "Vai para"). Uma consulta para todas as caixas (S3). Na implantação, simulado.
create function public.recebimento_das_caixas(p_entidade uuid)
returns table (area_id uuid, cadastradas integer, habilitadas integer, efetiva_id uuid, motivo text)
language sql stable security definer set search_path = '' as $$
  with autorizado as (
    select privado.pode_configurar(p_entidade)
        or exists (select 1 from public.perfil p where p.user_id = (select auth.uid()) and p.entidade_id = p_entidade
                   and privado.perfil_vigente(p, 'operacao')) as ok
  ),
  caixas as (
    select a.id from public.area a, autorizado where autorizado.ok and a.entidade_id = p_entidade and a.ativa
  ),
  simular as (select exists (select 1 from public.entidade e where e.id = p_entidade and e.situacao = 'implantacao') as s),
  res as (select r.* from simular, privado.resolver_caixas(p_entidade, array(select id from caixas), simular.s) r),
  hab as (select x.id from simular, privado.areas_com_alguem(array(select id from caixas), simular.s) as x(id))
  select c.id,
         (select count(*) from public.pessoa pe where pe.area_id = c.id and pe.situacao <> 'desligada')::integer,
         (select count(distinct p.user_id) from public.perfil p
          where p.area_id = c.id and p.papel in ('admin_entidade', 'diretor', 'area')
            and (privado.perfil_vigente(p, 'operacao') or ((select s from simular) and p.ativo)))::integer,
         r.efetiva, r.motivo
  from caixas c left join res r on r.pretendida = c.id
$$;
revoke all on function public.recebimento_das_caixas(uuid) from public, anon;
grant execute on function public.recebimento_das_caixas(uuid) to authenticated;

-- Painel das caixas sem usuários habilitados (seção 6). Só para a administração da entidade e, nas
-- unidades que acompanham, para as monitoras (que veem, mas não redistribuem). A equipe Liame não
-- vê processos dos clientes (B1 da auditoria do PR #17): o acesso é por perfil operacional, não por
-- pode_configurar. Três listas:
--   caixas         cada caixa ativa sem pessoas habilitadas: abertos para providências e para ciência,
--                  vencidos (providências), retornos que ela espera e que ela deve (S1);
--   substituicoes  processos abertos recebidos no lugar de outra caixa, com a caixa para onde iriam
--                  agora; resumo por unidade sobre o conjunto inteiro;
--   nao_entregues  providências que não puderam ser entregues e continuam pendentes, por processo e
--                  destino pretendido (I2): somem só quando aquele destino recebeu depois (direto ou
--                  pela área de cima) ou o processo foi concluído.
-- Filtro por unidade e paginação (50 por página) no banco, com totais do conjunto filtrado (I3).
create function public.painel_caixas(
  p_entidade uuid, p_unidade uuid default null, p_pagina_sub integer default 1, p_pagina_nao integer default 1
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[]);
  v_unidades uuid[];
  v_hoje date := privado.hoje();
  v_tam constant integer := 50;
  v_areas uuid[];
  v_ocupadas uuid[];
  v_caixas jsonb;
  v_subst jsonb;
  v_subst_total integer;
  v_resumo jsonb;
  v_nao jsonb;
  v_nao_total integer;
  v_resumo_nao jsonb;
begin
  if not v_admin then
    v_unidades := array(select x from privado.unidades_monitoradas() x
                        join public.unidade u on u.id = x and u.entidade_id = p_entidade);
    if cardinality(v_unidades) = 0 then
      return null;
    end if;
  end if;
  if not exists (select 1 from public.entidade e where e.id = p_entidade and e.situacao = 'ativa') then
    return jsonb_build_object('caixas', '[]'::jsonb, 'resumo_unidades', '[]'::jsonb, 'resumo_nao_entregues', '[]'::jsonb,
      'substituicoes', jsonb_build_object('itens', '[]'::jsonb, 'total', 0, 'pagina', 1, 'por_pagina', v_tam),
      'nao_entregues', jsonb_build_object('itens', '[]'::jsonb, 'total', 0, 'pagina', 1, 'por_pagina', v_tam));
  end if;

  v_areas := array(select a.id from public.area a where a.entidade_id = p_entidade and a.ativa
                   and (v_admin or a.unidade_id = any (v_unidades)));
  v_ocupadas := array(select privado.areas_com_alguem(v_areas));

  select coalesce(jsonb_agg(x.linha order by x.caminho), '[]'::jsonb) into v_caixas
  from (
    select privado.caminho_area(a.id) as caminho,
           jsonb_build_object(
             'area', privado.retrato_area(a.id),
             'unidade_id', a.unidade_id,
             'providencias', coalesce(c.prov, 0),
             'ciencia', coalesce(c.cien, 0),
             'vencidos', coalesce(c.venc, 0),
             'aguardando_retorno', (select count(*) from public.retorno_programado r
                                    where r.area_origem_id = a.id and r.situacao = 'pendente'),
             'para_devolver', (select count(*) from public.retorno_programado r
                               where r.area_destino_id = a.id and r.situacao = 'pendente')) as linha
    from public.area a
    left join lateral (
      select count(*) filter (where pa.papel = 'providencias') as prov,
             count(*) filter (where pa.papel = 'conhecimento') as cien,
             count(*) filter (where pa.papel = 'providencias' and p.prazo < v_hoje) as venc
      from public.processo_area pa join public.processo p on p.id = pa.processo_id
      where pa.area_id = a.id and pa.aberta and p.concluido_em is null
    ) c on true
    where a.id = any (v_areas) and a.id <> all (v_ocupadas)
  ) x;

  -- Recebidos em substituição: para onde iriam agora, numa resolução só para todas as caixas originais.
  with sub as (
    select p.id as processo_id, p.nup, p.assunto, u.id as unidade_id, u.sigla as unidade_sigla,
           pa.area_id as caixa, pa.substitui_area_id as no_lugar_de, p.prazo < v_hoje as vencido
    from public.processo_area pa
    join public.processo p on p.id = pa.processo_id
    join public.unidade u on u.id = p.unidade_id
    where pa.entidade_id = p_entidade and pa.aberta and pa.substitui_area_id is not null and p.concluido_em is null
      and (v_admin or p.unidade_id = any (v_unidades))
  ),
  agora as (
    select r.pretendida, r.efetiva
    from privado.resolver_caixas(p_entidade, array(select distinct sub.no_lugar_de from sub)) r
  ),
  base as (
    select s.*, case when g.efetiva is not null and g.efetiva <> s.caixa then g.efetiva end as iria
    from sub s left join agora g on g.pretendida = s.no_lugar_de
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('id', r.unidade_id, 'sigla', r.unidade_sigla, 'total', r.total, 'prontos', r.prontos)
                               order by r.unidade_sigla), '[]'::jsonb)
     from (select unidade_id, unidade_sigla, count(*) as total, count(iria) as prontos from base
           group by unidade_id, unidade_sigla) r),
    (select count(*) from base where p_unidade is null or unidade_id = p_unidade),
    (select coalesce(jsonb_agg(x.linha order by x.unidade_sigla, x.nup, x.caixa), '[]'::jsonb) from (
       select b.unidade_sigla, b.nup, b.caixa, jsonb_build_object(
                'processo_id', b.processo_id, 'nup', b.nup, 'assunto', b.assunto,
                'unidade', jsonb_build_object('id', b.unidade_id, 'sigla', b.unidade_sigla),
                'caixa', privado.retrato_area(b.caixa),
                'no_lugar_de', privado.retrato_area(b.no_lugar_de),
                'iria_agora', privado.retrato_area(b.iria),
                'vencido', b.vencido) as linha
       from base b where p_unidade is null or b.unidade_id = p_unidade
       order by b.unidade_sigla, b.nup, b.caixa
       offset (greatest(p_pagina_sub, 1) - 1) * v_tam limit v_tam) x)
  into v_resumo, v_subst_total, v_subst;

  -- Providências não entregues e ainda pendentes, por processo e destino pretendido.
  with pend as (
    select distinct on (an.processo_id, (e->'pretendida'->>'id')::uuid)
           an.processo_id, (e->'pretendida'->>'id')::uuid as pretendida, e->'pretendida' as retrato,
           an.criado_em, an.ordem, an.ator_rotulo
    from public.andamento an
    cross join lateral jsonb_array_elements(coalesce(an.detalhe->'redirecionamentos', '[]'::jsonb)) e
    where an.entidade_id = p_entidade and an.acao in ('encaminhado', 'tramitado')
      and e->'efetiva' = 'null'::jsonb and coalesce(e->>'participacao', 'providencias') = 'providencias'
    order by an.processo_id, (e->'pretendida'->>'id')::uuid, an.criado_em desc, an.ordem desc
  ),
  abertas as (
    select pd.* from pend pd
    join public.processo p on p.id = pd.processo_id
    where p.concluido_em is null and (v_admin or p.unidade_id = any (v_unidades))
      -- Resolvida: o destino recebeu PARA PROVIDÊNCIAS depois do envio (uma passagem só para
      -- ciência não resolve; I2 da reauditoria do PR #17) ...
      and not exists (select 1 from public.evento_area ev
                      where ev.processo_id = pd.processo_id and ev.area_id = pd.pretendida
                        and ev.evento = 'entrada' and ev.papel = 'providencias' and ev.em > pd.criado_em)
      and not exists (select 1 from public.processo_area pa
                      where pa.processo_id = pd.processo_id and pa.area_id = pd.pretendida
                        and pa.aberta and pa.papel = 'providencias' and pa.aberta_em > pd.criado_em)
      -- ... ou um envio posterior para ele foi entregue, direto ou pela área de cima (ordem do histórico).
      and not exists (select 1 from public.andamento a2
                      where a2.processo_id = pd.processo_id and a2.ordem > pd.ordem
                        and a2.acao in ('encaminhado', 'tramitado')
                        and coalesce(a2.detalhe->'atendidas', '[]'::jsonb) ? pd.pretendida::text)
  ),
  todos as (
    select ab.processo_id, max(ab.criado_em) as em,
           (array_agg(ab.ator_rotulo order by ab.criado_em desc))[1] as origem,
           jsonb_agg(ab.retrato order by ab.retrato->>'caminho') as pretendidas
    from abertas ab group by ab.processo_id
  ),
  -- Resumo por unidade sobre o conjunto inteiro (o filtro da tela inclui as unidades que só têm
  -- envios não entregues; I3 da reauditoria do PR #17); a lista e o total, só da unidade filtrada.
  resumo as (
    select u.id, u.sigla, count(*) as total
    from todos t join public.processo p on p.id = t.processo_id join public.unidade u on u.id = p.unidade_id
    group by u.id, u.sigla
  ),
  por_processo as (
    select t.* from todos t join public.processo p on p.id = t.processo_id
    where p_unidade is null or p.unidade_id = p_unidade
  )
  select (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'sigla', r.sigla, 'total', r.total) order by r.sigla), '[]'::jsonb) from resumo r),
         (select count(*) from por_processo),
         (select coalesce(jsonb_agg(x.linha order by x.nup), '[]'::jsonb) from (
            select p.nup, jsonb_build_object('processo_id', p.id, 'nup', p.nup, 'assunto', p.assunto,
                                             'origem', pp.origem, 'em', pp.em, 'pretendidas', pp.pretendidas) as linha
            from por_processo pp join public.processo p on p.id = pp.processo_id
            order by p.nup
            offset (greatest(p_pagina_nao, 1) - 1) * v_tam limit v_tam) x)
  into v_resumo_nao, v_nao_total, v_nao;

  return jsonb_build_object(
    'caixas', v_caixas,
    'resumo_unidades', v_resumo,
    'resumo_nao_entregues', v_resumo_nao,
    'substituicoes', jsonb_build_object('itens', v_subst, 'total', v_subst_total, 'pagina', greatest(p_pagina_sub, 1), 'por_pagina', v_tam),
    'nao_entregues', jsonb_build_object('itens', v_nao, 'total', v_nao_total, 'pagina', greatest(p_pagina_nao, 1), 'por_pagina', v_tam));
end $$;
revoke all on function public.painel_caixas(uuid, uuid, integer, integer) from public, anon;
grant execute on function public.painel_caixas(uuid, uuid, integer, integer) to authenticated;

-- Liberação: o aviso "Caixas sem usuários habilitados" separa cadastradas de habilitadas (continua sem bloquear).
create or replace function public.painel_implantacao(p_entidade uuid)
returns table (etapa text, rotulo text, ok boolean, obrigatoria boolean, detalhe text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.pode_configurar(p_entidade) then
    return;
  end if;
  return query
  with
    ent as (select e.id, e.nome, e.sigla from public.entidade e where e.id = p_entidade),
    u as (select count(*) filter (where ativa) as ativas from public.unidade where entidade_id = p_entidade),
    sem_dir as (
      select count(*) as n from public.unidade un
      where un.entidade_id = p_entidade and un.ativa
        and not exists (select 1 from public.area a where a.unidade_id = un.id and a.e_diretoria and a.ativa)
    ),
    dex as (select count(*) as n from public.area a where a.entidade_id = p_entidade and a.e_diretoria_executiva and a.ativa),
    adm as (select count(*) as n from public.perfil
            where entidade_id = p_entidade and papel = 'admin_entidade' and ativo),
    soltas as (select count(*) as n from public.area a
               where a.entidade_id = p_entidade and a.ativa and a.ligada_a_id is null
                 and not a.e_diretoria and not a.e_diretoria_executiva),
    -- Separa "sem pessoas cadastradas" de "sem pessoas habilitadas" (perfil operacional ativo lotado
    -- na caixa; antes da ativação, simulado). Continua sem bloquear (S2).
    vazias as (select count(*) filter (where not x.cadastrada and not x.habilitada) as sem_cadastro,
                      count(*) filter (where not x.habilitada) as n
               from (select exists (select 1 from public.pessoa pe where pe.area_id = a.id and pe.situacao <> 'desligada') as cadastrada,
                            exists (select 1 from public.perfil p where p.area_id = a.id and p.ativo
                                    and p.papel in ('admin_entidade', 'diretor', 'area')) as habilitada
                     from public.area a where a.entidade_id = p_entidade and a.ativa) x),
    sem_tema as (select count(*) as n
                 from public.unidade un cross join public.especialidade e
                 left join lateral privado.destino_sugerido(p_entidade, un.id, e.id) d on true
                 where un.entidade_id = p_entidade and un.ativa and e.ativa and coalesce(d.motivo, '') <> 'destino_unidade'),
    incompletas as (select count(*) as n from public.pessoa pe where pe.entidade_id = p_entidade and pe.situacao = 'rascunho'),
    pendentes as (select count(*) as n from public.convite c
                  where c.entidade_id = p_entidade and c.situacao in ('pendente', 'aguardando_confirmacao'))
  select 'entidade', 'Cadastro da entidade', true, true, null::text from ent
  union all select 'dex', 'Diretoria Executiva', dex.n > 0, true, null from dex
  union all select 'diretorias', 'Unidade com diretoria', u.ativas > 0 and sem_dir.n = 0, true,
                   case when u.ativas = 0 then 'nenhuma unidade' when sem_dir.n > 0 then sem_dir.n || ' sem diretoria' end from u, sem_dir
  union all select 'administrador', 'Administrador confirmado', adm.n > 0, true,
                   case when adm.n = 0 then 'pendente' when adm.n = 1 then 'só 1 (recomendado: 2)' else adm.n || ' confirmados' end from adm
  union all select 'caixas_soltas', 'Caixas sem lugar no organograma', soltas.n = 0, false,
                   case when soltas.n > 0 then soltas.n || ' solta(s)' end from soltas
  union all select 'caixas_vazias', 'Caixas sem usuários habilitados', vazias.n = 0, false,
                   case when vazias.n > 0 then concat_ws(' · ',
                     case when vazias.sem_cadastro > 0 then vazias.sem_cadastro || ' sem pessoas cadastradas' end,
                     case when vazias.n - vazias.sem_cadastro > 0 then (vazias.n - vazias.sem_cadastro) || ' aguardando aceite do convite' end)
                     || ' (não recebem: vão para a área de cima)' end from vazias
  union all select 'temas', 'Temas com caixa na unidade', sem_tema.n = 0, false,
                   case when sem_tema.n > 0 then sem_tema.n || ' vão para o Corporativo ou a diretoria' end from sem_tema
  union all select 'pessoas', 'Cadastros completos', incompletas.n = 0, false,
                   case when incompletas.n > 0 then incompletas.n || ' incompleto(s), fora do envio' end from incompletas
  union all select 'convites', 'Convites aceitos', pendentes.n = 0, false,
                   case when pendentes.n > 0 then pendentes.n || ' aguardando (não bloqueia)' end from pendentes;
end $$;

notify pgrst, 'reload schema';
