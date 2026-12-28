-- Mega pacote · Processo interno, número do ente, protocolo por Unidade, juntada e Ente Público.
-- Decisões do Rafael (27/12/2026):
-- * Quem CRIA um processo tramita primeiro internamente: a origem é a área em que a pessoa está.
--   Sem órgão de origem e sem número de documento na criação; prazo opcional.
-- * O ofício do ente ou cai num processo que já existe (juntada) ou inicia um processo novo.
-- * O número do processo no ente (SEI) é o número principal mostrado; o LIA fica guardado por trás.
-- * Um protocolo por Unidade (e o do Corporativo). Sem protocolo próprio, a Unidade usa o do Corporativo.
-- * O ente público tem organograma, cadastrado pela equipe Liame; cada Unidade é vinculada a um ente.
-- Migração aditiva: nada das anteriores é editado.

alter type public.acao_andamento add value if not exists 'oficio_juntado';
alter type public.acao_andamento add value if not exists 'numero_ente_definido';

-- ================================================================ 1. Ente Público e organograma

create table public.ente_publico (
  id        uuid primary key default gen_random_uuid(),
  sigla     text not null unique check (sigla ~ '^[A-Z0-9]{2,20}(-[A-Z]{2})?$'),
  nome      text not null check (char_length(btrim(nome)) between 3 and 200),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
comment on table public.ente_publico is 'Ente público (ex.: Secretaria de Estado da Saúde). Cadastro da equipe Liame; informação pública.';

create table public.ente_setor (
  id          uuid primary key default gen_random_uuid(),
  ente_id     uuid not null references public.ente_publico (id),
  superior_id uuid references public.ente_setor (id),
  sigla       text not null check (sigla ~ '^[A-Z0-9][A-Z0-9/.-]{0,39}$'),
  nome        text not null check (char_length(btrim(nome)) between 2 and 200),
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  unique (ente_id, sigla),
  check (superior_id is distinct from id)
);
comment on table public.ente_setor is 'Setor do organograma do ente público: para onde a Unidade envia o ofício.';
create index ente_setor_superior on public.ente_setor (superior_id);

alter table public.ente_publico enable row level security;
alter table public.ente_setor enable row level security;
-- Organograma de órgão público é informação pública: quem está logado lê. Só funções gravam.
create policy ente_ler on public.ente_publico for select to authenticated using (true);
create policy ente_setor_ler on public.ente_setor for select to authenticated using (true);
revoke all on public.ente_publico, public.ente_setor from anon, authenticated;
grant select on public.ente_publico, public.ente_setor to authenticated;
-- Auditoria da troca de usuário, como em todas as tabelas de public; histórico não se apaga.
select privado.auditar_em_teste('public.ente_publico');
select privado.auditar_em_teste('public.ente_setor');
create trigger ente_publico_sem_apagar before delete on public.ente_publico
  for each row execute function privado.impede_alteracao();
create trigger ente_setor_sem_apagar before delete on public.ente_setor
  for each row execute function privado.impede_alteracao();

alter table public.unidade add column ente_id uuid references public.ente_publico (id);
comment on column public.unidade.ente_id is 'Ente público ao qual a Unidade presta contas (destino dos ofícios).';

create function privado.exige_equipe_liame() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.e_equipe_liame() then
    raise exception 'Só a equipe Liame cadastra entes públicos' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
end $$;
revoke all on function privado.exige_equipe_liame() from public;

create function public.salvar_ente(p_id uuid, p_sigla text, p_nome text, p_ativo boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform privado.exige_equipe_liame();
  if p_id is null then
    insert into public.ente_publico (sigla, nome, ativo) values (upper(btrim(p_sigla)), btrim(p_nome), coalesce(p_ativo, true))
    returning id into v_id;
  else
    update public.ente_publico set sigla = upper(btrim(p_sigla)), nome = btrim(p_nome), ativo = coalesce(p_ativo, true)
    where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'Ente não encontrado' using errcode = 'check_violation', hint = 'ente_invalido';
    end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Já existe um ente com essa sigla' using errcode = 'check_violation', hint = 'sigla_repetida';
end $$;

create function public.salvar_setor_ente(p_id uuid, p_ente uuid, p_superior uuid, p_sigla text, p_nome text, p_ativo boolean default true)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform privado.exige_equipe_liame();
  if not exists (select 1 from public.ente_publico e where e.id = p_ente) then
    raise exception 'Ente não encontrado' using errcode = 'check_violation', hint = 'ente_invalido';
  end if;
  if p_superior is not null and not exists (select 1 from public.ente_setor s where s.id = p_superior and s.ente_id = p_ente) then
    raise exception 'Setor superior de outro ente' using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
  -- Sem ciclo: o superior não pode estar abaixo do próprio setor.
  if p_id is not null and p_superior is not null and exists (
    with recursive acima(id) as (
      select p_superior union all
      select s.superior_id from public.ente_setor s join acima a on a.id = s.id where s.superior_id is not null)
    select 1 from acima where id = p_id) then
    raise exception 'O superior não pode estar abaixo do setor' using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
  if p_id is null then
    insert into public.ente_setor (ente_id, superior_id, sigla, nome, ativo)
    values (p_ente, p_superior, upper(btrim(p_sigla)), btrim(p_nome), coalesce(p_ativo, true))
    returning id into v_id;
  else
    update public.ente_setor set superior_id = p_superior, sigla = upper(btrim(p_sigla)), nome = btrim(p_nome), ativo = coalesce(p_ativo, true)
    where id = p_id and ente_id = p_ente returning id into v_id;
    if v_id is null then
      raise exception 'Setor não encontrado' using errcode = 'check_violation', hint = 'destino_invalido';
    end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Já existe um setor com essa sigla neste ente' using errcode = 'check_violation', hint = 'sigla_repetida';
end $$;

-- Importação em lote (lista colada ou proposta da leitura com IA, sempre conferida antes):
-- [{sigla, nome, superior}] na ordem do organograma; "superior" é a sigla do setor acima.
-- Setor que já existe (mesma sigla) é atualizado; nada é apagado.
create function public.importar_setores_ente(p_ente uuid, p_setores jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x jsonb;
  v_sup uuid;
  v_novos integer := 0;
  v_atualizados integer := 0;
  v_existia boolean;
begin
  perform privado.exige_equipe_liame();
  if not exists (select 1 from public.ente_publico e where e.id = p_ente) then
    raise exception 'Ente não encontrado' using errcode = 'check_violation', hint = 'ente_invalido';
  end if;
  if jsonb_typeof(p_setores) <> 'array' or jsonb_array_length(p_setores) not between 1 and 2000 then
    raise exception 'Lista de setores inválida' using errcode = 'check_violation', hint = 'lista_invalida';
  end if;
  for x in select * from jsonb_array_elements(p_setores) loop
    v_sup := null;
    if nullif(btrim(x ->> 'superior'), '') is not null then
      select s.id into v_sup from public.ente_setor s where s.ente_id = p_ente and s.sigla = upper(btrim(x ->> 'superior'));
      if v_sup is null then
        raise exception 'Setor superior % não encontrado na lista', x ->> 'superior' using errcode = 'check_violation', hint = 'lista_invalida';
      end if;
    end if;
    v_existia := exists (select 1 from public.ente_setor s where s.ente_id = p_ente and s.sigla = upper(btrim(x ->> 'sigla')));
    insert into public.ente_setor (ente_id, superior_id, sigla, nome)
    values (p_ente, v_sup, upper(btrim(x ->> 'sigla')), btrim(x ->> 'nome'))
    on conflict (ente_id, sigla) do update set superior_id = excluded.superior_id, nome = excluded.nome, ativo = true;
    if v_existia then v_atualizados := v_atualizados + 1; else v_novos := v_novos + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'novos', v_novos, 'atualizados', v_atualizados);
exception when check_violation then
  if sqlerrm like 'new row%' then
    raise exception 'Sigla ou nome fora do formato' using errcode = 'check_violation', hint = 'lista_invalida';
  end if;
  raise;
end $$;

-- Vincular a Unidade a um ente: a administração da entidade (como as demais configurações da
-- estrutura) ou a equipe Liame.
create function public.definir_ente_unidade(p_unidade uuid, p_ente uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_entidade uuid;
begin
  select u.entidade_id into v_entidade from public.unidade u where u.id = p_unidade;
  if v_entidade is null then
    raise exception 'Unidade não encontrada' using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  if not privado.pode_configurar(v_entidade) then
    return privado.recusar(v_entidade, 'unidade.ente', 'sem_permissao');
  end if;
  if p_ente is not null and not exists (select 1 from public.ente_publico e where e.id = p_ente and e.ativo) then
    raise exception 'Ente não encontrado' using errcode = 'check_violation', hint = 'ente_invalido';
  end if;
  update public.unidade set ente_id = p_ente where id = p_unidade;
  return jsonb_build_object('ok', true);
end $$;

drop function public.criar_unidade(uuid, text, text);
create function public.criar_unidade(p_entidade uuid, p_sigla text, p_nome text, p_ente uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'unidade.criar', 'sem_permissao');
  end if;
  if p_ente is not null and not exists (select 1 from public.ente_publico e where e.id = p_ente and e.ativo) then
    raise exception 'Ente não encontrado' using errcode = 'check_violation', hint = 'ente_invalido';
  end if;
  insert into public.unidade (entidade_id, sigla, nome, ente_id) values (p_entidade, upper(btrim(p_sigla)), btrim(p_nome), p_ente)
  returning id into v_id;
  insert into public.area (entidade_id, unidade_id, sigla, nome, e_diretoria)
  values (p_entidade, v_id, 'DIR', 'Diretoria', true);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Setores do ente da Unidade (para o "Para" do ofício).
create function public.setores_do_ente(p_unidade uuid) returns table (id uuid, sigla text, nome text, superior_id uuid, caminho text)
language sql stable security definer set search_path = '' as $$
  with recursive u as (
    select x.ente_id from public.unidade x
    where x.id = p_unidade and x.entidade_id in (select privado.entidades_do_usuario())
  ),
  arvore as (
    select s.id, s.sigla, s.nome, s.superior_id, s.sigla::text as caminho
    from public.ente_setor s join u on u.ente_id = s.ente_id
    where s.superior_id is null and s.ativo
    union all
    select s.id, s.sigla, s.nome, s.superior_id, a.caminho || '/' || s.sigla
    from public.ente_setor s join arvore a on a.id = s.superior_id
    where s.ativo
  )
  select id, sigla, nome, superior_id, caminho from arvore order by caminho
$$;

revoke all on function public.salvar_ente(uuid, text, text, boolean) from public, anon;
revoke all on function public.salvar_setor_ente(uuid, uuid, uuid, text, text, boolean) from public, anon;
revoke all on function public.importar_setores_ente(uuid, jsonb) from public, anon;
revoke all on function public.definir_ente_unidade(uuid, uuid) from public, anon;
revoke all on function public.criar_unidade(uuid, text, text, uuid) from public, anon;
revoke all on function public.setores_do_ente(uuid) from public, anon;
grant execute on function public.salvar_ente(uuid, text, text, boolean) to authenticated;
grant execute on function public.salvar_setor_ente(uuid, uuid, uuid, text, text, boolean) to authenticated;
grant execute on function public.importar_setores_ente(uuid, jsonb) to authenticated;
grant execute on function public.definir_ente_unidade(uuid, uuid) to authenticated;
grant execute on function public.criar_unidade(uuid, text, text, uuid) to authenticated;
grant execute on function public.setores_do_ente(uuid) to authenticated;

-- ================================================================ 2. Processo interno e número do ente

alter table public.processo alter column orgao_id drop not null;
alter table public.processo alter column prazo drop not null;
alter table public.processo alter column prazo_tipo drop not null;
alter table public.processo add constraint processo_prazo_completo check ((prazo is null) = (prazo_tipo is null));
alter table public.processo add column numero_ente text
  check (numero_ente is null or (char_length(btrim(numero_ente)) between 3 and 60 and numero_ente = btrim(numero_ente)));
comment on column public.processo.numero_ente is 'Número do processo no ente (SEI): número principal mostrado. O nup (LIA) fica guardado.';
create unique index processo_numero_ente on public.processo (entidade_id, numero_ente) where numero_ente is not null;
comment on column public.processo.orgao_id is 'Órgão do ente que enviou o ofício que iniciou o processo. Nulo: processo interno (criado na entidade).';

create or replace view public.vw_processo with (security_invoker = true) as
SELECT p.id,
    p.entidade_id,
    p.nup,
    p.tipo,
    p.assunto,
    p.objeto,
    p.numero_documento,
    p.orgao_id,
    o.sigla AS orgao_sigla,
    p.unidade_id,
    u.sigla AS unidade_sigla,
    p.recebido_em,
    p.prazo,
    p.prazo_tipo,
    p.prazo_dias,
    p.risco,
    p.concluido_em,
    p.criado_em,
    COALESCE(( SELECT array_agg(va.caminho ORDER BY va.caminho) AS array_agg
           FROM (processo_area pa
             JOIN vw_area va ON ((va.id = pa.area_id)))
          WHERE ((pa.processo_id = p.id) AND pa.aberta AND (pa.papel = 'providencias'::papel_processo))), '{}'::text[]) AS providencias,
    COALESCE(( SELECT array_agg(va.caminho ORDER BY va.caminho) AS array_agg
           FROM (processo_area pa
             JOIN vw_area va ON ((va.id = pa.area_id)))
          WHERE ((pa.processo_id = p.id) AND pa.aberta AND (pa.papel = 'conhecimento'::papel_processo))), '{}'::text[]) AS conhecimento,
    COALESCE(( SELECT array_agg(pa.area_id) AS array_agg
           FROM processo_area pa
          WHERE ((pa.processo_id = p.id) AND pa.aberta)), '{}'::uuid[]) AS areas_abertas,
    ( SELECT max(a.criado_em) AS max
           FROM andamento a
          WHERE ((a.processo_id = p.id) AND (a.ator <> 'monitor'::ator_andamento))) AS ultima_movimentacao,
    privado.chave_busca(p.nup) AS nup_busca,
    privado.chave_busca(p.numero_documento) AS numero_busca,
    p.numero_ente,
    COALESCE(p.numero_ente, p.nup) AS numero,
    privado.chave_busca(p.numero_ente) AS numero_ente_busca
   FROM ((processo p
     LEFT JOIN orgao_externo o ON ((o.id = p.orgao_id)))
     JOIN unidade u ON ((u.id = p.unidade_id)));

create or replace view public.vw_controle with (security_invoker = true) as
SELECT pa.processo_id AS id,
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
    o.sigla AS orgao_sigla,
    p.prazo,
    r.data AS retorno_data,
    vo.caminho AS retorno_origem,
    COALESCE(( SELECT array_agg(va.caminho ORDER BY va.caminho) AS array_agg
           FROM (processo_area pp
             JOIN vw_area va ON ((va.id = pp.area_id)))
          WHERE ((pp.processo_id = pa.processo_id) AND pp.aberta AND (pp.papel = 'providencias'::papel_processo))), '{}'::text[]) AS providencias_abertas,
    privado.parado_desde(pa.processo_id, pa.area_id, pa.ciclo, pa.aberta_em) AS parado_desde,
    r.area_origem_id AS retorno_devido_origem_id,
    p.numero_ente,
    COALESCE(p.numero_ente, p.nup) AS numero
   FROM ((((processo_area pa
     JOIN processo p ON ((p.id = pa.processo_id)))
     LEFT JOIN orgao_externo o ON ((o.id = p.orgao_id)))
     LEFT JOIN retorno_programado r ON (((r.processo_id = pa.processo_id) AND (r.area_destino_id = pa.area_id) AND (r.situacao = 'pendente'::situacao_retorno))))
     LEFT JOIN vw_area vo ON ((vo.id = r.area_origem_id)))
  WHERE pa.aberta;

create or replace view public.vw_caixa_area with (security_invoker = true) as
SELECT pa.processo_id AS id,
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
    o.sigla AS orgao_sigla,
    p.prazo,
    p.concluido_em,
    COALESCE(( SELECT array_agg(va.caminho ORDER BY va.caminho) AS array_agg
           FROM (processo_area pp
             JOIN vw_area va ON ((va.id = pp.area_id)))
          WHERE ((pp.processo_id = pa.processo_id) AND pp.aberta AND (pp.papel = 'providencias'::papel_processo))), '{}'::text[]) AS providencias_abertas,
    COALESCE(((NOT pa.aberta) AND (saida.acao = 'tramitado'::acao_andamento) AND (saida.area_id = pa.area_id)), false) AS encaminhado,
        CASE
            WHEN ((NOT pa.aberta) AND (saida.acao = 'tramitado'::acao_andamento) AND (saida.area_id = pa.area_id)) THEN saida.criado_em
            ELSE NULL::timestamp with time zone
        END AS enviado_em,
        CASE
            WHEN ((NOT pa.aberta) AND (saida.acao = 'tramitado'::acao_andamento) AND (saida.area_id = pa.area_id)) THEN COALESCE(( SELECT array_agg(d.value ORDER BY d.value) AS array_agg
               FROM jsonb_array_elements_text((saida.detalhe -> 'destinos'::text)) d(value)), '{}'::text[])
            ELSE NULL::text[]
        END AS enviado_para,
    rd.data AS retorno_data,
    vo.caminho AS retorno_origem,
    ra.data AS aguardando_data,
    vd.caminho AS aguardando_de,
    p.numero_ente,
    COALESCE(p.numero_ente, p.nup) AS numero
   FROM (((((((processo_area pa
     JOIN processo p ON ((p.id = pa.processo_id)))
     LEFT JOIN orgao_externo o ON ((o.id = p.orgao_id)))
     LEFT JOIN LATERAL ( SELECT an.acao,
            an.area_id,
            an.criado_em,
            an.detalhe
           FROM andamento an
          WHERE ((an.processo_id = pa.processo_id) AND (NOT pa.aberta) AND (an.criado_em <= pa.fechada_em) AND (((an.area_id = pa.area_id) AND (an.acao = ANY (ARRAY['tramitado'::acao_andamento, 'concluido_area'::acao_andamento, 'ciencia'::acao_andamento, 'devolvido_diretoria'::acao_andamento, 'respondido'::acao_andamento, 'conclusao_excepcional'::acao_andamento])) AND (NOT COALESCE(((an.detalhe ->> 'manteve_aberto'::text))::boolean, false))) OR (an.acao = ANY (ARRAY['respondido'::acao_andamento, 'conclusao_excepcional'::acao_andamento, 'redistribuido'::acao_andamento]))))
          ORDER BY an.criado_em DESC, an.ordem DESC
         LIMIT 1) saida ON (true))
     LEFT JOIN retorno_programado rd ON (((rd.processo_id = pa.processo_id) AND (rd.area_destino_id = pa.area_id) AND (rd.situacao = 'pendente'::situacao_retorno))))
     LEFT JOIN vw_area vo ON ((vo.id = rd.area_origem_id)))
     LEFT JOIN LATERAL ( SELECT r.data,
            r.area_destino_id
           FROM retorno_programado r
          WHERE ((r.processo_id = pa.processo_id) AND (r.area_origem_id = pa.area_id) AND (r.situacao = 'pendente'::situacao_retorno))
          ORDER BY r.data
         LIMIT 1) ra ON (true))
     LEFT JOIN vw_area vd ON ((vd.id = ra.area_destino_id)));

-- Processo interno: nasce na área de quem cria, aberto para providências, sem documento inicial
-- (a pessoa inclui o primeiro documento no editor e tramita). Prazo opcional.
create function public.iniciar_processo(
  p_perfil uuid, p_unidade uuid, p_tipo text, p_assunto text, p_objeto text,
  p_prazo_tipo public.prazo_tipo, p_prazo_dias integer, p_prazo_data date, p_risco text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_hoje date := privado.hoje();
  v_prazo date;
  v_numero integer;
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
  if p_prazo_tipo = 'data_fixa' then
    if p_prazo_data is null or p_prazo_data < v_hoje then
      raise exception 'Prazo final antes de hoje' using errcode = 'check_violation', hint = 'prazo_invalido';
    end if;
    v_prazo := p_prazo_data;
  elsif p_prazo_tipo is not null then
    if p_prazo_dias is null or p_prazo_dias not between 1 and 365 then
      raise exception 'Prazo em dias: de 1 a 365' using errcode = 'check_violation', hint = 'prazo_invalido';
    end if;
    v_prazo := public.calcular_prazo(v_perfil.entidade_id, v_hoje, p_prazo_dias, p_prazo_tipo);
  end if;

  v_numero := privado.proximo_numero(v_perfil.entidade_id, 'processo', extract(year from v_hoje)::integer);
  insert into public.processo (
    entidade_id, nup, tipo, assunto, objeto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo, prazo_dias, risco, criado_por
  ) values (
    v_perfil.entidade_id,
    format('LIA-%s.%s', extract(year from v_hoje)::integer, lpad(v_numero::text, 6, '0')),
    btrim(p_tipo), btrim(p_assunto), nullif(btrim(p_objeto), ''), null, p_unidade, v_hoje, v_prazo, p_prazo_tipo,
    case when p_prazo_tipo in ('corridos', 'uteis') then p_prazo_dias end,
    nullif(btrim(p_risco), ''), v_perfil.user_id
  ) returning * into v_proc;

  insert into public.processo_area (processo_id, entidade_id, area_id, papel, origem)
  values (v_proc.id, v_proc.entidade_id, v_perfil.area_id, 'providencias', 'gerado');
  perform privado.receber_e_atribuir(v_perfil, v_proc.id);
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'autuado', jsonb_build_object(
    'nup', v_proc.nup, 'interno', true, 'prazo', v_proc.prazo, 'prazo_tipo', v_proc.prazo_tipo, 'prazo_dias', v_proc.prazo_dias));
  return v_proc.id;
end $$;
revoke all on function public.iniciar_processo(uuid, uuid, text, text, text, public.prazo_tipo, integer, date, text) from public, anon;
grant execute on function public.iniciar_processo(uuid, uuid, text, text, text, public.prazo_tipo, integer, date, text) to authenticated;

-- Número do processo no ente, depois de criado (ex.: o ente respondeu ao ofício do Caso II com o
-- número do processo que abriu). Só preenche: uma vez definido, não muda (histórico não se edita).
create function public.definir_numero_ente(p_perfil uuid, p_processo uuid, p_numero text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  perform privado.gravar_numero_ente(v_perfil, v_proc, p_numero);
end $$;

create function privado.gravar_numero_ente(p_perfil public.perfil, p_proc public.processo, p_numero text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_numero text := nullif(btrim(coalesce(p_numero, '')), '');
begin
  if v_numero is null then
    return;
  end if;
  if p_proc.numero_ente is not null then
    if p_proc.numero_ente = v_numero then
      return;
    end if;
    raise exception 'Este processo já tem número no ente' using errcode = 'check_violation', hint = 'numero_ente_definido';
  end if;
  if exists (select 1 from public.processo p where p.entidade_id = p_proc.entidade_id and p.numero_ente = v_numero) then
    raise exception 'Já existe um processo com este número do ente' using errcode = 'check_violation', hint = 'processo_ente_existe';
  end if;
  update public.processo set numero_ente = v_numero where id = p_proc.id;
  perform privado.registrar_andamento(p_perfil, p_proc.id, 'numero_ente_definido',
    jsonb_build_object('numero', v_numero, 'nup', p_proc.nup));
end $$;
revoke all on function privado.gravar_numero_ente(public.perfil, public.processo, text) from public;
revoke all on function public.definir_numero_ente(uuid, uuid, text) from public, anon;
grant execute on function public.definir_numero_ente(uuid, uuid, text) to authenticated;

-- ================================================================ 3. Protocolo por Unidade

alter table public.unidade add column caixa_protocolo_id uuid references public.area (id);
comment on column public.unidade.caixa_protocolo_id is
  'Caixa do protocolo da Unidade (área da própria Unidade). Criada com a Unidade (I7 do PR #35); nula só se alguém a tirar: aí a Diretoria da Unidade.';

create function privado.valida_protocolo_unidade() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.area%rowtype;
begin
  if tg_op = 'UPDATE' and new.caixa_protocolo_id is not distinct from old.caixa_protocolo_id then
    return new;
  end if;
  if new.caixa_protocolo_id is null and tg_op = 'INSERT' then
    return new;
  end if;
  if coalesce(current_setting('liame.definindo_caixa_protocolo', true), '') <> '1'
     and current_setting('role') in ('authenticated', 'anon') then
    raise exception 'A caixa do protocolo só é alterada pela configuração própria' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if new.caixa_protocolo_id is null then
    return new;
  end if;
  select * into v from public.area where id = new.caixa_protocolo_id;
  if not v.ativa then
    raise exception 'A caixa do protocolo precisa estar ativa' using errcode = 'check_violation', hint = 'caixa_protocolo_inativa';
  end if;
  if v.unidade_id is distinct from new.id then
    raise exception 'A caixa do protocolo é uma área da própria Unidade' using errcode = 'check_violation', hint = 'caixa_protocolo_unidade';
  end if;
  return new;
end $$;
create trigger unidade_caixa_protocolo before insert or update of caixa_protocolo_id on public.unidade
  for each row execute function privado.valida_protocolo_unidade();

-- Protocolo que trata a mensagem (I7 do PR #35):
--   · para a entidade (sem Unidade): o protocolo do Corporativo;
--   · para uma Unidade: o Protocolo da Unidade; sem ninguém habilitado nele, a Diretoria da
--     Unidade e, sem ninguém nela, a caixa máxima. Sequência fixa, qualquer que seja a posição do
--     Protocolo no organograma (I5 da reauditoria: um Protocolo ligado a uma gerência não passa por
--     ela). Nunca volta ao protocolo do Corporativo só porque o da Unidade está vazio. Calculado na
--     hora: quando o Protocolo volta a ter alguém, os ofícios seguintes vão para ele; os processos já
--     abertos não mudam de lugar.
-- I3 da 2ª reauditoria: a sequência vale também sem Diretoria ativa (reorganização em curso): o
-- Protocolo nunca serve de ponto de partida para subir pelo organograma. Sem ninguém em nenhum
-- dos três degraus, nula (o tratamento já existente de "sem destino").
create function privado.protocolo_da_unidade(p_entidade uuid, p_unidade uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when p_unidade is null then privado.caixa_do_protocolo(p_entidade) else (
    select coalesce(
      (select x.id from privado.areas_com_alguem(array[u.caixa_protocolo_id]) x(id) where u.caixa_protocolo_id is not null),
      (select x.id from public.area d cross join lateral privado.areas_com_alguem(array[d.id]) x(id)
        where d.unidade_id = u.id and d.e_diretoria and d.ativa order by d.id limit 1),
      (select x.id from privado.areas_com_alguem(array[coalesce(u.caixa_maxima_id,
         (select dex.id from public.area dex where dex.entidade_id = p_entidade and dex.e_diretoria_executiva and dex.ativa))]) x(id)))
    from public.unidade u
    where u.id = p_unidade and u.entidade_id = p_entidade) end
$$;
revoke all on function privado.protocolo_da_unidade(uuid, uuid) from public;

-- Quem abre a Entrada: a administração, o protocolo do Corporativo e o protocolo de cada Unidade.
create or replace function privado.pode_conferir_perfil(p public.perfil) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(privado.perfil_vigente(p, 'operacao')
     and (p.papel = 'admin_entidade'
          or (p.papel in ('diretor', 'area') and p.area_id is not null
              and (p.area_id = privado.caixa_do_protocolo(p.entidade_id)
                   or exists (select 1 from public.unidade u
                              where u.entidade_id = p.entidade_id
                                and privado.protocolo_da_unidade(p.entidade_id, u.id) = p.area_id)))), false)
$$;

-- Quem trata cada mensagem: a administração ou o protocolo da Unidade de destino.
create function privado.trata_mensagem(p public.perfil, p_para_unidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(privado.pode_conferir_perfil(p)
     and (p.papel = 'admin_entidade' or p.area_id = privado.protocolo_da_unidade(p.entidade_id, p_para_unidade)), false)
$$;
revoke all on function privado.trata_mensagem(public.perfil, uuid) from public;

create function privado.ve_mensagem(p_entidade uuid, p_para_unidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select privado.trata_mensagem(p, p_para_unidade) from public.perfil p
                   where p.id = privado.perfil_em_uso() and p.user_id = (select auth.uid())
                     and p.entidade_id = p_entidade), false)
$$;
revoke all on function privado.ve_mensagem(uuid, uuid) from public;

create or replace function privado.travar_mensagem(v_perfil public.perfil, p_mensagem uuid) returns public.mensagem_entrada
language plpgsql security definer set search_path = '' as $$
declare
  m public.mensagem_entrada;
begin
  perform privado.exige_simulacao();
  select * into m from public.mensagem_entrada where id = p_mensagem and entidade_id = v_perfil.entidade_id for update;
  if not found then
    raise exception 'Mensagem não encontrada' using errcode = 'check_violation', hint = 'mensagem_invalida';
  end if;
  if privado.trata_mensagem(v_perfil, m.para_unidade_id) is not true then
    raise exception 'Só o protocolo e a administração tratam a Entrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if m.situacao <> 'nova' then
    raise exception 'Esta mensagem já foi tratada' using errcode = 'check_violation', hint = 'mensagem_ja_tratada';
  end if;
  return m;
end $$;

create function public.definir_protocolo_unidade(p_unidade uuid, p_area uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_entidade uuid;
  v_situacao public.situacao_entidade;
begin
  perform privado.exige_simulacao();
  select u.entidade_id into v_entidade from public.unidade u where u.id = p_unidade;
  select e.situacao into v_situacao from public.entidade e where e.id = v_entidade for no key update;
  if v_situacao is null or not privado.pode_definir_caixa_maxima(v_entidade, v_situacao) then
    return privado.recusar(v_entidade, 'caixa_protocolo.unidade',
                           case when v_situacao in ('implantacao', 'ativa') or v_situacao is null then 'sem_permissao'
                                else 'entidade_suspensa' end);
  end if;
  perform set_config('liame.definindo_caixa_protocolo', '1', true);
  update public.unidade set caixa_protocolo_id = p_area where id = p_unidade;
  perform set_config('liame.definindo_caixa_protocolo', '', true);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.definir_protocolo_unidade(uuid, uuid) from public, anon;
grant execute on function public.definir_protocolo_unidade(uuid, uuid) to authenticated;

-- Protocolos de cada Unidade, para a tela de configuração (quem pode conferir a estrutura vê).
create function public.protocolos_das_unidades(p_entidade uuid) returns table (unidade_id uuid, area_id uuid, caminho text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.caixa_protocolo_id, privado.caminho_area(u.caixa_protocolo_id)
  from public.unidade u
  where u.entidade_id = p_entidade and p_entidade in (select privado.entidades_do_usuario())
$$;
revoke all on function public.protocolos_das_unidades(uuid) from public, anon;
grant execute on function public.protocolos_das_unidades(uuid) to authenticated;

-- I7 do PR #35 · Toda Unidade nasce com duas caixas, Diretoria e Protocolo; o Corporativo, com a
-- Diretoria Executiva e o seu Protocolo. Sem configuração manual por Unidade. Vale para todos os
-- caminhos de criação (funil, administração, importação do organograma, seed): o gatilho cria o
-- Protocolo junto com a Unidade (ou a entidade). O Protocolo fica no topo do organograma, ao lado da
-- Diretoria (sem ligação): trocar ou desativar a Diretoria continua sem passo a mais, e o Protocolo
-- sem ninguém já sobe para a Diretoria pela regra da caixa sem ninguém.
-- Nunca duplica: uma caixa ativa "Protocolo" (sigla PROT ou PROTOCOLO, ou esse nome) já existente
-- na Unidade é a usada. A sigla nova é PROTOCOLO (ou PROTOCOLO2, 3… se a sigla estiver ocupada).
create function privado.garantir_protocolo(p_entidade uuid, p_unidade uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_sigla text := 'PROTOCOLO';
  n integer := 1;
begin
  select a.id into v_id from public.area a
   where a.entidade_id = p_entidade and a.unidade_id is not distinct from p_unidade and a.ativa
     and (a.sigla in ('PROT', 'PROTOCOLO') or lower(btrim(a.nome)) = 'protocolo')
   order by (a.sigla = 'PROTOCOLO') desc, (a.sigla = 'PROT') desc, a.criado_em, a.id
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  while exists (select 1 from public.area a where a.entidade_id = p_entidade
                  and a.unidade_id is not distinct from p_unidade and a.sigla = v_sigla) loop
    n := n + 1;
    v_sigla := 'PROTOCOLO' || n;
  end loop;
  insert into public.area (entidade_id, unidade_id, sigla, nome)
  values (p_entidade, p_unidade, v_sigla, 'Protocolo')
  returning id into v_id;
  return v_id;
end $$;
revoke all on function privado.garantir_protocolo(uuid, uuid) from public;

create function privado.protocolo_ao_criar_unidade() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_just text;
begin
  if new.caixa_protocolo_id is null and new.ativa then
    v_just := current_setting('liame.justificativa', true);
    perform set_config('liame.definindo_caixa_protocolo', '1', true);
    perform set_config('liame.justificativa', 'Protocolo criado automaticamente (I7 do PR #35).', true);
    update public.unidade set caixa_protocolo_id = privado.garantir_protocolo(new.entidade_id, new.id) where id = new.id;
    perform set_config('liame.justificativa', coalesce(v_just, ''), true);
    perform set_config('liame.definindo_caixa_protocolo', '', true);
  end if;
  return null;
end $$;
create trigger unidade_nasce_com_protocolo after insert on public.unidade
  for each row execute function privado.protocolo_ao_criar_unidade();

create function privado.protocolo_ao_criar_entidade() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_just text;
begin
  if new.caixa_protocolo_id is null then
    v_just := current_setting('liame.justificativa', true);
    perform set_config('liame.definindo_caixa_protocolo', '1', true);
    perform set_config('liame.justificativa', 'Protocolo criado automaticamente (I7 do PR #35).', true);
    update public.entidade set caixa_protocolo_id = privado.garantir_protocolo(new.id, null) where id = new.id;
    perform set_config('liame.justificativa', coalesce(v_just, ''), true);
    perform set_config('liame.definindo_caixa_protocolo', '', true);
  end if;
  return null;
end $$;
create trigger entidade_nasce_com_protocolo after insert on public.entidade
  for each row execute function privado.protocolo_ao_criar_entidade();

revoke all on function privado.protocolo_ao_criar_unidade(), privado.protocolo_ao_criar_entidade() from public;

-- I4 da reauditoria · Organograma importado que já traz o Protocolo (sigla PROT/PROTOCOLO ou nome
-- "Protocolo"), na criação de uma Unidade: a caixa do arquivo passa a ser o Protocolo da Unidade e a
-- criada automaticamente na mesma transação (ainda vazia, sem ninguém e sem processo) sai. Nunca
-- ficam duas, e a sigla do arquivo não esbarra na automática.
create function privado.protocolo_do_arquivo_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_auto uuid;
  v_just text;
begin
  -- O próprio Protocolo automático (criado com a GUC ligada) passa direto.
  if new.unidade_id is null or coalesce(current_setting('liame.definindo_caixa_protocolo', true), '') = '1'
     or not (new.sigla in ('PROT', 'PROTOCOLO') or lower(btrim(new.nome)) = 'protocolo') then
    return new;
  end if;
  select a.id into v_auto from public.unidade u join public.area a on a.id = u.caixa_protocolo_id
   where u.id = new.unidade_id and a.criado_em = now() and a.nome = 'Protocolo' and a.sigla ~ '^PROTOCOLO[0-9]*$'
     and not exists (select 1 from public.perfil p where p.area_id = a.id)
     and not exists (select 1 from public.processo_area pa where pa.area_id = a.id);
  if v_auto is null then
    return new;
  end if;
  v_just := current_setting('liame.justificativa', true);
  perform set_config('liame.definindo_caixa_protocolo', '1', true);
  perform set_config('liame.justificativa', 'Protocolo do organograma importado (I4 da reauditoria do PR #35).', true);
  update public.unidade set caixa_protocolo_id = null where id = new.unidade_id;
  delete from public.area where id = v_auto;
  perform set_config('liame.justificativa', coalesce(v_just, ''), true);
  perform set_config('liame.definindo_caixa_protocolo', '', true);
  return new;
end $$;

create function privado.protocolo_do_arquivo_depois() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_just text;
begin
  if new.unidade_id is not null and new.ativa and coalesce(current_setting('liame.definindo_caixa_protocolo', true), '') <> '1'
     and (new.sigla in ('PROT', 'PROTOCOLO') or lower(btrim(new.nome)) = 'protocolo')
     and exists (select 1 from public.unidade u where u.id = new.unidade_id and u.caixa_protocolo_id is null) then
    v_just := current_setting('liame.justificativa', true);
    perform set_config('liame.definindo_caixa_protocolo', '1', true);
    perform set_config('liame.justificativa', 'Protocolo do organograma importado (I4 da reauditoria do PR #35).', true);
    update public.unidade set caixa_protocolo_id = new.id where id = new.unidade_id;
    perform set_config('liame.justificativa', coalesce(v_just, ''), true);
    perform set_config('liame.definindo_caixa_protocolo', '', true);
  end if;
  return null;
end $$;
create trigger area_protocolo_do_arquivo_antes before insert on public.area
  for each row execute function privado.protocolo_do_arquivo_antes();
create trigger area_protocolo_do_arquivo_depois after insert on public.area
  for each row execute function privado.protocolo_do_arquivo_depois();
revoke all on function privado.protocolo_do_arquivo_antes(), privado.protocolo_do_arquivo_depois() from public;

-- O Protocolo automático não conta como "caixa" ao reconhecer a Diretoria Executiva de entidade
-- antiga (ela é a única caixa no topo do Corporativo além dele).
create or replace function privado.reconhecer_dex(p_entidade uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  if exists (select 1 from public.area a where a.entidade_id = p_entidade and a.e_diretoria_executiva) then
    return 'ja_tinha';
  end if;
  v_ids := array(select a.id from public.area a
                 where a.entidade_id = p_entidade and a.unidade_id is null and a.ativa and a.ligada_a_id is null and not a.e_diretoria
                   and a.id is distinct from (select e.caixa_protocolo_id from public.entidade e where e.id = p_entidade));
  if cardinality(v_ids) <> 1 then
    return case when cardinality(v_ids) = 0 then 'sem_candidata' else 'ambigua' end;
  end if;
  update public.area set e_diretoria_executiva = true where id = v_ids[1];
  perform privado.registrar_admin(p_entidade, 'area.reconhecer_dex', 'area', v_ids[1], null,
    jsonb_build_object('e_diretoria_executiva', true), 'sucesso', 'Transição da Fase 2.5b1: única caixa no topo do Corporativo.');
  return 'marcada';
end $$;

-- Unidade vazia continua podendo ser excluída na implantação: a Diretoria e o Protocolo que nasceram
-- com ela não contam (sem pessoas, processos nem caixas abaixo).
create or replace function public.excluir_unidade(p_unidade uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.unidade%rowtype;
begin
  select * into v from public.unidade where id = p_unidade;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'unidade.excluir', 'sem_permissao');
  end if;
  perform privado.trava_estrutura(v.entidade_id);
  select * into v from public.unidade where id = p_unidade for update;
  if not exists (select 1 from public.entidade e where e.id = v.entidade_id and e.situacao = 'implantacao')
     or exists (select 1 from public.area a where a.unidade_id = v.id and not a.e_diretoria and a.id is distinct from v.caixa_protocolo_id)
     or exists (select 1 from public.area a where a.ligada_a_id in (select id from public.area where unidade_id = v.id))
     or exists (select 1 from public.perfil p where p.unidade_id = v.id)
     or exists (select 1 from public.pessoa pe join public.area a on a.id = pe.area_id where a.unidade_id = v.id)
     or exists (select 1 from public.processo pr where pr.unidade_id = v.id)
     or exists (select 1 from public.tema_destino t where t.unidade_id = v.id)
     or exists (select 1 from public.tema_acompanhamento t where t.unidade_id = v.id)
     or exists (select 1 from public.cargo c where c.unidade_id = v.id)
     or exists (select 1 from public.monitor_unidade m where m.unidade_id = v.id) then
    raise exception 'A unidade não está vazia: desative-a' using errcode = 'check_violation', hint = 'unidade_nao_vazia';
  end if;
  perform set_config('liame.definindo_caixa_protocolo', '1', true);
  update public.unidade set caixa_protocolo_id = null where id = v.id;
  perform set_config('liame.definindo_caixa_protocolo', '', true);
  delete from public.area where unidade_id = v.id;
  delete from public.unidade where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'unidade.excluir', 'unidade', v.id,
    jsonb_build_object('sigla', v.sigla, 'nome', v.nome), null);
  return jsonb_build_object('ok', true);
end $$;

-- Liberação: o Protocolo automático não aparece como "caixa sem lugar no organograma".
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
                 and not a.e_diretoria and not a.e_diretoria_executiva
                 -- O Protocolo fica ao lado da Diretoria por desenho (I7 do PR #35): não é caixa solta.
                 and not exists (select 1 from public.unidade un where un.caixa_protocolo_id = a.id)
                 and not exists (select 1 from public.entidade e where e.caixa_protocolo_id = a.id)),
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

-- Entidades e Unidades que já existem: ganham o Protocolo agora (o configurado fica como está;
-- processos, lotações, configurações e históricos não mudam). Sem duplicar (garantir_protocolo).
do $$
declare
  r record;
begin
  for r in select e.id from public.entidade e where e.caixa_protocolo_id is null order by e.id loop
    update public.entidade set caixa_protocolo_id = privado.garantir_protocolo(r.id, null) where id = r.id;
  end loop;
  for r in select u.id, u.entidade_id from public.unidade u where u.caixa_protocolo_id is null and u.ativa order by u.entidade_id, u.id loop
    update public.unidade set caixa_protocolo_id = privado.garantir_protocolo(r.entidade_id, r.id) where id = r.id;
  end loop;
end $$;

-- ================================================================ 4. Entrada: número do processo no ente e juntada

alter table public.mensagem_entrada add column numero_processo_ente text
  check (numero_processo_ente is null or char_length(btrim(numero_processo_ente)) between 3 and 60);
alter table public.mensagem_entrada add column juntada boolean not null default false;
comment on column public.mensagem_entrada.numero_processo_ente is 'Número do processo no ente (SEI) que veio no ofício.';
comment on column public.mensagem_entrada.juntada is 'O ofício entrou num processo que já existia (em vez de iniciar um).';
-- Um processo recebe vários ofícios ao longo da vida: o índice único caiu.
drop index public.mensagem_entrada_processo;
create index mensagem_entrada_processo on public.mensagem_entrada (processo_id) where processo_id is not null;

drop function public.simular_mensagem(uuid, uuid, uuid, text, text, text, text, text);
create function public.simular_mensagem(
  p_entidade uuid, p_para_unidade uuid, p_orgao uuid, p_remetente_nome text, p_remetente_email text,
  p_assunto text, p_numero_documento text, p_texto text, p_numero_processo_ente text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_situacao public.situacao_entidade;
begin
  perform privado.exige_simulacao();
  select e.situacao into v_situacao from public.entidade e where e.id = p_entidade;
  if v_situacao is null or v_situacao = 'suspensa'
     or not (privado.e_equipe_liame() or privado.tem_papel(p_entidade, array['admin_entidade']::public.papel[])) then
    raise exception 'Sem permissão para simular' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if not exists (select 1 from public.orgao_externo o where o.id = p_orgao and o.entidade_id = p_entidade and o.ativo) then
    raise exception 'Órgão inválido ou inativo' using errcode = 'check_violation', hint = 'orgao_invalido';
  end if;
  if p_para_unidade is not null
     and not exists (select 1 from public.unidade u where u.id = p_para_unidade and u.entidade_id = p_entidade and u.ativa) then
    raise exception 'Unidade inválida ou inativa' using errcode = 'check_violation', hint = 'unidade_inativa';
  end if;
  insert into public.mensagem_entrada (entidade_id, para_unidade_id, orgao_id, remetente_nome, remetente_email,
                                       assunto, numero_documento, texto, criado_por, numero_processo_ente)
  values (p_entidade, p_para_unidade, p_orgao, btrim(p_remetente_nome), lower(btrim(p_remetente_email)),
          btrim(p_assunto), nullif(btrim(p_numero_documento), ''), p_texto, (select auth.uid()),
          nullif(btrim(coalesce(p_numero_processo_ente, '')), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.simular_mensagem(uuid, uuid, uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.simular_mensagem(uuid, uuid, uuid, text, text, text, text, text, text) to authenticated;

create or replace function privado.retrato_mensagem(m public.mensagem_entrada) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'recebida_em', m.recebida_em, 'remetente_nome', m.remetente_nome, 'remetente_email', m.remetente_email,
    'assunto', m.assunto, 'numero_documento', m.numero_documento, 'situacao', m.situacao, 'motivo', m.motivo,
    'tratada_em', m.tratada_em, 'numero_processo_ente', m.numero_processo_ente, 'juntada', m.juntada,
    'orgao', (select jsonb_build_object('id', o.id, 'sigla', o.sigla, 'nome', o.nome) from public.orgao_externo o where o.id = m.orgao_id),
    'para', (select jsonb_build_object('id', u.id, 'sigla', u.sigla, 'nome', u.nome) from public.unidade u where u.id = m.para_unidade_id),
    'processo', (select jsonb_build_object('id', p.id, 'nup', p.nup, 'numero', coalesce(p.numero_ente, p.nup))
                 from public.processo p where p.id = m.processo_id))
$$;

-- Entrada: cada protocolo vê as mensagens que trata (a administração vê todas).
create or replace function public.entrada(
  p_entidade uuid, p_situacao public.situacao_mensagem default 'nova', p_pagina integer default 1,
  p_unidade uuid default null, p_sem_unidade boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tam constant integer := 50;
begin
  perform privado.exige_simulacao();
  if not privado.pode_conferir(p_entidade) then
    return null;
  end if;
  return jsonb_build_object(
    'protocolo', (select jsonb_build_object('id', a.id, 'caminho', privado.caminho_area(a.id))
                  from public.area a where a.id = privado.caixa_do_protocolo(p_entidade)),
    'contagem', (select jsonb_build_object(
                   'nova', count(*) filter (where m.situacao = 'nova'),
                   'iniciada', count(*) filter (where m.situacao = 'iniciada'),
                   'nao_processo', count(*) filter (where m.situacao = 'nao_processo'))
                 from public.mensagem_entrada m where m.entidade_id = p_entidade
                   and privado.mensagem_no_filtro(m.para_unidade_id, p_unidade, p_sem_unidade)
                   and privado.ve_mensagem(m.entidade_id, m.para_unidade_id)),
    'pagina', greatest(p_pagina, 1), 'por_pagina', v_tam,
    'total', (select count(*) from public.mensagem_entrada m where m.entidade_id = p_entidade and m.situacao = p_situacao
                and privado.mensagem_no_filtro(m.para_unidade_id, p_unidade, p_sem_unidade)
                and privado.ve_mensagem(m.entidade_id, m.para_unidade_id)),
    'itens', (select coalesce(jsonb_agg(privado.retrato_mensagem(x) order by x.recebida_em desc, x.ordem desc), '[]'::jsonb)
              from (select m.* from public.mensagem_entrada m
                    where m.entidade_id = p_entidade and m.situacao = p_situacao
                      and privado.mensagem_no_filtro(m.para_unidade_id, p_unidade, p_sem_unidade)
                      and privado.ve_mensagem(m.entidade_id, m.para_unidade_id)
                    order by m.recebida_em desc, m.ordem desc
                    offset (greatest(p_pagina, 1) - 1) * v_tam limit v_tam) x));
end $$;

create or replace function public.entrada_novas(p_entidade uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when privado.recurso_ligado('entrada_simulada') and privado.pode_conferir(p_entidade)
              then (select count(*)::integer from public.mensagem_entrada m
                    where m.entidade_id = p_entidade and m.situacao = 'nova' and privado.ve_mensagem(m.entidade_id, m.para_unidade_id))
         end
$$;

create or replace function public.abrir_mensagem(p_entidade uuid, p_mensagem uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.mensagem_entrada;
begin
  perform privado.exige_simulacao();
  if not privado.pode_conferir(p_entidade) then
    raise exception 'Sem permissão para abrir a mensagem' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  select * into m from public.mensagem_entrada where id = p_mensagem and entidade_id = p_entidade;
  if not found or not privado.ve_mensagem(m.entidade_id, m.para_unidade_id) then
    raise exception 'Mensagem não encontrada' using errcode = 'check_violation', hint = 'mensagem_invalida';
  end if;
  insert into public.acesso_mensagem (entidade_id, mensagem_id, user_id) values (m.entidade_id, m.id, (select auth.uid()));
  return privado.retrato_mensagem(m) || jsonb_build_object('texto', m.texto);
end $$;

create or replace function public.mensagem_do_processo(p_processo uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'remetente_nome', m.remetente_nome, 'recebida_em', m.recebida_em)
  from public.mensagem_entrada m
  where m.processo_id = p_processo and not m.juntada
    and privado.recurso_ligado('entrada_simulada') and privado.pode_conferir(m.entidade_id)
  limit 1
$$;

-- Iniciar processo a partir do ofício: o número do processo no ente vem da mensagem. Se já existe
-- processo com esse número, recusa e a tela oferece a juntada.
create or replace function public.autuar_mensagem(
  p_perfil uuid, p_mensagem uuid, p_unidade uuid, p_orgao uuid, p_tipo text, p_assunto text, p_objeto text,
  p_numero_documento text, p_prazo_tipo public.prazo_tipo, p_prazo_dias integer, p_prazo_data date, p_areas uuid[], p_risco text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil := privado.perfil_atuante(p_perfil);
  m public.mensagem_entrada;
  v_id uuid;
begin
  m := privado.travar_mensagem(v_perfil, p_mensagem);
  if m.numero_processo_ente is not null and exists (
    select 1 from public.processo p where p.entidade_id = m.entidade_id and p.numero_ente = btrim(m.numero_processo_ente)) then
    raise exception 'Já existe um processo com este número do ente' using errcode = 'check_violation', hint = 'processo_ente_existe';
  end if;
  v_id := public.autuar(p_perfil, p_unidade, coalesce(p_orgao, m.orgao_id), p_tipo, p_assunto, p_objeto,
                        coalesce(nullif(btrim(p_numero_documento), ''), m.numero_documento),
                        m.texto, (m.recebida_em at time zone 'America/Sao_Paulo')::date,
                        p_prazo_tipo, p_prazo_dias, p_prazo_data, p_areas, p_risco);
  if m.numero_processo_ente is not null then
    update public.processo set numero_ente = btrim(m.numero_processo_ente) where id = v_id;
  end if;
  update public.mensagem_entrada
  set situacao = 'iniciada', processo_id = v_id, tratada_por = v_perfil.user_id, tratada_em = now()
  where id = p_mensagem;
  return v_id;
end $$;

-- I7 do PR #35 · Em que processo quem trata a Entrada pode juntar (ou achar pelo número): nos que
-- já vê (administração; diretor da Unidade; área que participa) e nos da Unidade de destino do ofício
-- (o Protocolo da Unidade trata os processos dela). REGRA APROVADA pelo Rafael na reauditoria (B2):
-- o ofício que cita o número de um processo que já existe na Unidade entra nesses autos, mesmo que o
-- Protocolo nunca tenha trabalhado nele; sem processo, vira processo novo. Saber o número de um processo de outra Unidade
-- não dá acesso a ele. Sem mensagem (busca pelo número), a Unidade é a da área de quem busca.
create function privado.pode_juntar_em(v_perfil public.perfil, p_proc public.processo, p_unidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_proc.entidade_id = v_perfil.entidade_id
     and (privado.perfil_ve_processo(v_perfil.id, p_proc.entidade_id, p_proc.unidade_id, p_proc.id)
          or p_proc.unidade_id is not distinct from p_unidade)
$$;
revoke all on function privado.pode_juntar_em(public.perfil, public.processo, uuid) from public;

-- Juntada: o ofício entra no processo que já existe, como documento recebido; o processo abre (ou
-- reabre) na caixa do protocolo que tratou, mesmo se estiver aberto em outras áreas ou concluído.
-- Quem já teve acesso aos autos vê o documento novo (a leitura segue a participação no processo).
create function public.juntar_mensagem(p_perfil uuid, p_mensagem uuid, p_processo uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil := privado.perfil_atuante(p_perfil);
  m public.mensagem_entrada;
  v_proc public.processo;
  v_orgao public.orgao_externo;
  v_doc uuid;
begin
  m := privado.travar_mensagem(v_perfil, p_mensagem);
  if v_perfil.area_id is null then
    raise exception 'Escolha a área em que está' using errcode = 'insufficient_privilege', hint = 'sem_area';
  end if;
  select * into v_proc from public.processo p where p.id = p_processo and p.entidade_id = v_perfil.entidade_id for update;
  if not found or not privado.pode_juntar_em(v_perfil, v_proc, m.para_unidade_id) then
    raise exception 'Processo não encontrado' using errcode = 'check_violation', hint = 'processo_invalido';
  end if;
  select * into v_orgao from public.orgao_externo o where o.id = m.orgao_id;
  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_orgao_id, autor_caminho, texto, criado_por)
  values (v_proc.entidade_id, v_proc.id, 'oficio_recebido', coalesce(m.numero_documento, 'Documento recebido'),
          v_orgao.id, v_orgao.sigla, m.texto, v_perfil.user_id)
  returning id into v_doc;
  if v_proc.concluido_em is not null then
    update public.processo set concluido_em = null where id = v_proc.id;
  end if;
  perform privado.abrir_na_area(v_proc, v_perfil.area_id, 'providencias');
  perform privado.receber_e_atribuir(v_perfil, v_proc.id);
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'oficio_juntado', jsonb_build_object(
    'documento', coalesce(m.numero_documento, 'Documento recebido'), 'orgao', v_orgao.sigla));
  if m.numero_processo_ente is not null and v_proc.numero_ente is null then
    perform privado.gravar_numero_ente(v_perfil, v_proc, m.numero_processo_ente);
  end if;
  update public.mensagem_entrada
  set situacao = 'iniciada', processo_id = v_proc.id, juntada = true, tratada_por = v_perfil.user_id, tratada_em = now()
  where id = p_mensagem;
  return v_proc.id;
end $$;
revoke all on function public.juntar_mensagem(uuid, uuid, uuid) from public, anon;
grant execute on function public.juntar_mensagem(uuid, uuid, uuid) to authenticated;

-- Processos a que o ofício provavelmente pertence, sem IA: mesmo número do processo no ente; número
-- LIA ou número do ente citado no texto (Caso II: a resposta cita o nosso ofício e o nosso processo,
-- que vão no rodapé dos documentos enviados).
create function public.processos_para_juntar(p_perfil uuid, p_mensagem uuid) returns table (
  id uuid, nup text, numero_ente text, assunto text, motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil := privado.perfil_atuante(p_perfil);
  m public.mensagem_entrada;
begin
  select * into m from public.mensagem_entrada x where x.id = p_mensagem and x.entidade_id = v_perfil.entidade_id;
  if not found or privado.trata_mensagem(v_perfil, m.para_unidade_id) is not true then
    raise exception 'Mensagem não encontrada' using errcode = 'check_violation', hint = 'mensagem_invalida';
  end if;
  return query
    select p.id, p.nup, p.numero_ente, p.assunto,
           case when m.numero_processo_ente is not null and p.numero_ente = btrim(m.numero_processo_ente) then 'numero_ente'
                when p.numero_ente is not null and position(p.numero_ente in m.texto) > 0 then 'numero_ente_no_texto'
                else 'nup_no_texto' end
    from public.processo p
    where p.entidade_id = m.entidade_id
      and privado.pode_juntar_em(v_perfil, p, m.para_unidade_id)
      and ((m.numero_processo_ente is not null and p.numero_ente = btrim(m.numero_processo_ente))
           or (p.numero_ente is not null and position(p.numero_ente in m.texto) > 0)
           or p.nup in (select (regexp_matches(m.texto, 'LIA-[0-9]{4}\.[0-9]{6}', 'g'))[1]))
    order by 5, p.criado_em desc
    limit 10;
end $$;
revoke all on function public.processos_para_juntar(uuid, uuid) from public, anon;
grant execute on function public.processos_para_juntar(uuid, uuid) to authenticated;

-- Busca exata pelo número (do ente ou LIA), para o protocolo juntar o ofício a um processo que a
-- sugestão não achou. Só quem trata a Entrada; nunca lista por assunto.
create function public.buscar_processo_por_numero(p_perfil uuid, p_numero text) returns table (
  id uuid, nup text, numero_ente text, assunto text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil := privado.perfil_atuante(p_perfil);
  v_numero text := upper(btrim(coalesce(p_numero, '')));
begin
  if privado.pode_conferir_perfil(v_perfil) is not true then
    raise exception 'Só o protocolo e a administração juntam ofícios' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return query
    select p.id, p.nup, p.numero_ente, p.assunto from public.processo p
    where p.entidade_id = v_perfil.entidade_id and char_length(v_numero) >= 3
      and (upper(p.numero_ente) = v_numero or p.nup = v_numero)
      and privado.pode_juntar_em(v_perfil, p, (select a.unidade_id from public.area a where a.id = v_perfil.area_id))
    limit 5;
end $$;
revoke all on function public.buscar_processo_por_numero(uuid, text) from public, anon;
grant execute on function public.buscar_processo_por_numero(uuid, text) to authenticated;
