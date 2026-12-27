-- Documentos (docs/PLANO-documentos.md, com as decisões P1–P5 do Rafael):
-- * ofício novo (não só resposta), escrito por qualquer área;
-- * várias minutas por área, cada uma com Assunto e Para (setor do ente ou áreas);
-- * situações Minuta → Aguardando assinatura → Assinado → Enviado;
-- * assinatura com a senha de novo (sessão com senha de até 5 minutos), por mim, por outra pessoa
--   ou por um bloco, que libera o envio só quando todos assinam (P1); o ofício leva a assinatura da
--   diretoria (P2); a leitura da minuta abre só para quem foi escolhido, com registro de acesso;
-- * enviar só assinado; enviar e concluir o processo passam a ser atos separados;
-- * numeração 1. / 1.1. / 1.1.1. também no texto derivado; alinhamento de parágrafo.
-- Nada é apagado: cancelar a assinatura guarda o que foi assinado.

alter type public.documento_tipo add value if not exists 'oficio';
alter type public.acao_andamento add value if not exists 'assinatura_pedida';
alter type public.acao_andamento add value if not exists 'minuta_assinada';
alter type public.acao_andamento add value if not exists 'assinatura_cancelada';
alter type public.acao_andamento add value if not exists 'oficio_enviado';
alter type public.acao_andamento add value if not exists 'processo_concluido';

-- ------------------------------------------------------------------ conteúdo: alinhamento e 1.1.

-- Alinhamento (textAlign) em parágrafo e seção; o editor manda null quando não há alinhamento.
create or replace function privado.alinhamento_valido(v_attrs jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select not (v_attrs ? 'textAlign')
      or jsonb_typeof(v_attrs -> 'textAlign') = 'null'
      or (jsonb_typeof(v_attrs -> 'textAlign') = 'string' and v_attrs ->> 'textAlign' in ('left', 'center', 'right', 'justify'))
$$;
revoke all on function privado.alinhamento_valido(jsonb) from public;

create or replace function privado.no_valido(n jsonb, p_pai text, p_profundidade integer) returns boolean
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
  if p_profundidade > 40 or jsonb_typeof(n) is distinct from 'object' or jsonb_typeof(n -> 'type') is distinct from 'string' then
    return false;
  end if;
  v_tipo := n ->> 'type';
  if exists (select 1 from jsonb_object_keys(n) k where k not in ('type', 'content', 'marks', 'attrs', 'text')) then
    return false;
  end if;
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
  if v_tipo = 'text' then
    return jsonb_typeof(n -> 'text') is not distinct from 'string' and coalesce(n ->> 'text', '') <> ''
       and not n ? 'content' and not n ? 'attrs';
  end if;
  if n ? 'text' then
    return false;
  end if;
  v_attrs := coalesce(n -> 'attrs', '{}'::jsonb);
  if jsonb_typeof(v_attrs) is distinct from 'object' then return false; end if;
  if v_tipo = 'heading' then
    if exists (select 1 from jsonb_object_keys(v_attrs) k where k not in ('level', 'textAlign'))
       or coalesce(v_attrs -> 'level', 'null'::jsonb) not in ('2'::jsonb, '3'::jsonb)
       or not privado.alinhamento_valido(v_attrs) then
      return false;
    end if;
  elsif v_tipo = 'paragraph' then
    if exists (select 1 from jsonb_object_keys(v_attrs) k where k <> 'textAlign') or not privado.alinhamento_valido(v_attrs) then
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

-- Texto derivado com a numeração da folha: lista numerada (1.) dentro de um item de outra lista
-- numerada continua a numeração do item (1.1., 1.1.1.). p_numeracao é o número do item pai.
create function privado.texto_blocos_n(n jsonb, p_prefixo text, p_numeracao text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_linhas text[] := array[]::text[];
  v_item jsonb;
  v_i bigint;
  v_filho jsonb;
  v_j bigint;
  v_marca text;
  v_tipo text;
  v_linha jsonb;
  v_celulas text[];
  v_decimal boolean;
  v_numero text;
begin
  case n ->> 'type'
    when 'paragraph', 'heading' then
      return array[p_prefixo || privado.texto_inline(n)];
    when 'bulletList', 'orderedList' then
      v_tipo := coalesce(n -> 'attrs' ->> 'type', '1');
      v_decimal := n ->> 'type' = 'orderedList' and v_tipo = '1';
      for v_item, v_i in select * from jsonb_array_elements(coalesce(n -> 'content', '[]')) with ordinality loop
        v_numero := null;
        if n ->> 'type' = 'bulletList' then
          v_marca := '•';
        elsif v_decimal then
          v_numero := p_numeracao || (coalesce((n -> 'attrs' ->> 'start')::integer, 1) + v_i::integer - 1)::text || '.';
          v_marca := v_numero;
        else
          v_marca := privado.marcador_lista(v_tipo, coalesce((n -> 'attrs' ->> 'start')::integer, 1) + v_i::integer - 1);
        end if;
        for v_filho, v_j in select * from jsonb_array_elements(coalesce(v_item -> 'content', '[]')) with ordinality loop
          v_linhas := v_linhas || privado.texto_blocos_n(v_filho,
            case when v_j = 1 then p_prefixo || v_marca || ' ' else p_prefixo || '   ' end,
            coalesce(v_numero, ''));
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
        v_linhas := v_linhas || privado.texto_blocos_n(v_filho, p_prefixo, '');
      end loop;
  end case;
  return v_linhas;
end $$;
revoke all on function privado.texto_blocos_n(jsonb, text, text) from public;

create or replace function privado.texto_blocos(n jsonb, p_prefixo text) returns text[]
language sql immutable set search_path = '' as $$
  select privado.texto_blocos_n(n, p_prefixo, '')
$$;

-- Despacho passa a ter número (Despacho nº 001/2027), na mesma sequência por entidade e ano.
alter table privado.sequencia drop constraint sequencia_tipo_check;
alter table privado.sequencia add constraint sequencia_tipo_check check (tipo in ('processo', 'oficio_resposta', 'despacho'));

-- ------------------------------------------------------------------ minutas

alter table public.rascunho drop constraint rascunho_processo_id_area_id_tipo_key;
alter table public.rascunho drop constraint rascunho_tipo_check;
alter table public.rascunho add constraint rascunho_tipo_check
  check (tipo::text in ('despacho', 'oficio_resposta', 'oficio'));
alter table public.rascunho
  add column assunto text check (assunto is null or char_length(btrim(assunto)) between 1 and 200),
  add column para_setor_id uuid references public.ente_setor (id),
  add column para_areas uuid[] check (para_areas is null or cardinality(para_areas) between 1 and 20),
  add column situacao text not null default 'minuta' check (situacao in ('minuta', 'aguardando_assinatura', 'assinado')),
  -- Desempate da ordem de criação (mesma transação = mesmo criado_em), como em documento/andamento.
  add column ordem bigint generated always as identity;
create index rascunho_processo_area on public.rascunho (processo_id, area_id);
comment on column public.rascunho.situacao is
  'Minuta (edita), Aguardando assinatura ou Assinado (não edita; cancelar a assinatura volta a Minuta). Enviada, vira documento.';

-- Assinaturas: pedidas, feitas ou canceladas. Ficam mesmo depois do envio (com o documento) e
-- guardam o conteúdo assinado, para nada se perder quando a assinatura é cancelada.
create table public.assinatura (
  id uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references public.entidade (id),
  processo_id uuid not null,
  rascunho_id uuid references public.rascunho (id) on delete set null,
  documento_id uuid,
  perfil_id uuid not null references public.perfil (id),
  user_id uuid not null references auth.users (id),
  nome text not null,
  rotulo text not null,
  area_id uuid,
  pedida_por uuid references auth.users (id),
  pedida_em timestamptz not null default now(),
  assinada_em timestamptz,
  cancelada_em timestamptz,
  versao_assinada integer,
  conteudo_assinado jsonb,
  texto_assinado text,
  foreign key (processo_id, entidade_id) references public.processo (id, entidade_id),
  foreign key (documento_id, entidade_id) references public.documento (id, entidade_id)
);
create index assinatura_rascunho on public.assinatura (rascunho_id) where rascunho_id is not null;
create index assinatura_perfil_pendente on public.assinatura (perfil_id) where assinada_em is null and cancelada_em is null;
create index assinatura_documento on public.assinatura (documento_id) where documento_id is not null;
alter table public.assinatura enable row level security;
-- Quem vê o processo vê quem assinou (nome e cargo; o conteúdo só por função).
create policy assinatura_ler on public.assinatura for select to authenticated
  using (exists (select 1 from public.processo p where p.id = assinatura.processo_id));
revoke all on public.assinatura from anon, authenticated;
grant select (id, entidade_id, processo_id, rascunho_id, documento_id, perfil_id, nome, rotulo, area_id, pedida_em, assinada_em, cancelada_em)
  on public.assinatura to authenticated;
select privado.auditar_em_teste('public.assinatura');
create trigger assinatura_sem_apagar before delete on public.assinatura
  for each row execute function privado.impede_alteracao();
create trigger assinatura_entidade_fixa before update on public.assinatura
  for each row execute function privado.impede_troca_de_entidade();

-- Leitura da minuta por quem foi chamado a assinar (é regra de acesso nova: fica registrada).
create table public.acesso_minuta (
  id uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references public.entidade (id),
  rascunho_id uuid references public.rascunho (id) on delete set null,
  assinatura_id uuid not null references public.assinatura (id),
  user_id uuid not null references auth.users (id),
  criado_em timestamptz not null default now()
);
alter table public.acesso_minuta enable row level security;
revoke all on public.acesso_minuta from anon, authenticated;
select privado.auditar_em_teste('public.acesso_minuta');
create trigger acesso_minuta_sem_apagar before delete on public.acesso_minuta
  for each row execute function privado.impede_alteracao();

-- Senha digitada há pouco: a sessão desta chamada foi aberta com senha há até 5 minutos. O app
-- abre essa sessão só para assinar (pedindo a senha de novo) e a encerra em seguida.
create function privado.senha_recente() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((
    select max((a ->> 'timestamp')::bigint)
      from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
     where a ->> 'method' = 'password' and (a ->> 'timestamp') ~ '^[0-9]{1,12}$'
  ) >= extract(epoch from now())::bigint - 300, false)
$$;
revoke all on function privado.senha_recente() from public;

-- Minuta da área para alterar: por id, na área e no processo, na versão vista e ainda Minuta.
-- Sem id, não há minuta a conferir (agora uma área tem várias minutas do mesmo tipo).
create or replace function privado.conferir_minuta(p_processo uuid, p_area uuid, p_tipo public.documento_tipo, p_rascunho uuid, p_versao integer)
returns public.rascunho
language plpgsql security definer set search_path = '' as $$
declare
  v public.rascunho;
begin
  if p_rascunho is null then
    return v;
  end if;
  select * into v from public.rascunho
  where id = p_rascunho and processo_id = p_processo and area_id = p_area and tipo = p_tipo
  for update;
  if v.id is null or v.versao is distinct from p_versao then
    raise exception 'A minuta foi alterada ou excluída por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  if v.situacao <> 'minuta' then
    raise exception 'A minuta está em assinatura: cancele a assinatura para editar' using errcode = 'check_violation', hint = 'minuta_em_assinatura';
  end if;
  return v;
end $$;

-- Salvar a minuta: qualquer área escreve ofício (P2); o ofício de resposta continua da diretoria.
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
  if p_tipo::text not in ('despacho', 'oficio_resposta', 'oficio') then
    raise exception 'Tipo de rascunho inválido' using errcode = 'check_violation', hint = 'tipo_invalido';
  end if;
  if p_tipo = 'oficio_resposta' and v_perfil.area_id is distinct from privado.caixa_que_responde(v_proc.id) then
    raise exception 'Só a diretoria da unidade responde ao órgão (ou a caixa máxima, enquanto a diretoria estiver sem pessoas habilitadas)'
      using errcode = 'insufficient_privilege', hint = 'so_diretoria_responde';
  end if;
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
            privado.versao_de_modelo_usavel(v_perfil, p_modelo_versao, case when p_tipo = 'oficio' then 'oficio_resposta'::public.documento_tipo else p_tipo end))
    returning id, versao into v_id, v_versao;
  else
    update public.rascunho
    set texto = btrim(p_texto), autor_nome = v_perfil.nome_exibicao, atualizado_por = v_perfil.user_id,
        atualizado_em = now(), versao = versao + 1,
        modelo_versao_id = coalesce(privado.versao_de_modelo_usavel(v_perfil, p_modelo_versao,
          case when p_tipo = 'oficio' then 'oficio_resposta'::public.documento_tipo else p_tipo end), modelo_versao_id)
    where id = v_atual.id
    returning id, versao into v_id, v_versao;
  end if;
  return jsonb_build_object('id', v_id, 'versao', v_versao);
end $$;

-- Assunto e Para da minuta, conferidos: o setor é do ente da unidade do processo; as áreas são da
-- entidade e estão ativas (as regras de destino valem de novo no envio).
create function privado.gravar_dados_minuta(p_rascunho uuid, p_assunto text, p_para_setor uuid, p_para_areas uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.rascunho;
  v_ente uuid;
begin
  select * into v from public.rascunho where id = p_rascunho;
  if char_length(btrim(coalesce(p_assunto, ''))) > 200 then
    raise exception 'Assunto com até 200 caracteres' using errcode = 'check_violation', hint = 'assunto_grande';
  end if;
  if p_para_setor is not null then
    if v.tipo = 'despacho' then
      raise exception 'Despacho vai para áreas, não para o ente' using errcode = 'check_violation', hint = 'destino_invalido';
    end if;
    select u.ente_id into v_ente from public.processo p join public.unidade u on u.id = p.unidade_id where p.id = v.processo_id;
    if not exists (select 1 from public.ente_setor s where s.id = p_para_setor and s.ente_id = v_ente and s.ativo) then
      raise exception 'Setor fora do ente da unidade' using errcode = 'check_violation', hint = 'destino_invalido';
    end if;
  end if;
  if p_para_areas is not null and cardinality(p_para_areas) > 0 then
    if v.tipo <> 'despacho' then
      raise exception 'Ofício vai para o ente, não para áreas' using errcode = 'check_violation', hint = 'destino_invalido';
    end if;
    if cardinality(p_para_areas) > 20 or exists (
      select 1 from unnest(p_para_areas) x
       where not exists (select 1 from public.area a where a.id = x and a.entidade_id = v.entidade_id and a.ativa)) then
      raise exception 'Área de destino inválida' using errcode = 'check_violation', hint = 'destino_invalido';
    end if;
  end if;
  update public.rascunho
     set assunto = nullif(btrim(coalesce(p_assunto, '')), ''),
         para_setor_id = p_para_setor,
         para_areas = case when coalesce(cardinality(p_para_areas), 0) = 0 then null
                           else (select array_agg(distinct x) from unnest(p_para_areas) x) end
   where id = p_rascunho;
end $$;
revoke all on function privado.gravar_dados_minuta(uuid, text, uuid, uuid[]) from public;

drop function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, jsonb, uuid, integer, uuid, uuid, uuid[]);
create function public.salvar_minuta_formatada(
  p_perfil uuid, p_processo uuid, p_tipo public.documento_tipo, p_conteudo jsonb,
  p_rascunho uuid default null, p_versao integer default null, p_modelo_versao uuid default null,
  p_operacao uuid default null, p_pendentes uuid[] default null,
  p_com_dados boolean default false, p_assunto text default null, p_para_setor uuid default null, p_para_areas uuid[] default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_texto text;
  v_atual public.rascunho;
  v_r jsonb;
  v_rascunho uuid := p_rascunho;
  v_versao integer := p_versao;
  v_id uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if p_conteudo is null or not privado.conteudo_valido(p_conteudo) then
    raise exception 'Formatação do documento inválida' using errcode = 'check_violation', hint = 'conteudo_invalido';
  end if;
  v_texto := privado.texto_do_conteudo(p_conteudo);
  if char_length(v_texto) > 100000 then
    raise exception 'O documento passou do tamanho máximo' using errcode = 'check_violation', hint = 'documento_grande';
  end if;
  -- A minuta desta tentativa: a indicada, ou (primeira gravação cuja resposta se perdeu) a que
  -- esta pessoa criou numa tentativa pendente, para não criar outra igual.
  if p_rascunho is not null then
    select * into v_atual from public.rascunho r
     where r.id = p_rascunho and r.processo_id = p_processo and r.area_id = v_perfil.area_id and r.tipo = p_tipo;
  elsif coalesce(cardinality(p_pendentes), 0) between 1 and 100 then
    select * into v_atual from public.rascunho r
     where r.processo_id = p_processo and r.area_id = v_perfil.area_id and r.tipo = p_tipo
       and r.operacao = any(p_pendentes) and r.atualizado_por = v_perfil.user_id
     order by r.atualizado_em desc limit 1;
  end if;
  if v_atual.id is not null and (v_atual.id is distinct from p_rascunho or v_atual.versao is distinct from p_versao)
     and v_atual.conteudo = p_conteudo and v_atual.atualizado_por = v_perfil.user_id then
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
  v_id := (v_r ->> 'id')::uuid;
  update public.rascunho set conteudo = p_conteudo, texto = v_texto, operacao = p_operacao where id = v_id;
  if p_com_dados then
    perform privado.gravar_dados_minuta(v_id, p_assunto, p_para_setor, p_para_areas);
  end if;
  return v_r || jsonb_build_object('texto', v_texto);
end $$;
revoke all on function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, jsonb, uuid, integer, uuid, uuid, uuid[], boolean, text, uuid, uuid[]) from public, anon;
grant execute on function public.salvar_minuta_formatada(uuid, uuid, public.documento_tipo, jsonb, uuid, integer, uuid, uuid, uuid[], boolean, text, uuid, uuid[]) to authenticated;

-- Assinaturas de uma minuta, para a tela (nome, cargo, quando).
create function privado.assinaturas_da_minuta(p_rascunho uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('perfil_id', a.perfil_id, 'nome', a.nome, 'rotulo', a.rotulo,
           'assinada_em', a.assinada_em) order by a.pedida_em, a.nome), '[]'::jsonb)
    from public.assinatura a
   where a.rascunho_id = p_rascunho and a.cancelada_em is null
$$;
revoke all on function privado.assinaturas_da_minuta(uuid) from public;

drop function public.minutas(uuid, uuid);
create function public.minutas(p_perfil uuid, p_processo uuid)
returns table (id uuid, tipo public.documento_tipo, texto text, autor_nome text, atualizado_em timestamptz, versao integer,
               conteudo jsonb, assunto text, para_setor_id uuid, para_setor text, para_areas uuid[], situacao text,
               assinaturas jsonb, criado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if v_perfil.area_id is null then
    return;
  end if;
  return query
    select r.id, r.tipo, r.texto, r.autor_nome, r.atualizado_em, r.versao, r.conteudo, r.assunto,
           r.para_setor_id, (select s.sigla || ' · ' || s.nome from public.ente_setor s where s.id = r.para_setor_id),
           r.para_areas, r.situacao, privado.assinaturas_da_minuta(r.id), r.criado_em
    from public.rascunho r
    join public.processo p on p.id = r.processo_id
    where r.processo_id = p_processo and r.area_id = v_perfil.area_id
      and privado.perfil_ve_processo(v_perfil.id, p.entidade_id, p.unidade_id, p.id)
    order by r.criado_em, r.ordem;
end $$;
revoke all on function public.minutas(uuid, uuid) from public, anon;
grant execute on function public.minutas(uuid, uuid) to authenticated;

-- A minuta da minha área, na versão vista, para agir sobre ela (assinatura e envio).
create function privado.minuta_da_area(p_perfil public.perfil, p_rascunho uuid, p_versao integer) returns public.rascunho
language plpgsql security definer set search_path = '' as $$
declare
  v public.rascunho;
begin
  select * into v from public.rascunho where id = p_rascunho for update;
  if v.id is null or v.area_id is distinct from p_perfil.area_id then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v.versao is distinct from p_versao then
    raise exception 'A minuta foi alterada por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  perform privado.processo_para_agir(p_perfil, v.processo_id);
  if (privado.linha_aberta(v.processo_id, p_perfil.area_id)).processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  return v;
end $$;
revoke all on function privado.minuta_da_area(public.perfil, uuid, integer) from public;

-- Antes de assinar: Assunto e Para preenchidos (a tela mostra o que falta).
create function privado.exige_dados_para_assinar(v public.rascunho) returns void
language plpgsql stable set search_path = '' as $$
begin
  if v.assunto is null then
    raise exception 'Falta o Assunto' using errcode = 'check_violation', hint = 'falta_assunto';
  end if;
  if v.tipo = 'despacho' and v.para_areas is null then
    raise exception 'Falta o Para (áreas)' using errcode = 'check_violation', hint = 'falta_para';
  end if;
  if v.tipo <> 'despacho' and v.para_setor_id is null then
    raise exception 'Falta o Para (setor do ente)' using errcode = 'check_violation', hint = 'falta_para';
  end if;
end $$;
revoke all on function privado.exige_dados_para_assinar(public.rascunho) from public;

-- Pessoas que podem ser chamadas a assinar: perfis vigentes da mesma entidade, com área.
create function public.pessoas_para_assinar(p_perfil uuid)
returns table (perfil_id uuid, nome text, caminho text, mesma_area boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  return query
    select p.id, p.nome_exibicao, a.caminho, p.area_id = v_perfil.area_id
      from public.perfil p
      join public.vw_area a on a.id = p.area_id
     where p.entidade_id = v_perfil.entidade_id and p.area_id is not null
       and privado.perfil_vigente(p, 'operacao')
     order by (p.area_id = v_perfil.area_id) desc, p.nome_exibicao, a.caminho;
end $$;
revoke all on function public.pessoas_para_assinar(uuid) from public, anon;
grant execute on function public.pessoas_para_assinar(uuid) to authenticated;

-- Pedir a assinatura de outra pessoa ou de um bloco (até 10). A minuta fica Aguardando assinatura
-- e não se edita; a leitura abre só para os escolhidos (minuta_para_assinar).
create function public.pedir_assinaturas(p_perfil uuid, p_rascunho uuid, p_versao integer, p_perfis uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_alvo public.perfil;
  v_nomes text[] := array[]::text[];
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v := privado.minuta_da_area(v_perfil, p_rascunho, p_versao);
  if v.situacao <> 'minuta' then
    raise exception 'A minuta já está em assinatura' using errcode = 'check_violation', hint = 'minuta_em_assinatura';
  end if;
  perform privado.exige_dados_para_assinar(v);
  if coalesce(cardinality(p_perfis), 0) not between 1 and 10
     or (select count(distinct x) from unnest(p_perfis) x) <> cardinality(p_perfis) then
    raise exception 'Escolha de 1 a 10 pessoas' using errcode = 'check_violation', hint = 'lista_invalida';
  end if;
  for v_alvo in select * from public.perfil p where p.id = any(p_perfis) order by p.nome_exibicao loop
    if v_alvo.entidade_id <> v.entidade_id or v_alvo.area_id is null or not privado.perfil_vigente(v_alvo, 'operacao') then
      raise exception 'Pessoa indisponível para assinar' using errcode = 'check_violation', hint = 'pessoa_indisponivel';
    end if;
    insert into public.assinatura (entidade_id, processo_id, rascunho_id, perfil_id, user_id, nome, rotulo, area_id, pedida_por)
    values (v.entidade_id, v.processo_id, v.id, v_alvo.id, v_alvo.user_id, v_alvo.nome_exibicao,
            privado.rotulo_perfil(v_alvo), v_alvo.area_id, v_perfil.user_id);
    v_nomes := v_nomes || v_alvo.nome_exibicao;
  end loop;
  if cardinality(v_nomes) <> cardinality(p_perfis) then
    raise exception 'Pessoa indisponível para assinar' using errcode = 'check_violation', hint = 'pessoa_indisponivel';
  end if;
  update public.rascunho set situacao = 'aguardando_assinatura', versao = versao + 1 where id = v.id;
  perform privado.registrar_andamento(v_perfil, v.processo_id, 'assinatura_pedida',
    jsonb_build_object('tipo', v.tipo, 'pessoas', to_jsonb(v_nomes)));
end $$;
revoke all on function public.pedir_assinaturas(uuid, uuid, integer, uuid[]) from public, anon;
grant execute on function public.pedir_assinaturas(uuid, uuid, integer, uuid[]) to authenticated;

-- Assinar: com a senha digitada há pouco (sessão aberta com senha há até 5 minutos).
-- Minuta da minha área: "Eu assino agora". Aguardando: assina quem foi chamado.
create function public.assinar_minuta(p_perfil uuid, p_rascunho uuid, p_versao integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_assinatura uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  if not privado.senha_recente() then
    raise exception 'Confirme a senha para assinar' using errcode = 'insufficient_privilege', hint = 'senha_necessaria';
  end if;
  select * into v from public.rascunho where id = p_rascunho for update;
  if v.id is null then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v.situacao = 'minuta' then
    v := privado.minuta_da_area(v_perfil, p_rascunho, p_versao);
    perform privado.exige_dados_para_assinar(v);
    insert into public.assinatura (entidade_id, processo_id, rascunho_id, perfil_id, user_id, nome, rotulo, area_id, pedida_por,
                                   assinada_em, versao_assinada, conteudo_assinado, texto_assinado)
    values (v.entidade_id, v.processo_id, v.id, v_perfil.id, v_perfil.user_id, v_perfil.nome_exibicao,
            privado.rotulo_perfil(v_perfil), v_perfil.area_id, v_perfil.user_id, now(), v.versao, v.conteudo, v.texto);
  elsif v.situacao = 'aguardando_assinatura' then
    if v.versao is distinct from p_versao then
      raise exception 'A minuta mudou' using errcode = 'check_violation', hint = 'minuta_alterada';
    end if;
    select a.id into v_assinatura from public.assinatura a
     where a.rascunho_id = v.id and a.perfil_id = v_perfil.id and a.assinada_em is null and a.cancelada_em is null
     for update;
    if v_assinatura is null then
      raise exception 'Sua assinatura não foi pedida' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
    end if;
    update public.assinatura set assinada_em = now(), versao_assinada = v.versao, conteudo_assinado = v.conteudo, texto_assinado = v.texto
     where id = v_assinatura;
  else
    raise exception 'A minuta já está assinada' using errcode = 'check_violation', hint = 'ja_assinada';
  end if;
  -- Bloco: libera o envio só quando todos assinam (P1).
  if not exists (select 1 from public.assinatura a where a.rascunho_id = v.id and a.assinada_em is null and a.cancelada_em is null) then
    update public.rascunho set situacao = 'assinado', versao = versao + 1 where id = v.id;
  end if;
  perform privado.registrar_andamento(v_perfil, v.processo_id, 'minuta_assinada', jsonb_build_object('tipo', v.tipo));
  return jsonb_build_object('situacao', (select r.situacao from public.rascunho r where r.id = v.id),
                            'versao', (select r.versao from public.rascunho r where r.id = v.id));
end $$;
revoke all on function public.assinar_minuta(uuid, uuid, integer) from public, anon;
grant execute on function public.assinar_minuta(uuid, uuid, integer) to authenticated;

-- Cancelar o pedido ou a assinatura para editar: volta a Minuta; as assinaturas ficam guardadas.
-- Devolve a versão nova, para o editor continuar na mesma minuta sem recarregar.
create function public.cancelar_assinatura(p_perfil uuid, p_rascunho uuid, p_versao integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_versao integer;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v := privado.minuta_da_area(v_perfil, p_rascunho, p_versao);
  if v.situacao = 'minuta' then
    raise exception 'A minuta não está em assinatura' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  update public.assinatura set cancelada_em = now() where rascunho_id = v.id and cancelada_em is null;
  update public.rascunho set situacao = 'minuta', versao = versao + 1 where id = v.id returning versao into v_versao;
  perform privado.registrar_andamento(v_perfil, v.processo_id, 'assinatura_cancelada', jsonb_build_object('tipo', v.tipo));
  return v_versao;
end $$;
revoke all on function public.cancelar_assinatura(uuid, uuid, integer) from public, anon;
grant execute on function public.cancelar_assinatura(uuid, uuid, integer) to authenticated;

-- Assinaturas pedidas a mim (de qualquer área da entidade).
create function public.assinaturas_pendentes(p_perfil uuid)
returns table (rascunho_id uuid, processo_id uuid, numero text, tipo public.documento_tipo, assunto text,
               pedida_em timestamptz, pedida_por text, area text, versao integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  return query
    select r.id, r.processo_id, coalesce(p.numero_ente, p.nup), r.tipo, r.assunto, a.pedida_em,
           (select pp.nome_exibicao from public.perfil pp where pp.user_id = a.pedida_por and pp.entidade_id = a.entidade_id limit 1),
           (select va.caminho from public.vw_area va where va.id = r.area_id), r.versao
      from public.assinatura a
      join public.rascunho r on r.id = a.rascunho_id
      join public.processo p on p.id = r.processo_id
     where a.perfil_id = v_perfil.id and a.assinada_em is null and a.cancelada_em is null
       and r.situacao = 'aguardando_assinatura'
     order by a.pedida_em;
end $$;
revoke all on function public.assinaturas_pendentes(uuid) from public, anon;
grant execute on function public.assinaturas_pendentes(uuid) to authenticated;

-- Ler a minuta para assinar: só quem foi chamado, e cada leitura fica registrada.
create function public.minuta_para_assinar(p_perfil uuid, p_rascunho uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_assinatura uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v from public.rascunho where id = p_rascunho;
  select a.id into v_assinatura from public.assinatura a
   where a.rascunho_id = v.id and a.perfil_id = v_perfil.id and a.cancelada_em is null
   order by a.pedida_em desc limit 1;
  if v.id is null or v_assinatura is null then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  insert into public.acesso_minuta (entidade_id, rascunho_id, assinatura_id, user_id)
  values (v.entidade_id, v.id, v_assinatura, v_perfil.user_id);
  return jsonb_build_object(
    'id', v.id, 'tipo', v.tipo, 'assunto', v.assunto, 'texto', v.texto, 'conteudo', v.conteudo,
    'versao', v.versao, 'situacao', v.situacao, 'autor_nome', v.autor_nome,
    'area', (select va.caminho from public.vw_area va where va.id = v.area_id),
    'para', coalesce((select s.sigla || ' · ' || s.nome from public.ente_setor s where s.id = v.para_setor_id),
                     (select string_agg(va.caminho, ', ' order by va.caminho) from public.vw_area va where va.id = any(v.para_areas))),
    'numero', (select coalesce(p.numero_ente, p.nup) from public.processo p where p.id = v.processo_id),
    'minha_assinada', exists (select 1 from public.assinatura a where a.id = v_assinatura and a.assinada_em is not null),
    'assinaturas', privado.assinaturas_da_minuta(v.id));
end $$;
revoke all on function public.minuta_para_assinar(uuid, uuid) from public, anon;
grant execute on function public.minuta_para_assinar(uuid, uuid) to authenticated;

-- Enviar: só assinada. Despacho vira documento e, com Para, o processo vai às áreas (fecha na
-- minha caixa, salvo "manter aberto"). Ofício vira documento numerado para o setor do ente, com a
-- assinatura da diretoria (P2); não conclui o processo (concluir é outro ato).
create function public.enviar_minuta(p_perfil uuid, p_rascunho uuid, p_versao integer, p_manter_aberto boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_proc public.processo;
  v_doc uuid;
  v_hoje date := privado.hoje();
  v_numero integer;
  v_titulo text;
  v_setor public.ente_setor;
  v_ente text;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v := privado.minuta_da_area(v_perfil, p_rascunho, p_versao);
  if v.situacao <> 'assinado'
     or exists (select 1 from public.assinatura a where a.rascunho_id = v.id and a.cancelada_em is null and a.assinada_em is null)
     or not exists (select 1 from public.assinatura a where a.rascunho_id = v.id and a.cancelada_em is null and a.assinada_em is not null) then
    raise exception 'Só documento assinado é enviado' using errcode = 'check_violation', hint = 'sem_assinatura';
  end if;
  perform privado.exige_dados_para_assinar(v);
  select * into v_proc from public.processo where id = v.processo_id;
  if v.tipo = 'despacho' then
    v_numero := privado.proximo_numero(v.entidade_id, 'despacho', extract(year from v_hoje)::integer);
    v_titulo := format('Despacho nº %s/%s · %s', lpad(v_numero::text, greatest(3, char_length(v_numero::text)), '0'),
                       extract(year from v_hoje)::integer, v.assunto);
  else
    if not exists (select 1 from public.assinatura a
                    where a.rascunho_id = v.id and a.cancelada_em is null and a.assinada_em is not null
                      and a.area_id = privado.caixa_que_responde(v_proc.id)) then
      raise exception 'O ofício ao ente leva a assinatura da diretoria' using errcode = 'check_violation', hint = 'falta_assinatura_diretoria';
    end if;
    select * into v_setor from public.ente_setor where id = v.para_setor_id;
    select e.sigla into v_ente from public.ente_publico e where e.id = v_setor.ente_id;
    v_numero := privado.proximo_numero(v.entidade_id, 'oficio_resposta', extract(year from v_hoje)::integer);
    v_titulo := format('Ofício nº %s/%s · %s', lpad(v_numero::text, greatest(3, char_length(v_numero::text)), '0'),
                       extract(year from v_hoje)::integer, v.assunto);
  end if;
  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por,
                                modelo_versao_id, conteudo)
  values (v.entidade_id, v.processo_id, v.tipo, left(v_titulo, 200), v_perfil.area_id, privado.rotulo_perfil(v_perfil),
          v_perfil.nome_exibicao, v.texto, v_perfil.user_id, v.modelo_versao_id, v.conteudo)
  returning id into v_doc;
  update public.assinatura set documento_id = v_doc where rascunho_id = v.id and cancelada_em is null;
  delete from public.rascunho where id = v.id;
  if v.tipo = 'despacho' then
    perform privado.registrar_andamento(v_perfil, v.processo_id, 'despacho', jsonb_build_object('documento_id', v_doc));
    perform public.tramitar(p_perfil, v.processo_id, v.para_areas, null, coalesce(p_manter_aberto, false), null);
  else
    perform privado.registrar_andamento(v_perfil, v.processo_id, 'oficio_enviado', jsonb_build_object(
      'documento_id', v_doc, 'ente', v_ente, 'setor', v_setor.sigla));
  end if;
  return v_doc;
end $$;
revoke all on function public.enviar_minuta(uuid, uuid, integer, boolean) from public, anon;
grant execute on function public.enviar_minuta(uuid, uuid, integer, boolean) to authenticated;

-- Concluir o processo (ato separado do envio do ofício): quem responde pela unidade, com o
-- processo aberto para providências; pendências exigem justificativa, como na resposta.
create function public.concluir_processo(p_perfil uuid, p_processo uuid, p_justificativa text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_proc public.processo;
  v_prov jsonb;
  v_ret jsonb;
  v_just uuid;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_proc := privado.processo_para_agir(v_perfil, p_processo);
  if v_perfil.area_id is distinct from privado.caixa_que_responde(v_proc.id) then
    raise exception 'Só a diretoria da unidade conclui o processo' using errcode = 'insufficient_privilege', hint = 'so_diretoria_responde';
  end if;
  if not privado.pode_comandar(v_perfil, v_proc) then
    raise exception 'O processo não está aberto na sua área' using errcode = 'insufficient_privilege', hint = 'nao_aberto_na_area';
  end if;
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
    perform privado.registrar_andamento(v_perfil, v_proc.id, 'conclusao_excepcional', jsonb_build_object(
      'documento_id', v_just, 'providencias', v_prov, 'retornos', v_ret));
  end if;
  update public.retorno_programado set situacao = 'cancelado', encerrado_em = now()
  where processo_id = v_proc.id and situacao = 'pendente';
  update public.processo_area set aberta = false, fechada_em = now()
  where processo_id = v_proc.id and aberta;
  update public.processo set concluido_em = privado.hoje() where id = v_proc.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'processo_concluido', jsonb_build_object(
    'no_prazo', case when v_proc.prazo is null then null else privado.hoje() <= v_proc.prazo end));
end $$;
revoke all on function public.concluir_processo(uuid, uuid, text) from public, anon;
grant execute on function public.concluir_processo(uuid, uuid, text) to authenticated;
