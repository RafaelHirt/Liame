-- Auditoria do PR #35, I3 · Organograma do ente público lido por IA (PDF ou imagem).
--
-- Reaproveita a importação com IA da implantação (2.5i): mesma tabela, mesmo armazenamento privado,
-- mesma verificação de dados pessoais no navegador e no servidor, mesma Edge Function (ler-importacao),
-- mesma cota diária, mesmo teto mensal, mesma retenção e o mesmo registro "Liame (IA)". Não há
-- segunda infraestrutura de IA. A diferença: o destino é um ente público (cadastro da equipe Liame),
-- e não uma entidade. A IA só propõe; a lista proposta vira o texto do "Colar", com a mesma prévia, e
-- só entra no cadastro quando a equipe clica em importar (aplicar_importacao_ente).

-- ================================================================ 1. destino "ente"

alter table public.importacao add column ente_id uuid references public.ente_publico (id);
alter table public.importacao alter column entidade_id drop not null;
alter table public.importacao add constraint importacao_destino_check check (
  (ente_id is null and entidade_id is not null)
  or (ente_id is not null and entidade_id is null and unidade_id is null and not criar_unidade));
alter table public.importacao_arquivo alter column entidade_id drop not null;
alter table public.importacao_tentativa alter column entidade_id drop not null;
create index importacao_ente on public.importacao (ente_id, criado_em desc) where ente_id is not null;
comment on column public.importacao.ente_id is
  'Importação do organograma de um ente público (I3 do PR #35): só a equipe Liame; entidade_id fica nula.';

-- Permissão: importação de ente é da equipe Liame (com segundo fator); a de entidade segue igual.
create or replace function privado.importacao_pode(p_importacao uuid) returns public.importacao
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.importacao%rowtype;
begin
  select * into v from public.importacao where id = p_importacao;
  if not found then
    return null;
  end if;
  if v.ente_id is not null then
    if not privado.e_equipe_liame() then
      return null;
    end if;
  elsif not privado.pode_configurar(v.entidade_id) then
    return null;
  end if;
  return v;
end $$;

create or replace function privado.pode_enviar_arquivo(p_caminho text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.importacao_arquivo f
    join public.importacao i on i.id = f.importacao_id
    left join public.entidade e on e.id = i.entidade_id
    where f.caminho = p_caminho and f.enviado_em is null and f.removido_em is null
      and i.situacao = 'enviando' and i.criado_por = (select auth.uid())
      and case when i.ente_id is not null then privado.e_equipe_liame()
               else e.situacao <> 'suspensa' and privado.pode_configurar(i.entidade_id) end
  )
$$;

-- As políticas de leitura usavam pode_configurar(entidade_id); com entidade nula, só a equipe vê
-- (pode_configurar(null) = equipe Liame). Mantidas.

-- ================================================================ 2. criar

create function public.criar_importacao_ente(p_ente uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.e_equipe_liame() then
    return privado.recusar(null, 'importacao.criar', 'sem_permissao');
  end if;
  if not exists (select 1 from public.ente_publico e where e.id = p_ente and e.ativo) then
    raise exception 'Ente não encontrado' using errcode = 'check_violation', hint = 'ente_invalido';
  end if;
  insert into public.importacao (entidade_id, ente_id, criado_por)
  values (null, p_ente, (select auth.uid()))
  returning id into v_id;
  perform privado.registrar_admin(null, 'importacao.criar', 'importacao', v_id, null, jsonb_build_object('ente_id', p_ente));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.criar_importacao_ente(uuid) from public, anon;
grant execute on function public.criar_importacao_ente(uuid) to authenticated;

-- ================================================================ 3. envio e leitura (mesmas regras)

create or replace function public.adicionar_arquivo(
  p_importacao uuid, p_papel text, p_nome text, p_tipo text, p_bytes integer, p_sha256 text,
  p_paginas_originais integer default null, p_paginas_retiradas integer[] default '{}'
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
  -- Páginas retiradas no navegador (só informação para a conferência; o servidor confere de novo
  -- os bytes armazenados): números entre 1 e o total original, sem repetir, sobrando ao menos uma.
  if p_paginas_originais is not null and (p_paginas_originais not between 1 and 1000
       or cardinality(coalesce(p_paginas_retiradas, '{}')) >= p_paginas_originais
       or exists (select 1 from unnest(p_paginas_retiradas) x where x is null or x not between 1 and p_paginas_originais)
       or cardinality(p_paginas_retiradas) <> (select count(distinct x) from unnest(p_paginas_retiradas) x))
     or (p_paginas_originais is null and cardinality(coalesce(p_paginas_retiradas, '{}')) > 0) then
    raise exception 'Páginas inválidas' using errcode = 'check_violation', hint = 'importacao_arquivo_invalido';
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
  v_caminho := coalesce(v.entidade_id::text, 'ente-' || v.ente_id::text) || '/' || v.id::text || '/' || v_id::text;
  insert into public.importacao_arquivo (id, importacao_id, entidade_id, papel, nome, tipo, bytes, sha256, caminho,
                                         paginas_originais, paginas_retiradas)
  values (v_id, v.id, v.entidade_id, p_papel, nullif(v_nome, ''), p_tipo, p_bytes, p_sha256, v_caminho,
          p_paginas_originais, coalesce((select array_agg(x order by x) from unnest(p_paginas_retiradas) x), '{}'));
  return jsonb_build_object('ok', true, 'id', v_id, 'caminho', v_caminho);
end $$;

create or replace function public.confirmar_envio(p_importacao uuid) returns jsonb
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
           case when v.ente_id is not null then 'ente:' || v.ente_id::text
                when v.criar_unidade then 'nova' else coalesce(v.unidade_id::text, 'corporativo') end, 'sha256'), 'hex')
    into v_conjunto
    from public.importacao_arquivo f where f.importacao_id = v.id;
  update public.importacao set situacao = 'enviado', enviado_em = now(), conjunto_sha256 = v_conjunto where id = v.id;
  select i.id into v_anterior from public.importacao i
   where i.entidade_id is not distinct from v.entidade_id and i.ente_id is not distinct from v.ente_id
     and i.conjunto_sha256 = v_conjunto and i.id <> v.id
     and i.proposta is not null and i.situacao in ('proposta', 'aplicada', 'descartada')
   order by i.criado_em desc limit 1;
  return jsonb_build_object('ok', true, 'anterior', v_anterior);
end $$;

create or replace function public.iniciar_leitura(p_importacao uuid) returns jsonb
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
  if v.ente_id is null and privado.entidade_suspensa(v.entidade_id) then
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
   where (t.entidade_id = v.entidade_id
          or (v.ente_id is not null and t.importacao_id in (select i.id from public.importacao i where i.ente_id = v.ente_id)))
     and not t.cota_devolvida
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
    'destino', case when v.ente_id is not null then 'ente' when v.criar_unidade then 'nova_unidade' when v.unidade_id is null then 'corporativo' else 'unidade' end,
    'arquivos', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'papel', f.papel, 'caminho', f.caminho,
                   'tipo', f.tipo, 'bytes', f.bytes, 'sha256', f.sha256) order by f.papel, f.criado_em), '[]')
                 from public.importacao_arquivo f where f.importacao_id = v.id and f.removido_em is null),
    'siglas', case when v.ente_id is not null
                then (select coalesce(jsonb_agg(s.sigla order by s.sigla), '[]') from public.ente_setor s where s.ente_id = v.ente_id and s.ativo)
                else (select coalesce(jsonb_agg(a.sigla order by a.sigla), '[]') from public.area a
                       where a.entidade_id = v.entidade_id and a.unidade_id is not distinct from v.unidade_id and not v.criar_unidade) end
  );
end $$;

-- ================================================================ 4. aplicar (só por ação humana)

-- A equipe confere a lista (a proposta vira o texto do "Colar", editável, com a prévia) e clica em
-- importar. Mesma gravação do "Colar" (importar_setores_ente: setor que existe é atualizado, nada é
-- apagado) e a importação fica marcada como aplicada, com o registro de quem aplicou.
-- O ente da tela vai junto (I3 da reauditoria): importação de outro ente é recusada sem gravar.
create function public.aplicar_importacao_ente(p_importacao uuid, p_ente uuid, p_setores jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.importacao%rowtype := privado.importacao_pode(p_importacao);
  r jsonb;
begin
  if v.id is null or v.ente_id is null then
    return privado.recusar(null, 'importacao.aplicar', 'sem_permissao');
  end if;
  perform 1 from public.importacao where id = v.id for update;
  select * into v from public.importacao where id = v.id;
  if v.ente_id is distinct from p_ente then
    return jsonb_build_object('ok', false, 'erro', 'importacao_outro_ente');
  end if;
  if v.situacao <> 'proposta' then
    return jsonb_build_object('ok', false, 'erro', 'importacao_situacao');
  end if;
  r := public.importar_setores_ente(v.ente_id, p_setores);
  perform set_config('liame.aplicando_ente', 'sim', true);
  update public.importacao set situacao = 'aplicada', aplicado_por = (select auth.uid()), aplicado_em = now() where id = v.id;
  perform privado.registrar_admin(null, 'importacao.aplicar', 'importacao', v.id, null,
    jsonb_build_object('ente_id', v.ente_id, 'novos', r -> 'novos', 'atualizados', r -> 'atualizados'));
  return r;
end $$;
revoke all on function public.aplicar_importacao_ente(uuid, uuid, jsonb) from public, anon;
grant execute on function public.aplicar_importacao_ente(uuid, uuid, jsonb) to authenticated;

-- A aplicação das entidades (caixas e cargos) não serve para ente: recusa sem gravar nada.
create or replace function privado.importacao_de_entidade() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao = 'aplicada' and old.situacao <> 'aplicada' and new.ente_id is not null
     and current_setting('liame.aplicando_ente', true) is distinct from 'sim' then
    raise exception 'Importação de ente se aplica pela lista conferida' using errcode = 'check_violation', hint = 'importacao_situacao';
  end if;
  return new;
end $$;
create trigger importacao_de_entidade before update of situacao on public.importacao
  for each row execute function privado.importacao_de_entidade();
revoke all on function privado.importacao_de_entidade() from public;
