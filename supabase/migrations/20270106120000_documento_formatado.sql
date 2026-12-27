-- Figma etapa 2 · Editor (decisão do Rafael, 26/12/2026: gravar o documento com a formatação).
-- O texto simples continua obrigatório e é o que a busca e os documentos antigos usam. A
-- formatação vai junto, em conteudo (JSON do editor: parágrafos, seções, listas numeradas,
-- alíneas, incisos e tabelas). Aditiva: nada existente muda; documento continua imutável.

-- Formatação aceita (auditoria do PR #33, I3): a estrutura inteira é conferida, não só os nomes.
-- Cada nó tem só as chaves e os atributos que o editor do Liame produz, os filhos certos para o
-- pai (parágrafo só tem texto; lista só tem itens; tabela só tem linhas...) e profundidade limitada.
-- Sem links, imagens nem HTML. A mesma regra está em src/lib/documento-formatado.ts.
create function privado.no_valido(n jsonb, p_pai text, p_profundidade integer) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_tipo text;
  v_attrs jsonb;
  v_filho jsonb;
  v_marca jsonb;
  v_filhos jsonb;
  v_permitidos text[];
  v_inline constant text[] := array['text', 'hardBreak'];
  v_blocos constant text[] := array['paragraph', 'heading', 'bulletList', 'orderedList', 'table', 'horizontalRule'];
  v_inteiro constant text := '^[0-9]{1,6}$';
begin
  -- Toda comparação abaixo é segura com valor ausente (reauditoria do PR #33, I3): coalesce e
  -- "is distinct from" fazem o ausente virar recusa, nunca "não sei" (null).
  if p_profundidade > 40 or jsonb_typeof(n) is distinct from 'object' or jsonb_typeof(n -> 'type') is distinct from 'string' then
    return false;
  end if;
  v_tipo := n ->> 'type';
  if exists (select 1 from jsonb_object_keys(n) k where k not in ('type', 'content', 'marks', 'attrs', 'text')) then
    return false;
  end if;
  -- O tipo precisa caber no pai.
  v_permitidos := case p_pai
    when '' then array['doc']
    when 'doc' then v_blocos
    when 'paragraph' then v_inline
    when 'heading' then v_inline
    when 'bulletList' then array['listItem']
    when 'orderedList' then array['listItem']
    when 'listItem' then v_blocos
    when 'table' then array['tableRow']
    when 'tableRow' then array['tableCell', 'tableHeader']
    when 'tableCell' then v_blocos
    when 'tableHeader' then v_blocos
    else array[]::text[] end;
  if not coalesce(v_tipo = any(v_permitidos), false) then
    return false;
  end if;
  -- Marcas simples (negrito, itálico, sublinhado): no texto e na quebra de linha, que o editor
  -- também marca quando a seleção passa por ela (reauditoria do PR #33, I1).
  if n ? 'marks' then
    if v_tipo not in ('text', 'hardBreak') or jsonb_typeof(n -> 'marks') is distinct from 'array' then
      return false;
    end if;
    for v_marca in select * from jsonb_array_elements(n -> 'marks') loop
      if jsonb_typeof(v_marca) is distinct from 'object'
         or coalesce(v_marca ->> 'type', '') not in ('bold', 'italic', 'underline')
         or exists (select 1 from jsonb_object_keys(v_marca) k where k <> 'type') then
        return false;
      end if;
    end loop;
  end if;
  -- Texto: obrigatório, não vazio; sem filhos nem atributos.
  if v_tipo = 'text' then
    return jsonb_typeof(n -> 'text') is not distinct from 'string' and coalesce(n ->> 'text', '') <> ''
       and not n ? 'content' and not n ? 'attrs';
  end if;
  if n ? 'text' then
    return false;
  end if;
  -- Atributos: só os do tipo, com valores conhecidos (os obrigatórios precisam estar lá).
  v_attrs := coalesce(n -> 'attrs', '{}'::jsonb);
  if jsonb_typeof(v_attrs) is distinct from 'object' then return false; end if;
  if v_tipo = 'heading' then
    if exists (select 1 from jsonb_object_keys(v_attrs) k where k <> 'level')
       or coalesce(v_attrs -> 'level', 'null'::jsonb) not in ('2'::jsonb, '3'::jsonb) then
      return false;
    end if;
  elsif v_tipo = 'orderedList' then
    if exists (select 1 from jsonb_object_keys(v_attrs) k where k not in ('start', 'type'))
       or (coalesce(jsonb_typeof(v_attrs -> 'start'), 'null') <> 'null'
           and (jsonb_typeof(v_attrs -> 'start') <> 'number' or (v_attrs ->> 'start') !~ v_inteiro or (v_attrs ->> 'start')::integer < 1))
       or (coalesce(jsonb_typeof(v_attrs -> 'type'), 'null') <> 'null'
           and (jsonb_typeof(v_attrs -> 'type') <> 'string' or v_attrs ->> 'type' not in ('1', 'a', 'A', 'i', 'I'))) then
      return false;
    end if;
  elsif v_tipo in ('tableCell', 'tableHeader') then
    if exists (select 1 from jsonb_object_keys(v_attrs) k where k not in ('colspan', 'rowspan', 'colwidth', 'align'))
       or (coalesce(jsonb_typeof(v_attrs -> 'align'), 'null') <> 'null'
           and (jsonb_typeof(v_attrs -> 'align') <> 'string' or v_attrs ->> 'align' not in ('left', 'center', 'right')))
       or exists (select 1 from jsonb_each(v_attrs) a where a.key in ('colspan', 'rowspan')
                  and (jsonb_typeof(a.value) <> 'number' or a.value #>> '{}' !~ '^[1-9][0-9]?$'))
       or (coalesce(jsonb_typeof(v_attrs -> 'colwidth'), 'null') <> 'null'
           and (jsonb_typeof(v_attrs -> 'colwidth') <> 'array'
                or exists (select 1 from jsonb_array_elements(v_attrs -> 'colwidth') w
                           where jsonb_typeof(w) <> 'number' or w #>> '{}' !~ '^[0-9]{1,4}$'))) then
      return false;
    end if;
  elsif v_attrs <> '{}'::jsonb then
    return false;
  end if;
  -- Filhos: lista de nós válidos para este tipo. Folhas não têm filhos; documento, listas, itens,
  -- tabelas, linhas e células têm pelo menos um; o item de lista começa por um parágrafo (o mesmo
  -- esquema do editor).
  v_filhos := coalesce(n -> 'content', '[]'::jsonb);
  if jsonb_typeof(v_filhos) is distinct from 'array' then return false; end if;
  if v_tipo in ('hardBreak', 'horizontalRule') and jsonb_array_length(v_filhos) > 0 then return false; end if;
  if v_tipo in ('doc', 'bulletList', 'orderedList', 'listItem', 'table', 'tableRow', 'tableCell', 'tableHeader')
     and jsonb_array_length(v_filhos) = 0 then
    return false;
  end if;
  if v_tipo = 'listItem' and (v_filhos -> 0 ->> 'type') is distinct from 'paragraph' then return false; end if;
  for v_filho in select * from jsonb_array_elements(v_filhos) loop
    if not coalesce(privado.no_valido(v_filho, v_tipo, p_profundidade + 1), false) then
      return false;
    end if;
  end loop;
  return true;
end $$;
revoke all on function privado.no_valido(jsonb, text, integer) from public;

create function privado.conteudo_valido(p_conteudo jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_conteudo is null or (octet_length(p_conteudo::text) <= 1000000 and coalesce(privado.no_valido(p_conteudo, '', 0), false))
$$;
revoke all on function privado.conteudo_valido(jsonb) from public;

-- Texto simples do documento formatado (auditoria do PR #33, B1): é DERIVADO da formatação, aqui,
-- no banco; nunca vem separado de quem chama. A regra é a mesma de textoDe em
-- src/lib/documento-formatado.ts (um teste de banco confere que as duas dão o mesmo texto).
create function privado.texto_inline(n jsonb) returns text
language sql immutable set search_path = '' as $$
  select case n ->> 'type'
    when 'text' then coalesce(n ->> 'text', '')
    when 'hardBreak' then E'\n'
    else coalesce((select string_agg(privado.texto_inline(f), '' order by o)
                     from jsonb_array_elements(coalesce(n -> 'content', '[]')) with ordinality as x(f, o)), '')
  end
$$;
revoke all on function privado.texto_inline(jsonb) from public;

create function privado.romano(p_n integer) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_valores constant integer[] := array[1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  v_simbolos constant text[] := array['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'];
  v_r text := '';
  v_n integer := p_n;
begin
  for i in 1 .. 13 loop
    while v_n >= v_valores[i] loop
      v_r := v_r || v_simbolos[i];
      v_n := v_n - v_valores[i];
    end loop;
  end loop;
  return v_r;
end $$;
revoke all on function privado.romano(integer) from public;

create function privado.marcador_lista(p_tipo text, p_n integer) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo
    when 'a' then chr(96 + ((p_n - 1) % 26) + 1) || ')'
    when 'A' then chr(64 + ((p_n - 1) % 26) + 1) || ')'
    when 'i' then lower(privado.romano(p_n)) || ' -'
    when 'I' then privado.romano(p_n) || ' -'
    else p_n::text || '.'
  end
$$;
revoke all on function privado.marcador_lista(text, integer) from public;

-- Espaços nas pontas: só espaço, tab, quebra de linha, retorno, avanço de página e tab vertical
-- (a mesma lista do aplicativo).
create function privado.aparar(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(p, E' \t\n\r\f' || chr(11))
$$;
revoke all on function privado.aparar(text) from public;

create function privado.texto_blocos(n jsonb, p_prefixo text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_linhas text[] := array[]::text[];
  v_item jsonb;
  v_i bigint;
  v_filho jsonb;
  v_j bigint;
  v_marca text;
  v_linha jsonb;
  v_celulas text[];
begin
  case n ->> 'type'
    when 'paragraph', 'heading' then
      return array[p_prefixo || privado.texto_inline(n)];
    when 'bulletList', 'orderedList' then
      for v_item, v_i in select * from jsonb_array_elements(coalesce(n -> 'content', '[]')) with ordinality loop
        v_marca := case when n ->> 'type' = 'bulletList' then '•'
                        else privado.marcador_lista(coalesce(n -> 'attrs' ->> 'type', '1'),
                                                    coalesce((n -> 'attrs' ->> 'start')::integer, 1) + v_i::integer - 1) end;
        for v_filho, v_j in select * from jsonb_array_elements(coalesce(v_item -> 'content', '[]')) with ordinality loop
          v_linhas := v_linhas || privado.texto_blocos(v_filho,
            case when v_j = 1 then p_prefixo || v_marca || ' ' else p_prefixo || '   ' end);
        end loop;
      end loop;
    when 'table' then
      for v_linha in select * from jsonb_array_elements(coalesce(n -> 'content', '[]')) loop
        select coalesce(array_agg(privado.aparar(coalesce((
                 select string_agg(privado.texto_inline(b), ' ' order by bo)
                   from jsonb_array_elements(coalesce(c -> 'content', '[]')) with ordinality as y(b, bo)), '')) order by co), array[]::text[])
          into v_celulas
          from jsonb_array_elements(coalesce(v_linha -> 'content', '[]')) with ordinality as x(c, co);
        if exists (select 1 from unnest(v_celulas) t where t <> '') then
          v_linhas := v_linhas || (p_prefixo || array_to_string(v_celulas, ' | '));
        end if;
      end loop;
    when 'horizontalRule' then
      return array['—'];
    else
      for v_filho in select * from jsonb_array_elements(coalesce(n -> 'content', '[]')) loop
        v_linhas := v_linhas || privado.texto_blocos(v_filho, p_prefixo);
      end loop;
  end case;
  return v_linhas;
end $$;
revoke all on function privado.texto_blocos(jsonb, text) from public;

create function privado.texto_do_conteudo(p_conteudo jsonb) returns text
language sql immutable set search_path = '' as $$
  select privado.aparar(regexp_replace(array_to_string(privado.texto_blocos(p_conteudo, ''), E'\n'), E'\n{3,}', E'\n\n', 'g'))
$$;
revoke all on function privado.texto_do_conteudo(jsonb) from public;

alter table public.rascunho add column conteudo jsonb check (privado.conteudo_valido(conteudo));
alter table public.documento add column conteudo jsonb check (privado.conteudo_valido(conteudo));
-- Código da última gravação feita pelo editor (reauditoria, I2/I3): o editor gera um código por
-- tentativa e, depois de uma queda de conexão, manda os códigos das tentativas sem resposta. Some
-- em qualquer outra gravação da minuta (trigger abaixo).
alter table public.rascunho add column operacao uuid;
-- Um documento, um conteúdo (B1): com formatação, o texto simples é exatamente o derivado dela.
-- Vale para qualquer caminho de gravação, inclusive chamadas diretas ao banco.
alter table public.rascunho add constraint rascunho_texto_da_formatacao
  check (conteudo is null or texto = privado.texto_do_conteudo(conteudo));
alter table public.documento add constraint documento_texto_da_formatacao
  check (conteudo is null or texto = privado.texto_do_conteudo(conteudo));
comment on column public.rascunho.conteudo is
  'Formatação da minuta (editor). Nulo: só texto. Some quando o texto é salvo sem o editor.';
comment on column public.documento.conteudo is
  'Formatação do documento (editor), copiada da minuta ao finalizar. Nulo: só texto.';

-- Minuta salva sem o editor (caixa de texto): se o texto é o mesmo da formatação (só as quebras
-- de linha do navegador mudam), a formatação fica e o texto volta ao derivado dela; se o texto
-- mudou, a formatação antiga não vale mais.
create function privado.rascunho_formatacao_coerente() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.versao is distinct from old.versao and new.operacao is not distinct from old.operacao then
    new.operacao := null;
  end if;
  if new.conteudo is not null then
    if replace(new.texto, E'\r\n', E'\n') = privado.texto_do_conteudo(new.conteudo) then
      new.texto := privado.texto_do_conteudo(new.conteudo);
    elsif new.conteudo is not distinct from old.conteudo then
      new.conteudo := null;
    end if;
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
    -- Com formatação, o documento guarda o texto derivado dela (mesmo conteúdo, quebras de linha \n).
    if new.conteudo is not null then
      new.texto := privado.texto_do_conteudo(new.conteudo);
    end if;
  end if;
  return new;
end $$;
revoke all on function privado.documento_herda_formatacao() from public;
create trigger herda_formatacao before insert on public.documento
  for each row execute function privado.documento_herda_formatacao();

-- Salvar a minuta pelo editor: as mesmas regras de salvar_rascunho (competência, processo aberto,
-- identidade e versão da minuta), e a formatação junto. O texto simples é derivado da formatação
-- aqui (B1): quem chama não manda texto. Devolve id, versão e o texto gravado.
-- Conexão que caiu depois de gravar (I5): repetir a mesma gravação, da mesma pessoa e com a mesma
-- formatação que já está na minuta, devolve a minuta como está, sem acusar alteração de outra
-- pessoa. Se a pessoa continuou escrevendo antes de tentar de novo (uma ou mais quedas), o editor
-- manda os códigos das tentativas sem resposta (p_pendentes): quando a última gravação da minuta
-- foi uma delas, da mesma pessoa, ela vira a base e a edição mais recente é gravada por cima.
-- Qualquer outra diferença de versão continua recusada (minuta_alterada): nunca por cima do
-- trabalho de outra pessoa nem de outra aba.
create function public.salvar_minuta_formatada(
  p_perfil uuid, p_processo uuid, p_tipo public.documento_tipo, p_conteudo jsonb,
  p_rascunho uuid default null, p_versao integer default null, p_modelo_versao uuid default null,
  p_operacao uuid default null, p_pendentes uuid[] default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_texto text;
  v_atual public.rascunho;
  v_r jsonb;
  v_rascunho uuid := p_rascunho;
  v_versao integer := p_versao;
begin
  -- Quem age vem primeiro (entidade suspensa recusa antes de olhar o conteúdo, como as demais).
  v_perfil := privado.perfil_atuante(p_perfil);
  if p_conteudo is null or not privado.conteudo_valido(p_conteudo) then
    raise exception 'Formatação do documento inválida' using errcode = 'check_violation', hint = 'conteudo_invalido';
  end if;
  v_texto := privado.texto_do_conteudo(p_conteudo);
  if char_length(v_texto) > 100000 then
    raise exception 'O documento passou do tamanho máximo' using errcode = 'check_violation', hint = 'documento_grande';
  end if;
  select * into v_atual from public.rascunho r
   where r.processo_id = p_processo and r.area_id = v_perfil.area_id and r.tipo = p_tipo;
  if v_atual.id is not null and (v_atual.id is distinct from p_rascunho or v_atual.versao is distinct from p_versao)
     and v_atual.conteudo = p_conteudo and v_atual.atualizado_por = v_perfil.user_id then
    -- Confere competência e processo aberto como numa gravação normal, sem mudar nada.
    perform privado.processo_para_agir(v_perfil, p_processo);
    if (privado.linha_aberta(p_processo, v_perfil.area_id)).processo_id is null then
      raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
    end if;
    return jsonb_build_object('id', v_atual.id, 'versao', v_atual.versao, 'texto', v_atual.texto);
  end if;
  if v_atual.id is not null and (v_atual.id is distinct from p_rascunho or v_atual.versao is distinct from p_versao)
     and v_atual.operacao is not null and coalesce(cardinality(p_pendentes), 0) between 1 and 100
     and v_atual.operacao = any(p_pendentes) and v_atual.atualizado_por = v_perfil.user_id then
    v_rascunho := v_atual.id;
    v_versao := v_atual.versao;
  end if;
  v_r := public.salvar_rascunho(p_perfil, p_processo, p_tipo, v_texto, v_rascunho, v_versao, p_modelo_versao);
  update public.rascunho set conteudo = p_conteudo, texto = v_texto, operacao = p_operacao where id = (v_r ->> 'id')::uuid;
  return v_r || jsonb_build_object('texto', v_texto);
end $$;
revoke all on function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, jsonb, uuid, integer, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, jsonb, uuid, integer, uuid, uuid, uuid[]) to authenticated;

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
