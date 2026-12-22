-- Fase 2.5i · ajustes da homologação (PR #14).
--
-- 1. Páginas retiradas no navegador: o PDF com página de dados pessoais (ex.: protocolo de
--    assinaturas com CPF) segue sem essas páginas. A conferência mostra quais saíram e quantas
--    foram usadas (S1 da auditoria do PR #14), sem depender do nome do arquivo.
-- 2. Novo tipo de sinal: 'assinaturas' (página de assinatura eletrônica com identificador de
--    pessoa, I1 da auditoria do PR #14), aceito no registro da verificação do servidor.

alter table public.importacao_arquivo
  add column paginas_originais smallint check (paginas_originais is null or paginas_originais between 1 and 1000),
  add column paginas_retiradas smallint[] not null default '{}';
comment on column public.importacao_arquivo.paginas_retiradas is
  'Páginas (do original) retiradas no navegador por terem dados pessoais. O original com elas nunca sai da máquina de quem envia.';

alter table public.importacao_arquivo drop constraint importacao_arquivo_sinal_check;
alter table public.importacao_arquivo add constraint importacao_arquivo_sinal_check
  check (sinal is null or sinal in ('CPF', 'assinaturas', 'e-mails', 'telefones', 'matrículas', 'remuneração individual'));

drop function public.adicionar_arquivo(uuid, text, text, text, integer, text);

create function public.adicionar_arquivo(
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
  v_caminho := v.entidade_id::text || '/' || v.id::text || '/' || v_id::text;
  insert into public.importacao_arquivo (id, importacao_id, entidade_id, papel, nome, tipo, bytes, sha256, caminho,
                                         paginas_originais, paginas_retiradas)
  values (v_id, v.id, v.entidade_id, p_papel, nullif(v_nome, ''), p_tipo, p_bytes, p_sha256, v_caminho,
          p_paginas_originais, coalesce((select array_agg(x order by x) from unnest(p_paginas_retiradas) x), '{}'));
  return jsonb_build_object('ok', true, 'id', v_id, 'caminho', v_caminho);
end $$;

revoke all on function public.adicionar_arquivo(uuid, text, text, text, integer, text, integer, integer[]) from public, anon;
grant execute on function public.adicionar_arquivo(uuid, text, text, text, integer, text, integer, integer[]) to authenticated;
