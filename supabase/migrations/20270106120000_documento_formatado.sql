-- Figma etapa 2 · Editor (decisão do Rafael, 26/12/2026: gravar o documento com a formatação).
-- O texto simples continua obrigatório e é o que a busca e os documentos antigos usam. A
-- formatação vai junto, em conteudo (JSON do editor: parágrafos, seções, listas numeradas,
-- alíneas, incisos e tabelas). Aditiva: nada existente muda; documento continua imutável.

-- Formatação aceita: só os tipos que o editor do Liame produz (sem links, imagens nem HTML).
-- Os valores de "type" também cobrem o formato da numeração das listas (1, a, A, i, I).
create function privado.conteudo_valido(p_conteudo jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_conteudo is null or (
    jsonb_typeof(p_conteudo) = 'object'
    and p_conteudo ->> 'type' = 'doc'
    and octet_length(p_conteudo::text) <= 1000000
    and not exists (
      select 1 from jsonb_path_query(p_conteudo, 'strict $.**.type') t
      where jsonb_typeof(t) <> 'string'
         or t #>> '{}' not in (
           'doc', 'paragraph', 'text', 'heading', 'hardBreak', 'horizontalRule',
           'bulletList', 'orderedList', 'listItem',
           'table', 'tableRow', 'tableCell', 'tableHeader',
           'bold', 'italic', 'underline',
           '1', 'a', 'A', 'i', 'I'))
  )
$$;
revoke all on function privado.conteudo_valido(jsonb) from public;

alter table public.rascunho add column conteudo jsonb check (privado.conteudo_valido(conteudo));
alter table public.documento add column conteudo jsonb check (privado.conteudo_valido(conteudo));
comment on column public.rascunho.conteudo is
  'Formatação da minuta (editor). Nulo: só texto. Some quando o texto é salvo sem o editor.';
comment on column public.documento.conteudo is
  'Formatação do documento (editor), copiada da minuta ao finalizar. Nulo: só texto.';

-- Minuta salva sem o editor (caixa de texto): o texto mudou e a formatação antiga não vale mais.
create function privado.rascunho_formatacao_coerente() returns trigger
language plpgsql set search_path = '' as $$
begin
  if replace(new.texto, E'\r\n', E'\n') is distinct from replace(old.texto, E'\r\n', E'\n')
     and new.conteudo is not distinct from old.conteudo then
    new.conteudo := null;
  end if;
  return new;
end $$;
revoke all on function privado.rascunho_formatacao_coerente() from public;
create trigger formatacao_coerente before update on public.rascunho
  for each row execute function privado.rascunho_formatacao_coerente();

-- Ao finalizar (despacho, ofício de resposta), o documento herda a formatação da minuta da área
-- quando o texto finalizado é o mesmo da minuta salva. Sem minuta, ou com texto diferente, fica
-- só o texto. Roda antes da exclusão da minuta, na mesma transação.
create function privado.documento_herda_formatacao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.conteudo is null and new.autor_area_id is not null and new.tipo in ('despacho', 'oficio_resposta') then
    select r.conteudo into new.conteudo
      from public.rascunho r
     where r.processo_id = new.processo_id and r.area_id = new.autor_area_id and r.tipo = new.tipo
       and r.conteudo is not null
       -- O navegador envia as quebras de linha da caixa de texto como \r\n: compara sem elas.
       and replace(r.texto, E'\r\n', E'\n') = replace(new.texto, E'\r\n', E'\n');
  end if;
  return new;
end $$;
revoke all on function privado.documento_herda_formatacao() from public;
create trigger herda_formatacao before insert on public.documento
  for each row execute function privado.documento_herda_formatacao();

-- Salvar a minuta pelo editor: as mesmas regras de salvar_rascunho (competência, processo aberto,
-- identidade e versão da minuta), e a formatação junto. Devolve id e versão, como salvar_rascunho.
create function public.salvar_minuta_formatada(
  p_perfil uuid, p_processo uuid, p_tipo public.documento_tipo, p_texto text, p_conteudo jsonb,
  p_rascunho uuid default null, p_versao integer default null, p_modelo_versao uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r jsonb;
begin
  -- Quem age vem primeiro (entidade suspensa recusa antes de olhar o conteúdo, como as demais).
  perform privado.perfil_atuante(p_perfil);
  if p_conteudo is null or not privado.conteudo_valido(p_conteudo) then
    raise exception 'Formatação do documento inválida' using errcode = 'check_violation', hint = 'conteudo_invalido';
  end if;
  v_r := public.salvar_rascunho(p_perfil, p_processo, p_tipo, p_texto, p_rascunho, p_versao, p_modelo_versao);
  update public.rascunho set conteudo = p_conteudo where id = (v_r ->> 'id')::uuid;
  return v_r;
end $$;
revoke all on function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, text, jsonb, uuid, integer, uuid) from public, anon;
grant execute on function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, text, jsonb, uuid, integer, uuid) to authenticated;

-- public.minutas devolve também a formatação (mesma regra de acesso: só a área em que se está).
drop function public.minutas(uuid, uuid);
create function public.minutas(p_perfil uuid, p_processo uuid)
returns table (id uuid, tipo public.documento_tipo, texto text, autor_nome text, atualizado_em timestamptz, versao integer, conteudo jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select r.id, r.tipo, r.texto, r.autor_nome, r.atualizado_em, r.versao, r.conteudo
    from public.rascunho r
    join public.processo p on p.id = r.processo_id
    where r.processo_id = p_processo and r.area_id = v_perfil.area_id
      and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id)
    order by r.tipo;
end $$;
revoke all on function public.minutas(uuid, uuid) from public, anon;
grant execute on function public.minutas(uuid, uuid) to authenticated;

-- Abrir um documento com a formatação: as mesmas regras e o mesmo registro de acesso de
-- ler_documento (é ele que confere e registra); a formatação vem junto quando existe.
create function public.ler_documento_formatado(p_processo uuid, p_documento uuid, p_perfil uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_texto text;
begin
  v_texto := public.ler_documento(p_processo, p_documento, p_perfil);
  return jsonb_build_object('texto', v_texto,
    'conteudo', (select d.conteudo from public.documento d where d.id = p_documento));
end $$;
revoke all on function public.ler_documento_formatado(uuid, uuid, uuid) from public, anon;
grant execute on function public.ler_documento_formatado(uuid, uuid, uuid) to authenticated;
