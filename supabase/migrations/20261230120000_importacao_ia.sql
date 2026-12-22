-- Fase 2.5i · Importação do organograma e dos cargos com IA (PR A).
-- Plano: docs/PLANO-importacao.md (v3; ajustes da reauditoria e da auditoria do PR #13).
--
-- Fluxo: criar_importacao → adicionar_arquivo (o banco define o caminho) → upload ao Storage
-- privado → confirmar_envio → a Edge Function ler-importacao chama iniciar_leitura com o token de
-- quem pediu e grava com registrar_resultado_leitura (só service_role) → conferência humana
-- (salvar_conferencia) → aplicar_importacao (transação única, revalida tudo) ou descartar.
-- A IA nunca grava na estrutura: só propõe. Migração aditiva; nada das anteriores é editado.

-- ================================================================ 1. configuração

alter table public.plataforma_config
  add column ia_modelo text not null default 'claude-opus-5-6'
    check (ia_modelo in ('claude-opus-5-6', 'claude-sonnet-5-6')),
  add column ia_leituras_dia integer not null default 20 check (ia_leituras_dia between 0 and 1000),
  add column ia_teto_mensal_usd numeric(10, 2) not null default 20 check (ia_teto_mensal_usd >= 0);
comment on column public.plataforma_config.ia_modelo is
  'Modelo da leitura de documentos (D14: Opus 5.6 na homologação; comparar com Sonnet 5.6 antes de fixar).';
comment on column public.plataforma_config.ia_leituras_dia is 'Cota operacional: leituras por entidade por dia (D19).';
comment on column public.plataforma_config.ia_teto_mensal_usd is 'Orçamento: teto mensal global em US$ (D19). Reservado antes de cada leitura.';
alter table public.plataforma_config
  add column ia_dados_reais boolean not null default false;
comment on column public.plataforma_config.ia_dados_reais is
  'D20: em produção, a leitura com IA só roda depois de base legal, cláusula contratual, acordo com a Anthropic e retenção conferidos (o Rafael liga por SQL). Em homologação vale o uso só com documentos fictícios ou públicos.';

alter table public.entidade add column portal_transparencia text
  check (portal_transparencia is null or (portal_transparencia ~ '^https://[^[:space:]]+$' and char_length(portal_transparencia) <= 300));
comment on column public.entidade.portal_transparencia is 'Link do portal da transparência (só referência; o Liame não busca nada nele).';

-- O registro administrativo passa a ter autoria "Liame (IA)" (leituras de documentos).
alter table public.registro_administrativo drop constraint registro_administrativo_autor_tipo_check;
alter table public.registro_administrativo add constraint registro_administrativo_autor_tipo_check
  check (autor_tipo in ('equipe', 'administracao', 'sistema', 'ia'));

-- ================================================================ 2. versão da estrutura (I1 da reauditoria)
-- area e cargo não têm atualizado_em: um contador por entidade sobe a cada mudança na estrutura.
-- Só serve para a tela avisar "a estrutura mudou desde a leitura"; a aplicação revalida tudo.

create table privado.estrutura_versao (
  entidade_id uuid primary key references public.entidade (id),
  versao      bigint not null default 0
);

create function privado.estrutura_mudou() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_entidade uuid := case when tg_op = 'DELETE' then old.entidade_id else new.entidade_id end;
begin
  insert into privado.estrutura_versao as v (entidade_id, versao) values (v_entidade, 1)
  on conflict (entidade_id) do update set versao = v.versao + 1;
  return null;
end $$;
revoke all on function privado.estrutura_mudou() from public;
create trigger area_estrutura_mudou after insert or update or delete on public.area
  for each row execute function privado.estrutura_mudou();
create trigger unidade_estrutura_mudou after insert or update or delete on public.unidade
  for each row execute function privado.estrutura_mudou();
create trigger cargo_estrutura_mudou after insert or update or delete on public.cargo
  for each row execute function privado.estrutura_mudou();

create function privado.versao_da_estrutura(p_entidade uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select v.versao from privado.estrutura_versao v where v.entidade_id = p_entidade), 0)
$$;
revoke all on function privado.versao_da_estrutura(uuid) from public;

create function public.versao_da_estrutura(p_entidade uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when privado.pode_configurar(p_entidade) then privado.versao_da_estrutura(p_entidade) end
$$;
revoke all on function public.versao_da_estrutura(uuid) from public, anon;
grant execute on function public.versao_da_estrutura(uuid) to authenticated;

-- ================================================================ 3. tabelas

create table public.importacao (
  id               uuid primary key default gen_random_uuid(),
  entidade_id      uuid not null references public.entidade (id),
  unidade_id       uuid,                          -- nula = Corporativo (ou unidade a criar)
  criar_unidade    boolean not null default false,
  situacao         text not null default 'enviando'
                   check (situacao in ('enviando', 'enviado', 'lendo', 'proposta', 'aplicada', 'descartada', 'erro')),
  tentativa_atual  uuid,
  proposta         jsonb check (proposta is null or jsonb_typeof(proposta) = 'object'),
  conferencia      jsonb check (conferencia is null or (jsonb_typeof(conferencia) = 'object' and pg_column_size(conferencia) <= 524288)),
  estrutura_versao bigint,
  conjunto_sha256  text check (conjunto_sha256 is null or conjunto_sha256 ~ '^[0-9a-f]{64}$'),
  reaproveitada_de uuid references public.importacao (id),
  criado_por       uuid not null,
  criado_em        timestamptz not null default now(),
  enviado_em       timestamptz,
  aplicado_por     uuid,
  aplicado_em      timestamptz,
  descartado_em    timestamptz,
  dados_limpos_em  timestamptz,
  arquivos_expiram_em timestamptz,                -- fim do contrato (D18): originais aplicados saem na limpeza
  foreign key (unidade_id, entidade_id) references public.unidade (id, entidade_id),
  unique (id, entidade_id)
);
comment on table public.importacao is
  'Importação de organograma/plano de cargos lida por IA (2.5i). A proposta só vira estrutura com aplicar_importacao.';
create index importacao_entidade on public.importacao (entidade_id, criado_em desc);
create index importacao_conjunto on public.importacao (entidade_id, conjunto_sha256) where conjunto_sha256 is not null;

create table public.importacao_arquivo (
  id            uuid primary key default gen_random_uuid(),
  importacao_id uuid not null,
  entidade_id   uuid not null,
  papel         text not null check (papel in ('organograma', 'cargos')),
  nome          text check (nome is null or char_length(nome) between 1 and 120),
  tipo          text not null check (tipo in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')),
  bytes         integer not null check (bytes between 1 and 20971520),
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  caminho       text not null unique,
  criado_em     timestamptz not null default now(),
  enviado_em    timestamptz,
  removido_em   timestamptz,
  -- Verificação feita no servidor do Liame (B2 da auditoria do PR #13), antes de qualquer envio à IA:
  -- bytes baixados do armazenamento, SHA-256 e tipo recalculados, páginas e sinais de dados pessoais.
  verificado_em     timestamptz,
  sha256_verificado text check (sha256_verificado is null or sha256_verificado ~ '^[0-9a-f]{64}$'),
  paginas           integer check (paginas is null or paginas between 1 and 1000),
  sem_texto         boolean,
  sinal             text check (sinal is null or sinal in ('CPF', 'e-mails', 'telefones', 'matrículas', 'remuneração individual')),
  foreign key (importacao_id, entidade_id) references public.importacao (id, entidade_id)
);
create index importacao_arquivo_importacao on public.importacao_arquivo (importacao_id);

create table public.importacao_tentativa (
  id             uuid primary key default gen_random_uuid(),
  importacao_id  uuid not null,
  entidade_id    uuid not null,
  origem         text not null check (origem in ('primeira', 'nova_leitura')),
  iniciada_por   uuid not null,
  iniciada_em    timestamptz not null default now(),
  prazo          timestamptz not null,
  situacao       text not null default 'lendo' check (situacao in ('lendo', 'concluida', 'falhou', 'expirada', 'descartada')),
  falha_tipo     text check (falha_tipo is null or falha_tipo in ('tecnica', 'arquivo_alterado', 'recusa', 'esquema', 'limite')),
  modelo         text not null,
  reserva_usd    numeric(10, 4) not null check (reserva_usd >= 0),
  custo_usd      numeric(10, 4) check (custo_usd is null or custo_usd >= 0),
  custo_incerto  boolean not null default false,
  cota_devolvida boolean not null default false,
  tokens_entrada integer check (tokens_entrada is null or tokens_entrada >= 0),
  tokens_saida   integer check (tokens_saida is null or tokens_saida >= 0),
  terminada_em   timestamptz,
  foreign key (importacao_id, entidade_id) references public.importacao (id, entidade_id)
);
comment on column public.importacao_tentativa.cota_devolvida is
  'Falha técnica ou leitura interrompida: a leitura não conta na cota diária (o orçamento continua reservado: I2).';
comment on column public.importacao_tentativa.custo_incerto is
  'Sem resposta da API não dá para saber se houve cobrança: o orçamento mantém a reserva até a conciliação (I2).';
create index importacao_tentativa_importacao on public.importacao_tentativa (importacao_id, iniciada_em desc);
create index importacao_tentativa_dia on public.importacao_tentativa (entidade_id, iniciada_em);
create index importacao_tentativa_mes on public.importacao_tentativa (iniciada_em);
alter table public.importacao add constraint importacao_tentativa_atual
  foreign key (tentativa_atual) references public.importacao_tentativa (id);

alter table public.importacao enable row level security;
alter table public.importacao_arquivo enable row level security;
alter table public.importacao_tentativa enable row level security;
create policy importacao_ler on public.importacao for select to authenticated using (privado.pode_configurar(entidade_id));
create policy importacao_arquivo_ler on public.importacao_arquivo for select to authenticated using (privado.pode_configurar(entidade_id));
create policy importacao_tentativa_ler on public.importacao_tentativa for select to authenticated using (privado.pode_configurar(entidade_id));
-- Escrita só pelas funções abaixo.
revoke all on public.importacao, public.importacao_arquivo, public.importacao_tentativa from anon, authenticated;
grant select on public.importacao, public.importacao_arquivo, public.importacao_tentativa to authenticated;

-- ================================================================ 4. Storage (bucket privado)

create function privado.pode_enviar_arquivo(p_caminho text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.importacao_arquivo f
    join public.importacao i on i.id = f.importacao_id
    join public.entidade e on e.id = i.entidade_id
    where f.caminho = p_caminho and f.enviado_em is null and f.removido_em is null
      and i.situacao = 'enviando' and e.situacao <> 'suspensa' and i.criado_por = (select auth.uid())
      and privado.pode_configurar(i.entidade_id)
  )
$$;
revoke all on function privado.pode_enviar_arquivo(text) from public;
grant execute on function privado.pode_enviar_arquivo(text) to authenticated;

-- O Postgres puro dos testes locais não tem o schema storage (o Supabase tem).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('importacao', 'importacao', false, 20971520, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do nothing;
    -- Envio: só no caminho registrado pelo banco, uma vez (sem update nem upsert), por quem criou.
    create policy importacao_enviar on storage.objects for insert to authenticated
      with check (bucket_id = 'importacao' and privado.pode_enviar_arquivo(name));
    -- Leitura: NENHUMA política para authenticated (B1 da auditoria do PR #13). O original só é
    -- aberto pelo servidor do Liame, com a chave de serviço, depois de registrar_acesso_arquivo
    -- autorizar e gravar o acesso; sem registro, sem URL.
  end if;
end $$;

-- ================================================================ 5. funções de apoio

-- Reserva por leitura (I3 da auditoria do PR #13), calculada pelo conjunto enviado: 10 mil tokens
-- fixos (instruções e esquema) + 4 mil por página de PDF + 6 mil por imagem, e os 32 mil de saída,
-- ao maior preço por token que a leitura pode usar (inclui o modelo reserva da recusa): US$ 5 / 25
-- por milhão. Só PDFs (até 60 páginas): no máximo 250 mil tokens, US$ 2,05. Com 60 páginas de PDF
-- e 4 imagens (5 arquivos): 274 mil tokens, US$ 2,17, o maior valor possível (S2 da reauditoria).
-- A Edge Function conta os tokens exatos antes de enviar e não envia se passar da reserva; a
-- contagem não é cobrada, mas também transmite o documento à Anthropic, por isso vem DEPOIS da
-- verificação de dados pessoais e da D20.
create function privado.ia_tokens_entrada(p_importacao uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select 10000 + coalesce(sum(case when f.tipo = 'application/pdf' then 4000 * coalesce(f.paginas, 60) else 6000 end), 0)::integer
    from public.importacao_arquivo f where f.importacao_id = p_importacao and f.removido_em is null
$$;
create function privado.ia_reserva(p_importacao uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select round((privado.ia_tokens_entrada(p_importacao) * 5 + 32000 * 25) / 1000000.0, 4)
$$;
revoke all on function privado.ia_tokens_entrada(uuid), privado.ia_reserva(uuid) from public;

create function privado.importacao_pode(p_importacao uuid) returns public.importacao
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.importacao%rowtype;
begin
  select * into v from public.importacao where id = p_importacao;
  if not found or not privado.pode_configurar(v.entidade_id) then
    return null;
  end if;
  return v;
end $$;
revoke all on function privado.importacao_pode(uuid) from public;

create function privado.entidade_suspensa(p_entidade uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select e.situacao = 'suspensa' from public.entidade e where e.id = p_entidade), true)
$$;
revoke all on function privado.entidade_suspensa(uuid) from public;

-- Registro da leitura como "Liame (IA)": só metadados (modelo, hashes, contagens, custo).
create function privado.registrar_ia(p_entidade uuid, p_operacao text, p_alvo uuid, p_depois jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.registro_administrativo (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, depois)
  values (null, 'ia', p_entidade, p_operacao, 'importacao', p_alvo, p_depois)
$$;
revoke all on function privado.registrar_ia(uuid, text, uuid, jsonb) from public;

-- Tentativa em andamento com prazo vencido: encerra como expirada e devolve a cota (I4).
create function privado.expirar_tentativa(p_importacao uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype;
begin
  select * into v from public.importacao where id = p_importacao;
  if v.situacao = 'lendo' and exists (
       select 1 from public.importacao_tentativa t where t.id = v.tentativa_atual and t.situacao = 'lendo' and t.prazo < now()) then
    update public.importacao_tentativa
       set situacao = 'expirada', cota_devolvida = true, custo_incerto = true, terminada_em = now()
     where id = v.tentativa_atual;
    update public.importacao set situacao = case when proposta is null then 'erro' else 'proposta' end where id = v.id;
  end if;
end $$;
revoke all on function privado.expirar_tentativa(uuid) from public;

-- ================================================================ 6. envio

create function public.criar_importacao(p_entidade uuid, p_unidade uuid, p_criar_unidade boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'importacao.criar', 'sem_permissao');
  end if;
  if privado.entidade_suspensa(p_entidade) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_entidade_suspensa');
  end if;
  if p_unidade is not null and (coalesce(p_criar_unidade, false)
     or not exists (select 1 from public.unidade u where u.id = p_unidade and u.entidade_id = p_entidade and u.ativa)) then
    raise exception 'Unidade inválida' using errcode = 'check_violation', hint = 'unidade_invalida';
  end if;
  insert into public.importacao (entidade_id, unidade_id, criar_unidade, criado_por)
  values (p_entidade, p_unidade, coalesce(p_criar_unidade, false), (select auth.uid()))
  returning id into v_id;
  perform privado.registrar_admin(p_entidade, 'importacao.criar', 'importacao', v_id, null,
    jsonb_build_object('unidade_id', p_unidade, 'criar_unidade', coalesce(p_criar_unidade, false)));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function public.adicionar_arquivo(
  p_importacao uuid, p_papel text, p_nome text, p_tipo text, p_bytes integer, p_sha256 text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
  v_id uuid := gen_random_uuid();
  v_caminho text;
  v_nome text := left(btrim(regexp_replace(coalesce(p_nome, ''), '[^[:alnum:] ._()-]+', '_', 'g')), 120);
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.arquivo', 'sem_permissao');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  select * into v from public.importacao where id = v.id;
  if v.situacao <> 'enviando' or v.criado_por <> (select auth.uid()) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  if p_papel not in ('organograma', 'cargos') or p_tipo not in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
     or coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Arquivo inválido' using errcode = 'check_violation', hint = 'importacao_arquivo_invalido';
  end if;
  if coalesce(p_bytes, 0) not between 1 and 20971520 then
    raise exception 'Arquivo acima de 20 MB' using errcode = 'check_violation', hint = 'importacao_arquivo_grande';
  end if;
  if (select count(*) from public.importacao_arquivo f where f.importacao_id = v.id) >= 5 then
    raise exception 'Até 5 arquivos' using errcode = 'check_violation', hint = 'importacao_muitos_arquivos';
  end if;
  if (select coalesce(sum(f.bytes), 0) from public.importacao_arquivo f where f.importacao_id = v.id) + p_bytes > 33554432 then
    raise exception 'Até 32 MB por importação' using errcode = 'check_violation', hint = 'importacao_total_grande';
  end if;
  v_caminho := v.entidade_id::text || '/' || v.id::text || '/' || v_id::text;
  insert into public.importacao_arquivo (id, importacao_id, entidade_id, papel, nome, tipo, bytes, sha256, caminho)
  values (v_id, v.id, v.entidade_id, p_papel, nullif(v_nome, ''), p_tipo, p_bytes, p_sha256, v_caminho);
  return jsonb_build_object('ok', true, 'id', v_id, 'caminho', v_caminho);
end $$;

-- Só a chave de serviço (servidor do Liame, B2 da auditoria do PR #13): grava o resultado da
-- verificação feita sobre os bytes do armazenamento. Com sinal de dados pessoais, a importação é
-- descartada na hora e o servidor apaga o arquivo; o registro guarda só o tipo do sinal.
create function public.registrar_verificacao(
  p_arquivo uuid, p_sha256 text, p_paginas integer, p_sem_texto boolean, p_sinal text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.importacao_arquivo%rowtype;
begin
  select * into f from public.importacao_arquivo where id = p_arquivo for update;
  if not found or f.removido_em is not null then
    return jsonb_build_object('ok', false, 'erro', 'arquivo_inexistente');
  end if;
  if coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$' or coalesce(p_paginas, 0) not between 1 and 1000 then
    raise exception 'Verificação inválida' using errcode = 'check_violation', hint = 'importacao_arquivo_invalido';
  end if;
  update public.importacao_arquivo
     set verificado_em = now(), sha256_verificado = p_sha256, paginas = p_paginas,
         sem_texto = coalesce(p_sem_texto, true), sinal = p_sinal
   where id = f.id;
  if p_sinal is not null then
    update public.importacao set situacao = 'descartada', descartado_em = now()
     where id = f.importacao_id and situacao in ('enviando', 'enviado');
    insert into public.registro_administrativo (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, depois, resultado)
    values (null, 'sistema', f.entidade_id, 'importacao.dados_pessoais', 'importacao', f.importacao_id,
            jsonb_build_object('arquivo', f.id, 'sinal', p_sinal), 'recusa');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Confere que cada arquivo registrado está no Storage com o tamanho declarado e fecha o envio.
-- Devolve uma leitura anterior do mesmo conjunto de arquivos, se houver (S2; S1 da reauditoria).
create function public.confirmar_envio(p_importacao uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
  v_conjunto text;
  v_anterior uuid;
  v_faltando integer;
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.enviar', 'sem_permissao');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  select * into v from public.importacao where id = v.id;
  if v.situacao <> 'enviando' or v.criado_por <> (select auth.uid()) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  if not exists (select 1 from public.importacao_arquivo f where f.importacao_id = v.id) then
    raise exception 'Envie pelo menos um arquivo' using errcode = 'check_violation', hint = 'importacao_sem_arquivo';
  end if;
  if to_regclass('storage.objects') is not null then
    execute $q$
      select count(*) from public.importacao_arquivo f
      where f.importacao_id = $1 and not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'importacao' and o.name = f.caminho
          and coalesce((o.metadata ->> 'size')::bigint, -1) = f.bytes)
    $q$ into v_faltando using v.id;
    if v_faltando > 0 then
      raise exception 'Arquivo não chegou ao armazenamento' using errcode = 'check_violation', hint = 'importacao_arquivo_faltando';
    end if;
  end if;
  -- B2 da auditoria do PR #13: todos verificados no servidor, sem sinal, com o mesmo SHA-256 que o
  -- navegador declarou (o reaproveitamento usa só hashes conferidos no servidor: S1) e até 60
  -- páginas de PDF por importação (I3).
  if exists (select 1 from public.importacao_arquivo f where f.importacao_id = v.id and f.verificado_em is null) then
    raise exception 'Arquivo ainda não verificado' using errcode = 'check_violation', hint = 'importacao_nao_verificado';
  end if;
  if exists (select 1 from public.importacao_arquivo f where f.importacao_id = v.id
              and (f.sinal is not null or f.sha256_verificado is distinct from f.sha256)) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_arquivo_alterado');
  end if;
  if (select coalesce(sum(f.paginas), 0) from public.importacao_arquivo f
       where f.importacao_id = v.id and f.tipo = 'application/pdf') > 60 then
    raise exception 'Até 60 páginas por importação' using errcode = 'check_violation', hint = 'importacao_paginas';
  end if;
  update public.importacao_arquivo set enviado_em = now() where importacao_id = v.id;
  -- Conjunto: papéis e hashes de todos os arquivos + o destino (S1 da reauditoria).
  select encode(extensions.digest(
           string_agg(f.papel || ':' || f.sha256, ',' order by f.papel, f.sha256) || '|' ||
           case when v.criar_unidade then 'nova' else coalesce(v.unidade_id::text, 'corporativo') end, 'sha256'), 'hex')
    into v_conjunto
    from public.importacao_arquivo f where f.importacao_id = v.id;
  update public.importacao set situacao = 'enviado', enviado_em = now(), conjunto_sha256 = v_conjunto where id = v.id;
  select i.id into v_anterior from public.importacao i
   where i.entidade_id = v.entidade_id and i.conjunto_sha256 = v_conjunto and i.id <> v.id
     and i.proposta is not null and i.situacao in ('proposta', 'aplicada', 'descartada')
   order by i.criado_em desc limit 1;
  return jsonb_build_object('ok', true, 'anterior', v_anterior);
end $$;

-- Usa a proposta de uma leitura anterior do mesmo conjunto (sem pagar de novo).
create function public.reaproveitar_leitura(p_importacao uuid, p_anterior uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
  a public.importacao%rowtype;
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.reaproveitar', 'sem_permissao');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  select * into v from public.importacao where id = v.id;
  select * into a from public.importacao where id = p_anterior;
  if v.situacao <> 'enviado' or a.id is null or a.entidade_id <> v.entidade_id
     or a.conjunto_sha256 is distinct from v.conjunto_sha256 or a.proposta is null then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  update public.importacao
     set proposta = a.proposta, situacao = 'proposta', reaproveitada_de = a.id,
         estrutura_versao = privado.versao_da_estrutura(v.entidade_id)
   where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'importacao.reaproveitar', 'importacao', v.id, null,
    jsonb_build_object('de', a.id));
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ 7. leitura

-- Chamada pela Edge Function COM O TOKEN de quem pediu. Ordem explícita (I4 da reauditoria):
-- autorização → trava da importação → encerra tentativa vencida → valida a situação → reserva a
-- cota e o orçamento (atômico) → cria a tentativa. Recusas devolvem {ok:false} sem exceção, para
-- que o encerramento da tentativa vencida fique gravado.
create function public.iniciar_leitura(p_importacao uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
  c public.plataforma_config%rowtype;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_inicio_mes timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_leituras integer;
  v_gasto numeric;
  v_tentativa uuid;
  v_origem text;
  v_prazo timestamptz := now() + interval '7 minutes';
  v_reserva numeric;
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.ler', 'sem_permissao');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  perform privado.expirar_tentativa(v.id);
  select * into v from public.importacao where id = v.id;
  if privado.entidade_suspensa(v.entidade_id) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_entidade_suspensa');
  end if;
  if v.situacao = 'lendo' then
    return jsonb_build_object('ok', false, 'erro', 'importacao_lendo');
  end if;
  if v.situacao not in ('enviado', 'erro', 'proposta') then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  v_origem := case when exists (select 1 from public.importacao_tentativa t where t.importacao_id = v.id) then 'nova_leitura' else 'primeira' end;
  select * into c from public.plataforma_config;
  -- D20 e política de documentos sem texto verificável (B2 da auditoria do PR #13). Em produção,
  -- nada vai para a IA antes da D20; e imagem ou PDF digitalizado (sem texto para a barreira
  -- conferir) só em homologação, até existir verificação por OCR.
  if c.ambiente = 'producao' and not c.ia_dados_reais then
    return jsonb_build_object('ok', false, 'erro', 'importacao_d20');
  end if;
  -- I3 da reauditoria do PR #13: o conjunto precisa estar completo no armazenamento. Original já
  -- apagado pela retenção = documento expirado (envie de novo), antes de reservar cota e orçamento.
  if not exists (select 1 from public.importacao_arquivo f where f.importacao_id = v.id)
     or exists (select 1 from public.importacao_arquivo f where f.importacao_id = v.id and f.removido_em is not null) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_expirada');
  end if;
  if exists (select 1 from public.importacao_arquivo f where f.importacao_id = v.id
              and (f.verificado_em is null or f.sinal is not null or f.sha256_verificado is distinct from f.sha256)) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_arquivo_alterado');
  end if;
  if c.ambiente = 'producao' and exists (select 1 from public.importacao_arquivo f
       where f.importacao_id = v.id and f.sem_texto) then
    return jsonb_build_object('ok', false, 'erro', 'importacao_sem_texto');
  end if;
  v_reserva := privado.ia_reserva(v.id);

  -- Cota e orçamento disputados por várias importações: uma de cada vez.
  perform pg_advisory_xact_lock(hashtextextended('liame:ia:orcamento', 0));
  select count(*) into v_leituras from public.importacao_tentativa t
   where t.entidade_id = v.entidade_id and not t.cota_devolvida
     and (t.iniciada_em at time zone 'America/Sao_Paulo')::date = v_hoje;
  if v_leituras >= c.ia_leituras_dia then
    return jsonb_build_object('ok', false, 'erro', 'importacao_cota_diaria');
  end if;
  select coalesce(sum(coalesce(t.custo_usd, t.reserva_usd)), 0) into v_gasto from public.importacao_tentativa t
   where t.iniciada_em >= v_inicio_mes and (t.custo_usd is not null or t.situacao = 'lendo' or t.custo_incerto);
  if v_gasto + v_reserva > c.ia_teto_mensal_usd then
    return jsonb_build_object('ok', false, 'erro', 'importacao_teto_mensal');
  end if;

  insert into public.importacao_tentativa (importacao_id, entidade_id, origem, iniciada_por, prazo, modelo, reserva_usd)
  values (v.id, v.entidade_id, v_origem, (select auth.uid()), v_prazo, c.ia_modelo, v_reserva)
  returning id into v_tentativa;
  update public.importacao set situacao = 'lendo', tentativa_atual = v_tentativa where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'importacao.ler', 'importacao', v.id, null,
    jsonb_build_object('tentativa', v_tentativa, 'origem', v_origem, 'modelo', c.ia_modelo));

  return jsonb_build_object(
    'ok', true,
    'tentativa', v_tentativa,
    'prazo', v_prazo,
    'modelo', c.ia_modelo,
    'max_tokens', 32000,
    'reserva_usd', v_reserva,
    'ambiente', c.ambiente,
    'destino', case when v.criar_unidade then 'nova_unidade' when v.unidade_id is null then 'corporativo' else 'unidade' end,
    'arquivos', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'papel', f.papel, 'caminho', f.caminho,
                   'tipo', f.tipo, 'bytes', f.bytes, 'sha256', f.sha256) order by f.papel, f.criado_em), '[]')
                 from public.importacao_arquivo f where f.importacao_id = v.id and f.removido_em is null),
    'siglas', (select coalesce(jsonb_agg(a.sigla order by a.sigla), '[]') from public.area a
               where a.entidade_id = v.entidade_id and a.unidade_id is not distinct from v.unidade_id and not v.criar_unidade)
  );
end $$;

-- Só a Edge Function (chave de serviço) grava o resultado. Ignora resposta de tentativa que não é
-- mais a atual ou que venceu (B3). Sem texto livre: só o tipo da falha (I3 da reauditoria).
create function public.registrar_resultado_leitura(
  p_tentativa uuid, p_proposta jsonb, p_falha text, p_modelo text,
  p_tokens_entrada integer, p_tokens_saida integer, p_custo_usd numeric, p_custo_incerto boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t public.importacao_tentativa%rowtype;
  v public.importacao%rowtype;
  v_ok boolean;
begin
  select * into t from public.importacao_tentativa where id = p_tentativa;
  if not found then
    return jsonb_build_object('ok', false, 'erro', 'tentativa_inexistente');
  end if;
  select * into v from public.importacao where id = t.importacao_id for update;
  select * into t from public.importacao_tentativa where id = p_tentativa for update;
  if p_falha is not null and p_falha not in ('tecnica', 'arquivo_alterado', 'recusa', 'esquema', 'limite') then
    raise exception 'Tipo de falha inválido' using errcode = 'check_violation';
  end if;

  -- Uso e custo sempre gravados (mesmo da resposta ignorada: a cobrança aconteceu).
  update public.importacao_tentativa set
    modelo = coalesce(nullif(left(p_modelo, 80), ''), modelo),
    tokens_entrada = p_tokens_entrada, tokens_saida = p_tokens_saida,
    custo_usd = case when coalesce(p_custo_incerto, false) then null else p_custo_usd end,
    custo_incerto = coalesce(p_custo_incerto, false)
  where id = t.id and t.situacao in ('lendo', 'expirada');

  if t.situacao <> 'lendo' or v.tentativa_atual is distinct from t.id or now() > t.prazo then
    if t.situacao = 'lendo' then
      update public.importacao_tentativa
         set situacao = case when now() > t.prazo then 'expirada' else 'descartada' end,
             cota_devolvida = true, terminada_em = now()
       where id = t.id;
      if v.tentativa_atual = t.id and v.situacao = 'lendo' then
        update public.importacao set situacao = case when proposta is null then 'erro' else 'proposta' end where id = v.id;
      end if;
    end if;
    return jsonb_build_object('ok', false, 'ignorada', true);
  end if;

  v_ok := p_falha is null and jsonb_typeof(p_proposta) = 'object' and jsonb_typeof(p_proposta -> 'caixas') = 'array'
          and jsonb_typeof(p_proposta -> 'cargos') = 'array';
  if v_ok then
    update public.importacao_tentativa set situacao = 'concluida', terminada_em = now() where id = t.id;
    update public.importacao
       set proposta = p_proposta, conferencia = null, situacao = 'proposta',
           estrutura_versao = privado.versao_da_estrutura(v.entidade_id)
     where id = v.id;
  else
    update public.importacao_tentativa
       set situacao = 'falhou', falha_tipo = coalesce(p_falha, 'esquema'), terminada_em = now(),
           cota_devolvida = (coalesce(p_falha, 'esquema') = 'tecnica')
     where id = t.id;
    update public.importacao set situacao = case when proposta is null then 'erro' else 'proposta' end where id = v.id;
  end if;
  perform privado.registrar_ia(v.entidade_id, 'importacao.leitura', v.id, jsonb_build_object(
    'tentativa', t.id, 'resultado', case when v_ok then 'proposta' else coalesce(p_falha, 'esquema') end,
    'modelo', coalesce(nullif(left(p_modelo, 80), ''), t.modelo),
    'arquivos', (select jsonb_agg(f.sha256 order by f.papel, f.sha256) from public.importacao_arquivo f where f.importacao_id = v.id),
    'caixas', case when v_ok then jsonb_array_length(p_proposta -> 'caixas') end,
    'cargos', case when v_ok then jsonb_array_length(p_proposta -> 'cargos') end,
    'tokens_entrada', p_tokens_entrada, 'tokens_saida', p_tokens_saida,
    'custo_usd', case when coalesce(p_custo_incerto, false) then null else p_custo_usd end));
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ 8. conferência e aplicação

create function public.salvar_conferencia(p_importacao uuid, p_conferencia jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.conferir', 'sem_permissao');
  end if;
  update public.importacao set conferencia = p_conferencia where id = v.id and situacao = 'proposta';
  if not found then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- LGPD (B1 da auditoria do PR #13): ÚNICO caminho para abrir o documento original. Confere
-- usuário, entidade e arquivo, grava o acesso e só então devolve o caminho para o servidor do Liame
-- emitir a URL temporária com a chave de serviço (o Storage não tem política de leitura para
-- usuários). Sem permissão: recusa registrada e nada devolvido.
create function public.registrar_acesso_arquivo(p_arquivo uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f public.importacao_arquivo%rowtype;
begin
  select * into f from public.importacao_arquivo where id = p_arquivo;
  if not found or not privado.pode_configurar(f.entidade_id) then
    return privado.recusar(f.entidade_id, 'importacao.ver_documento', 'sem_permissao');
  end if;
  if f.removido_em is not null or f.enviado_em is null then
    return jsonb_build_object('ok', false, 'erro', 'importacao_arquivo_removido');
  end if;
  -- I6: o navegador pode buscar o mesmo documento mais de uma vez na mesma visita (recarga do
  -- quadro, troca de tela). O registro vale por uma JANELA de acesso autorizado de 5 minutos por
  -- pessoa e arquivo: aberturas dentro da janela aparecem como um acesso só. A trava por pessoa e
  -- arquivo serializa pedidos simultâneos (S1 da reauditoria), para a conferência abaixo valer.
  perform pg_advisory_xact_lock(hashtextextended('liame:acesso:' || (select auth.uid())::text || ':' || f.id::text, 0));
  if not exists (select 1 from public.registro_administrativo r
                  where r.operacao = 'importacao.ver_documento' and r.alvo_id = f.id and r.resultado = 'sucesso'
                    and r.autor = (select auth.uid()) and r.em > now() - interval '5 minutes') then
    perform privado.registrar_admin(f.entidade_id, 'importacao.ver_documento', 'importacao_arquivo', f.id, null,
      jsonb_build_object('importacao', f.importacao_id, 'papel', f.papel));
  end if;
  return jsonb_build_object('ok', true, 'caminho', f.caminho, 'tipo', f.tipo);
end $$;

create function public.descartar_importacao(p_importacao uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.descartar', 'sem_permissao');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  perform privado.expirar_tentativa(v.id);
  update public.importacao set situacao = 'descartada', descartado_em = now()
   where id = v.id and situacao in ('enviando', 'enviado', 'proposta', 'erro');
  if not found then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  perform privado.registrar_admin(v.entidade_id, 'importacao.descartar', 'importacao', v.id, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- Aplica o que foi conferido. Itens (só os incluídos):
--   unidade: {sigla, nome}                       -- obrigatório quando a importação cria a unidade
--   caixas:  [{ref, nome, sigla, diretoria, usar_existente: uuid|null,
--              ligada_a_ref: text|null, ligada_a_id: uuid|null}]
--   cargos:  [{nome, todos, corporativo, unidades: [uuid], nova_unidade}]
-- Revalida tudo sob a trava da estrutura (I3; I1 da reauditoria). Conflito = nada gravado e a
-- lista das linhas que precisam de correção.
create function public.aplicar_importacao(p_importacao uuid, p_itens jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
  v_conflitos jsonb := '[]';
  v_unidade uuid;
  v_nova jsonb := p_itens -> 'unidade';
  v_caixas jsonb := coalesce(p_itens -> 'caixas', '[]');
  v_cargos jsonb := coalesce(p_itens -> 'cargos', '[]');
  v_dir uuid;
  c jsonb;
  g jsonb;
  v_ref text;
  v_mapa jsonb := '{}';            -- ref → id
  v_pendentes jsonb := '[]';       -- caixas novas ainda não inseridas
  v_rodada jsonb;
  v_sup uuid;
  v_id uuid;
  v_criadas integer := 0;
  v_reaproveitadas integer := 0;
  v_cargos_criados integer := 0;
  v_cargos_existentes integer := 0;
  v_r jsonb;
  v_unidades uuid[];
  v_progresso boolean;
begin
  if v.id is null then
    return privado.recusar(null, 'importacao.aplicar', 'sem_permissao');
  end if;
  if privado.entidade_suspensa(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'importacao.aplicar', 'importacao_entidade_suspensa');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  select * into v from public.importacao where id = v.id;
  if v.situacao <> 'proposta' then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  if jsonb_typeof(v_caixas) <> 'array' or jsonb_typeof(v_cargos) <> 'array'
     or jsonb_array_length(v_caixas) > 400 or jsonb_array_length(v_cargos) > 400 then
    raise exception 'Itens inválidos' using errcode = 'check_violation', hint = 'importacao_itens_invalidos';
  end if;
  perform privado.trava_estrutura(v.entidade_id);
  -- I4 da auditoria do PR #13: depois das travas (importação → estrutura → entidade), confere de
  -- novo a autorização e a situação. A suspensão grava na linha da entidade: o "for share" espera
  -- ela terminar, e a leitura seguinte já vê o que foi gravado.
  perform 1 from public.entidade e where e.id = v.entidade_id for share;
  if not privado.pode_configurar(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'importacao.aplicar', 'sem_permissao');
  end if;
  if privado.entidade_suspensa(v.entidade_id) then
    return privado.recusar(v.entidade_id, 'importacao.aplicar', 'importacao_entidade_suspensa');
  end if;

  -- Unidade de destino.
  if v.criar_unidade then
    if v_nova is null or coalesce(v_nova ->> 'sigla', '') !~ '^[A-Z0-9]{2,12}$'
       or char_length(btrim(coalesce(v_nova ->> 'nome', ''))) not between 2 and 200 then
      v_conflitos := v_conflitos || jsonb_build_object('ref', 'unidade', 'motivo', 'unidade_invalida');
    elsif exists (select 1 from public.unidade u where u.entidade_id = v.entidade_id and u.sigla = v_nova ->> 'sigla') then
      v_conflitos := v_conflitos || jsonb_build_object('ref', 'unidade', 'motivo', 'sigla_existe');
    end if;
  elsif v.unidade_id is not null then
    if not exists (select 1 from public.unidade u where u.id = v.unidade_id and u.ativa) then
      v_conflitos := v_conflitos || jsonb_build_object('ref', 'unidade', 'motivo', 'unidade_inativa');
    else
      select a.id into v_dir from public.area a where a.unidade_id = v.unidade_id and a.e_diretoria and a.ativa;
    end if;
  else
    select a.id into v_dir from public.area a where a.entidade_id = v.entidade_id and a.e_diretoria_executiva and a.ativa;
  end if;

  -- Caixas: uma diretoria no máximo; siglas válidas, livres e sem repetição; ligações conhecidas.
  if (select count(*) from jsonb_array_elements(v_caixas) x where (x ->> 'diretoria')::boolean) > 1 then
    v_conflitos := v_conflitos || jsonb_build_object('ref', 'diretoria', 'motivo', 'diretoria_repetida');
  end if;
  for c in select * from jsonb_array_elements(v_caixas) loop
    v_ref := c ->> 'ref';
    if coalesce(v_ref, '') = '' or v_mapa ? v_ref then
      v_conflitos := v_conflitos || jsonb_build_object('ref', coalesce(v_ref, ''), 'motivo', 'caixa_invalida');
      continue;
    end if;
    if coalesce((c ->> 'diretoria')::boolean, false) then
      if v_dir is null and not v.criar_unidade then
        v_conflitos := v_conflitos || jsonb_build_object('ref', v_ref, 'motivo', 'sem_diretoria');
      end if;
      v_mapa := v_mapa || jsonb_build_object(v_ref, coalesce(v_dir::text, 'nova_diretoria'));
    elsif c ->> 'usar_existente' is not null then
      if not exists (select 1 from public.area a
                     where a.id::text = c ->> 'usar_existente' and a.entidade_id = v.entidade_id and a.ativa
                       and a.unidade_id is not distinct from v.unidade_id and not v.criar_unidade) then
        v_conflitos := v_conflitos || jsonb_build_object('ref', v_ref, 'motivo', 'caixa_existente_invalida');
      end if;
      v_mapa := v_mapa || jsonb_build_object(v_ref, c ->> 'usar_existente');
    else
      if coalesce(c ->> 'sigla', '') !~ '^[A-Z0-9]{2,12}$' or char_length(btrim(coalesce(c ->> 'nome', ''))) not between 2 and 200 then
        v_conflitos := v_conflitos || jsonb_build_object('ref', v_ref, 'motivo', 'caixa_invalida');
      elsif not v.criar_unidade and exists (select 1 from public.area a where a.entidade_id = v.entidade_id
                     and a.unidade_id is not distinct from v.unidade_id and a.sigla = c ->> 'sigla') then
        v_conflitos := v_conflitos || jsonb_build_object('ref', v_ref, 'motivo', 'sigla_existe');
      elsif (select count(*) from jsonb_array_elements(v_caixas) x
              where x ->> 'sigla' = c ->> 'sigla' and x ->> 'usar_existente' is null
                and (v.criar_unidade or not coalesce((x ->> 'diretoria')::boolean, false))) > 1
            or (v.criar_unidade and c ->> 'sigla' = 'DIR'
                and not exists (select 1 from jsonb_array_elements(v_caixas) x where (x ->> 'diretoria')::boolean)) then
        v_conflitos := v_conflitos || jsonb_build_object('ref', v_ref, 'motivo', 'sigla_repetida');
      end if;
      v_mapa := v_mapa || jsonb_build_object(v_ref, 'nova');
      v_pendentes := v_pendentes || c;
    end if;
  end loop;
  -- Ligações das caixas novas: a outra linha incluída ou uma caixa ativa do mesmo lugar.
  for c in select * from jsonb_array_elements(v_pendentes) loop
    if c ->> 'ligada_a_ref' is not null and not (v_mapa ? (c ->> 'ligada_a_ref')) then
      v_conflitos := v_conflitos || jsonb_build_object('ref', c ->> 'ref', 'motivo', 'ligacao_invalida');
    elsif c ->> 'ligada_a_ref' = c ->> 'ref' then
      v_conflitos := v_conflitos || jsonb_build_object('ref', c ->> 'ref', 'motivo', 'ciclo');
    elsif c ->> 'ligada_a_ref' is null and c ->> 'ligada_a_id' is not null and not exists (
            select 1 from public.area a where a.id::text = c ->> 'ligada_a_id' and a.entidade_id = v.entidade_id and a.ativa
              and not v.criar_unidade
              and (a.unidade_id is not distinct from v.unidade_id or (v.unidade_id is not null and a.unidade_id is null))) then
      v_conflitos := v_conflitos || jsonb_build_object('ref', c ->> 'ref', 'motivo', 'ligacao_invalida');
    end if;
  end loop;

  -- Cargos.
  for g in select * from jsonb_array_elements(v_cargos) loop
    v_unidades := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(g -> 'unidades', '[]')) x), '{}');
    if char_length(btrim(coalesce(g ->> 'nome', ''))) not between 2 and 80 then
      v_conflitos := v_conflitos || jsonb_build_object('ref', 'cargo:' || coalesce(g ->> 'nome', ''), 'motivo', 'cargo_invalido');
    elsif not coalesce((g ->> 'todos')::boolean, false) and not coalesce((g ->> 'corporativo')::boolean, false)
          and cardinality(v_unidades) = 0 and not (coalesce((g ->> 'nova_unidade')::boolean, false) and v.criar_unidade) then
      v_conflitos := v_conflitos || jsonb_build_object('ref', 'cargo:' || (g ->> 'nome'), 'motivo', 'cargo_sem_escopo');
    elsif exists (select 1 from unnest(v_unidades) u
                  where not exists (select 1 from public.unidade x where x.id = u and x.entidade_id = v.entidade_id and x.ativa)) then
      v_conflitos := v_conflitos || jsonb_build_object('ref', 'cargo:' || (g ->> 'nome'), 'motivo', 'unidade_invalida');
    end if;
  end loop;

  if jsonb_array_length(v_conflitos) > 0 then
    return jsonb_build_object('ok', false, 'conflitos', v_conflitos);
  end if;

  -- Gravação (tudo nesta transação: qualquer erro desfaz o todo).
  if v.criar_unidade then
    insert into public.unidade (entidade_id, sigla, nome) values (v.entidade_id, v_nova ->> 'sigla', btrim(v_nova ->> 'nome'))
    returning id into v_unidade;
    select x into c from jsonb_array_elements(v_caixas) x where (x ->> 'diretoria')::boolean limit 1;
    insert into public.area (entidade_id, unidade_id, sigla, nome, e_diretoria)
    values (v.entidade_id, v_unidade,
            case when coalesce(c ->> 'sigla', '') ~ '^[A-Z0-9]{2,12}$' then c ->> 'sigla' else 'DIR' end,
            case when char_length(btrim(coalesce(c ->> 'nome', ''))) between 2 and 200 then btrim(c ->> 'nome') else 'Diretoria' end,
            true)
    returning id into v_dir;
    if c is not null then
      v_mapa := v_mapa || jsonb_build_object(c ->> 'ref', v_dir::text);
      v_criadas := v_criadas + 1;
    end if;
  else
    v_unidade := v.unidade_id;
  end if;
  v_reaproveitadas := (select count(*) from jsonb_array_elements(v_caixas) x
                       where x ->> 'usar_existente' is not null or ((x ->> 'diretoria')::boolean and not v.criar_unidade));

  -- Caixas novas na ordem das ligações (a superior antes); sobra = ciclo.
  loop
    v_progresso := false;
    v_rodada := '[]';
    for c in select * from jsonb_array_elements(v_pendentes) loop
      if c ->> 'ligada_a_ref' is not null and v_mapa ->> (c ->> 'ligada_a_ref') = 'nova' then
        v_rodada := v_rodada || c;
        continue;
      end if;
      v_sup := case when c ->> 'ligada_a_ref' is not null then (v_mapa ->> (c ->> 'ligada_a_ref'))::uuid
                    else (c ->> 'ligada_a_id')::uuid end;
      insert into public.area (entidade_id, unidade_id, sigla, nome, ligada_a_id)
      values (v.entidade_id, v_unidade, c ->> 'sigla', btrim(c ->> 'nome'), v_sup)
      returning id into v_id;
      v_mapa := v_mapa || jsonb_build_object(c ->> 'ref', v_id::text);
      v_criadas := v_criadas + 1;
      v_progresso := true;
    end loop;
    v_pendentes := v_rodada;
    exit when jsonb_array_length(v_pendentes) = 0;
    if not v_progresso then
      select coalesce(jsonb_agg(jsonb_build_object('ref', x ->> 'ref', 'motivo', 'ciclo')), '[]') into v_conflitos
        from jsonb_array_elements(v_pendentes) x;
      raise exception using errcode = 'P0001', message = 'liame_importacao_ciclo', detail = v_conflitos::text;
    end if;
  end loop;

  for g in select * from jsonb_array_elements(v_cargos) loop
    v_unidades := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(g -> 'unidades', '[]')) x), '{}');
    if coalesce((g ->> 'nova_unidade')::boolean, false) and v.criar_unidade then
      v_unidades := v_unidades || v_unidade;
    end if;
    v_r := public.criar_cargo(v.entidade_id, g ->> 'nome', coalesce((g ->> 'todos')::boolean, false),
                              coalesce((g ->> 'corporativo')::boolean, false), v_unidades);
    v_cargos_criados := v_cargos_criados + coalesce((v_r ->> 'criados')::integer, 0) + coalesce((v_r ->> 'reativados')::integer, 0);
    v_cargos_existentes := v_cargos_existentes + coalesce((v_r ->> 'existentes')::integer, 0);
  end loop;

  update public.importacao
     set situacao = 'aplicada', aplicado_por = (select auth.uid()), aplicado_em = now(), unidade_id = v_unidade
   where id = v.id;
  perform privado.registrar_admin(v.entidade_id, 'importacao.aplicar', 'importacao', v.id, null, jsonb_build_object(
    'unidade_id', v_unidade, 'unidade_criada', v.criar_unidade, 'caixas_criadas', v_criadas,
    'caixas_reaproveitadas', v_reaproveitadas, 'cargos_criados', v_cargos_criados, 'cargos_existentes', v_cargos_existentes));
  return jsonb_build_object('ok', true, 'unidade_id', v_unidade, 'caixas_criadas', v_criadas,
    'caixas_reaproveitadas', v_reaproveitadas, 'cargos_criados', v_cargos_criados, 'cargos_existentes', v_cargos_existentes);
exception
  when raise_exception then
    if sqlerrm = 'liame_importacao_ciclo' then
      declare d text;
      begin
        get stacked diagnostics d = pg_exception_detail;
        return jsonb_build_object('ok', false, 'conflitos', d::jsonb);
      end;
    end if;
    raise;
end $$;

-- ================================================================ 9. retenção (I2; I3 da reauditoria)
-- Prazos (propostas para validação jurídica): descartada e erro 7 dias; proposta ou envio não lido
-- 30 dias; envio incompleto 1 dia; aplicada: arquivo até o fim do contrato, proposta e conferência
-- limpas em 7 dias. Ficam sempre: ids, hashes, modelo, consumo, datas e autores.

create function privado.importacao_ultima_atividade(p public.importacao) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(p.criado_em, p.enviado_em, p.descartado_em, p.aplicado_em,
                  (select max(coalesce(t.terminada_em, t.prazo)) from public.importacao_tentativa t where t.importacao_id = p.id))
$$;
revoke all on function privado.importacao_ultima_atividade(public.importacao) from public;

-- Chamada pela Edge Function limpar-importacoes (chave de serviço): limpa os dados vencidos e
-- devolve os arquivos a remover do Storage (a remoção é pela API do Storage).
create function public.retencao_importacoes() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_limpas integer;
  v_expiradas integer := 0;
  r record;
begin
  -- Leitura interrompida e abandonada (I2 da auditoria do PR #13): encerra a tentativa vencida
  -- mesmo que ninguém volte à tela.
  for r in select i.id from public.importacao i
            join public.importacao_tentativa t on t.id = i.tentativa_atual
           where i.situacao = 'lendo' and t.situacao = 'lendo' and t.prazo < now()
           for update of i skip locked loop
    perform privado.expirar_tentativa(r.id);
    v_expiradas := v_expiradas + 1;
  end loop;
  -- Abandonadas viram descartadas (o registro fica).
  update public.importacao i set situacao = 'descartada', descartado_em = now()
   where (i.situacao in ('enviado', 'proposta', 'erro') and privado.importacao_ultima_atividade(i) < now() - interval '30 days')
      or (i.situacao = 'enviando' and i.criado_em < now() - interval '1 day');
  -- Dados que podem repetir conteúdo do documento: proposta, conferência e nomes de arquivo.
  with alvo as (
    select i.id from public.importacao i
    where i.dados_limpos_em is null and (
      (i.situacao in ('descartada', 'erro', 'aplicada') and privado.importacao_ultima_atividade(i) < now() - interval '7 days'))
  ), limpa as (
    update public.importacao i set proposta = null, conferencia = null, dados_limpos_em = now()
    from alvo where i.id = alvo.id returning i.id
  ), nomes as (
    update public.importacao_arquivo f set nome = null from limpa where f.importacao_id = limpa.id returning 1
  )
  select count(*) into v_limpas from limpa;
  return jsonb_build_object('limpas', v_limpas, 'expiradas', v_expiradas);
end $$;

-- Arquivos que já podem sair do armazenamento, em lotes por ordem de id (cursor), para a limpeza
-- percorrer todos sem limite fixo (I2 da auditoria do PR #13). Descartadas e com erro: 7 dias
-- depois; envio nunca concluído: 1 dia; aplicadas: no fim do contrato (encerrar_retencao_entidade).
create function public.arquivos_para_remover(p_depois uuid, p_limite integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'caminho', x.caminho) order by x.id), '[]')
  from (
    select f.id, f.caminho from public.importacao_arquivo f join public.importacao i on i.id = f.importacao_id
    where f.removido_em is null and (p_depois is null or f.id > p_depois) and (
      (i.situacao in ('descartada', 'erro') and privado.importacao_ultima_atividade(i) < now() - interval '7 days')
      or (i.situacao = 'descartada' and i.enviado_em is null and i.criado_em < now() - interval '1 day')
      or (i.situacao = 'descartada' and f.sinal is not null)
      or (i.arquivos_expiram_em is not null and i.arquivos_expiram_em <= now()))
    order by f.id
    limit least(greatest(coalesce(p_limite, 100), 1), 1000)
  ) x
$$;

-- Falhas da limpeza ficam no registro administrativo (a execução do GitHub também falha).
create function public.registrar_limpeza(p_removidos integer, p_falhas integer) returns void
language sql security definer set search_path = '' as $$
  insert into public.registro_administrativo (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, depois, resultado)
  select null, 'sistema', null, 'importacao.limpeza', 'importacao_arquivo', null,
         jsonb_build_object('removidos', p_removidos, 'falhas', p_falhas), 'recusa'
  where coalesce(p_falhas, 0) > 0
$$;

-- Fim do contrato (D18): a equipe Liame, com segundo fator e justificativa, marca os originais das
-- importações aplicadas da entidade para sair na próxima limpeza. Dados de auditoria ficam.
create function public.encerrar_retencao_entidade(p_entidade uuid, p_justificativa text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(p_entidade, 'importacao.encerrar_retencao', 'sem_permissao');
  end if;
  if char_length(btrim(coalesce(p_justificativa, ''))) not between 10 and 500 then
    raise exception 'Escreva uma justificativa de 10 a 500 caracteres' using errcode = 'check_violation', hint = 'justificativa_invalida';
  end if;
  update public.importacao set arquivos_expiram_em = now()
   where entidade_id = p_entidade and arquivos_expiram_em is null;
  get diagnostics n = row_count;
  perform privado.registrar_admin(p_entidade, 'importacao.encerrar_retencao', 'entidade', p_entidade, null,
    jsonb_build_object('importacoes', n), 'sucesso', btrim(p_justificativa));
  return jsonb_build_object('ok', true, 'importacoes', n);
end $$;

create function public.arquivos_removidos(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  with feitos as (
    update public.importacao_arquivo set removido_em = now() where id = any (p_ids) and removido_em is null
    returning id, entidade_id, importacao_id, sha256
  ), reg as (
    insert into public.registro_administrativo (autor, autor_tipo, entidade_id, operacao, alvo_tabela, alvo_id, depois)
    select null, 'sistema', f.entidade_id, 'importacao.arquivo_removido', 'importacao_arquivo', f.id,
           jsonb_build_object('importacao', f.importacao_id, 'sha256', f.sha256)
      from feitos f
    returning 1
  )
  select count(*) into n from reg;
  -- I3 da reauditoria: importação que ainda podia ser lida (erro, enviada) e perdeu o original
  -- não volta a ler: fica descartada, e a tela pede um envio novo.
  update public.importacao i set situacao = 'descartada', descartado_em = now()
   where i.situacao in ('erro', 'enviado')
     and exists (select 1 from public.importacao_arquivo f where f.importacao_id = i.id and f.id = any (p_ids) and f.removido_em is not null);
  return n;
end $$;

-- ================================================================ 10. portal da transparência

create function public.salvar_portal_transparencia(p_entidade uuid, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_url text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if not privado.pode_configurar(p_entidade) then
    return privado.recusar(p_entidade, 'entidade.portal', 'sem_permissao');
  end if;
  if v_url is not null and (v_url !~ '^https://[^[:space:]]+$' or char_length(v_url) > 300) then
    raise exception 'Use um endereço https:// de até 300 caracteres' using errcode = 'check_violation', hint = 'portal_invalido';
  end if;
  update public.entidade set portal_transparencia = v_url where id = p_entidade;
  perform privado.registrar_admin(p_entidade, 'entidade.portal', 'entidade', p_entidade, null,
    jsonb_build_object('portal_transparencia', v_url));
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ 11. permissões

revoke all on function
  public.criar_importacao(uuid, uuid, boolean),
  public.adicionar_arquivo(uuid, text, text, text, integer, text),
  public.confirmar_envio(uuid),
  public.reaproveitar_leitura(uuid, uuid),
  public.iniciar_leitura(uuid),
  public.salvar_conferencia(uuid, jsonb),
  public.registrar_acesso_arquivo(uuid),
  public.descartar_importacao(uuid),
  public.aplicar_importacao(uuid, jsonb),
  public.salvar_portal_transparencia(uuid, text),
  public.encerrar_retencao_entidade(uuid, text)
from public, anon;
grant execute on function
  public.criar_importacao(uuid, uuid, boolean),
  public.adicionar_arquivo(uuid, text, text, text, integer, text),
  public.confirmar_envio(uuid),
  public.reaproveitar_leitura(uuid, uuid),
  public.iniciar_leitura(uuid),
  public.salvar_conferencia(uuid, jsonb),
  public.registrar_acesso_arquivo(uuid),
  public.descartar_importacao(uuid),
  public.aplicar_importacao(uuid, jsonb),
  public.salvar_portal_transparencia(uuid, text),
  public.encerrar_retencao_entidade(uuid, text)
to authenticated;

-- Só a chave de serviço (Edge Functions e o servidor do Liame).
revoke all on function
  public.registrar_resultado_leitura(uuid, jsonb, text, text, integer, integer, numeric, boolean),
  public.registrar_verificacao(uuid, text, integer, boolean, text),
  public.retencao_importacoes(),
  public.arquivos_para_remover(uuid, integer),
  public.registrar_limpeza(integer, integer),
  public.arquivos_removidos(uuid[])
from public, anon, authenticated;
grant execute on function
  public.registrar_resultado_leitura(uuid, jsonb, text, text, integer, integer, numeric, boolean),
  public.registrar_verificacao(uuid, text, integer, boolean, text),
  public.retencao_importacoes(),
  public.arquivos_para_remover(uuid, integer),
  public.registrar_limpeza(integer, integer),
  public.arquivos_removidos(uuid[])
to service_role;
