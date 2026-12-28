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

-- Documento enviado guarda o Assunto inteiro e o Para como foi assinado (I1, S3): mudanças depois
-- no cadastro do ente, do setor ou das áreas não mudam o que foi enviado. O título leva o Assunto
-- inteiro (até 200) depois do número; a tela limita só a apresentação.
alter table public.documento add column assunto text check (assunto is null or char_length(btrim(assunto)) between 1 and 200);
alter table public.documento add column destino jsonb;
alter table public.documento drop constraint documento_titulo_check;
alter table public.documento add constraint documento_titulo_check check (char_length(btrim(titulo)) between 2 and 260);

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
  -- Retrato do que foi assinado além do texto (I1): Assunto e Para como estavam (nomes inclusive).
  assunto_assinado text,
  destino_assinado jsonb,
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

-- Confirmação da senha para assinar (P4), de uso único. O app pede a confirmação com a sessão em
-- uso (preparar_assinatura: guarda só o hash do código, ligado à pessoa, ao perfil, à minuta e à
-- versão), pede a senha, abre uma sessão NOVA só para assinar e assina com o código. A assinatura
-- exige: código válido e não usado, até 5 minutos, mesma pessoa/perfil/minuta/versão, sessão
-- diferente da que pediu e senha digitada depois do pedido. Uma sessão antiga ou a mesma sessão
-- do login não assinam sozinhas; o código não serve duas vezes.
create table public.confirmacao_assinatura (
  id uuid primary key default gen_random_uuid(),
  entidade_id uuid not null references public.entidade (id),
  user_id uuid not null references auth.users (id),
  perfil_id uuid not null references public.perfil (id),
  rascunho_id uuid not null,
  versao integer not null,
  codigo_hash text not null unique,
  sessao_pedido uuid,
  criada_em timestamptz not null default now(),
  usada_em timestamptz,
  sessao_uso uuid
);
create index confirmacao_assinatura_rascunho on public.confirmacao_assinatura (rascunho_id);
-- Uma senha digitada (sessão aberta só para assinar) vale para UMA assinatura (B1 da reauditoria).
create unique index confirmacao_assinatura_sessao_unica on public.confirmacao_assinatura (sessao_uso) where sessao_uso is not null;
alter table public.confirmacao_assinatura enable row level security;
revoke all on public.confirmacao_assinatura from anon, authenticated;
comment on table public.confirmacao_assinatura is
  'Confirmação de senha de uso único para assinar (P4). Guarda só o hash do código; nunca a senha.';
select privado.auditar_em_teste('public.confirmacao_assinatura');

-- Sessão e momento da senha desta chamada (claims do token do Supabase Auth).
create function privado.sessao_atual() returns uuid
language sql stable set search_path = '' as $$
  select case when (auth.jwt() ->> 'session_id') ~ '^[0-9a-f-]{36}$' then (auth.jwt() ->> 'session_id')::uuid end
$$;
revoke all on function privado.sessao_atual() from public;

create function privado.senha_digitada_em() returns timestamptz
language sql stable set search_path = '' as $$
  select to_timestamp(max((a ->> 'timestamp')::bigint))
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
   where a ->> 'method' = 'password' and (a ->> 'timestamp') ~ '^[0-9]{1,12}$'
$$;
revoke all on function privado.senha_digitada_em() from public;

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
                           else (select array_agg(distinct x order by x) from unnest(p_para_areas) x) end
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
  -- Gravação perdida que já entrou: só conta se o documento INTEIRO é igual (texto e, quando esta
  -- gravação leva Assunto e Para, também eles); senão segue o controle de versão normal (B3).
  if v_atual.id is not null and (v_atual.id is distinct from p_rascunho or v_atual.versao is distinct from p_versao)
     and v_atual.conteudo = p_conteudo and v_atual.atualizado_por = v_perfil.user_id
     and (not p_com_dados or (
           v_atual.assunto is not distinct from nullif(btrim(coalesce(p_assunto, '')), '')
       and v_atual.para_setor_id is not distinct from p_para_setor
       and v_atual.para_areas is not distinct from (
             case when coalesce(cardinality(p_para_areas), 0) = 0 then null
                  else (select array_agg(distinct x order by x) from unnest(p_para_areas) x) end))) then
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

-- Excluir a minuta (B4): só a área autora, na versão vista, e só enquanto é Minuta. Assinada ou
-- aguardando assinatura não se exclui: cancela-se a assinatura antes (as assinaturas ficam no
-- histórico). Travas na ordem única: processo, depois a minuta.
create or replace function public.excluir_rascunho(p_perfil uuid, p_rascunho uuid, p_versao integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_rasc public.rascunho;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v_rasc from public.rascunho r where r.id = p_rascunho;
  if v_rasc.id is not null and v_rasc.area_id is distinct from v_perfil.area_id then
    raise exception 'Rascunho não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_rasc.id is not null then
    perform privado.processo_para_agir(v_perfil, v_rasc.processo_id);
    select * into v_rasc from public.rascunho where id = p_rascunho for update;
  end if;
  if v_rasc.id is null or v_rasc.versao is distinct from p_versao then
    raise exception 'A minuta foi alterada ou excluída por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  if v_rasc.situacao <> 'minuta' then
    raise exception 'A minuta está em assinatura: cancele a assinatura antes de excluir'
      using errcode = 'check_violation', hint = 'minuta_em_assinatura';
  end if;
  delete from public.rascunho where id = v_rasc.id;
  perform privado.registrar_andamento(v_perfil, v_rasc.processo_id, 'rascunho_excluido', jsonb_build_object('tipo', v_rasc.tipo));
end $$;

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
-- Ordem única de travas (como no resto do banco): primeiro o processo, depois a minuta, relida
-- com trava; assim salvar, assinar, pedir, cancelar, excluir e enviar não se travam em ordem inversa.
create function privado.minuta_da_area(p_perfil public.perfil, p_rascunho uuid, p_versao integer) returns public.rascunho
language plpgsql security definer set search_path = '' as $$
declare
  v public.rascunho;
  v_proc uuid;
begin
  select r.processo_id into v_proc from public.rascunho r where r.id = p_rascunho and r.area_id = p_perfil.area_id;
  if v_proc is null then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  perform privado.processo_para_agir(p_perfil, v_proc);
  select * into v from public.rascunho where id = p_rascunho for update;
  if v.id is null or v.area_id is distinct from p_perfil.area_id then
    raise exception 'A minuta foi alterada ou excluída por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  if v.versao is distinct from p_versao then
    raise exception 'A minuta foi alterada por outra pessoa da área' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  if (privado.linha_aberta(v.processo_id, p_perfil.area_id)).processo_id is null then
    raise exception 'O processo não está aberto na sua área' using errcode = 'check_violation', hint = 'nao_aberto_na_area';
  end if;
  return v;
end $$;
revoke all on function privado.minuta_da_area(public.perfil, uuid, integer) from public;

-- Pedido de assinatura que ainda vale para esta pessoa: mesma pessoa, mesmo perfil, perfil vigente
-- e a MESMA lotação de quando foi pedido (B2). Quem mudou de área não assina pela área anterior;
-- assinaturas feitas antes da mudança continuam valendo.
create function privado.pedido_vale(a public.assinatura, p public.perfil) returns boolean
language sql stable security definer set search_path = '' as $$
  select a.perfil_id = p.id and a.user_id = p.user_id and a.entidade_id = p.entidade_id
     and a.area_id is not distinct from p.area_id and p.area_id is not null
     and coalesce(privado.perfil_vigente(p, 'operacao'), false)
$$;
revoke all on function privado.pedido_vale(public.assinatura, public.perfil) from public;

-- Para da minuta como está agora, com os nomes (retrato para a assinatura e o documento).
create function privado.destino_da_minuta(v public.rascunho) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when v.tipo = 'despacho' then jsonb_build_object('tipo', 'areas', 'areas',
      coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'caminho', a.caminho) order by a.caminho)
                  from public.vw_area a where a.id = any(v.para_areas)), '[]'::jsonb))
    when v.para_setor_id is not null then (
      select jsonb_build_object('tipo', 'setor', 'setor_id', s.id, 'ente_id', e.id, 'ente', e.sigla,
                                'setor', s.sigla, 'nome', s.nome)
        from public.ente_setor s join public.ente_publico e on e.id = s.ente_id where s.id = v.para_setor_id)
  end
$$;
revoke all on function privado.destino_da_minuta(public.rascunho) from public;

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
  -- I1 da 2ª reauditoria: trava (para leitura) os perfis chamados ANTES do processo e da minuta, na
  -- mesma ordem da mudança de lotação (perfil, depois processo e minuta no gatilho que invalida os
  -- pedidos). Transferência em curso: o pedido espera e lê a lotação nova. Pedido em curso: a
  -- transferência espera e o gatilho já encontra o pedido para cancelar. Sem deadlock.
  perform 1 from public.perfil p where p.id = any(p_perfis) order by p.id for share;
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

-- Pedir a confirmação para assinar (B1): com a sessão em uso, antes de digitar a senha. Devolve um
-- código de uso único (o banco guarda só o hash), válido por 5 minutos, para esta minuta e versão.
create function public.preparar_assinatura(p_perfil uuid, p_rascunho uuid, p_versao integer) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_codigo text;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select * into v from public.rascunho where id = p_rascunho;
  if v.id is null or v.entidade_id <> v_perfil.entidade_id
     or not (v.area_id = v_perfil.area_id
             or exists (select 1 from public.assinatura a where a.rascunho_id = v.id and a.assinada_em is null
                          and a.cancelada_em is null and privado.pedido_vale(a, v_perfil))) then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v.versao is distinct from p_versao then
    raise exception 'A minuta mudou' using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  v_codigo := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.confirmacao_assinatura (entidade_id, user_id, perfil_id, rascunho_id, versao, codigo_hash, sessao_pedido)
  values (v.entidade_id, v_perfil.user_id, v_perfil.id, v.id, p_versao,
          encode(sha256(convert_to(v_codigo, 'UTF8')), 'hex'), privado.sessao_atual());
  return v_codigo;
end $$;
revoke all on function public.preparar_assinatura(uuid, uuid, integer) from public, anon;
grant execute on function public.preparar_assinatura(uuid, uuid, integer) to authenticated;

-- Usa a confirmação: pessoa, perfil, minuta e versão iguais; até 5 minutos; não usada; sessão nova
-- (diferente da que pediu) com a senha digitada depois do pedido. Marca como usada na hora.
create function privado.usar_confirmacao(p_perfil public.perfil, p_rascunho uuid, p_versao integer, p_codigo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.confirmacao_assinatura;
  v_sessao uuid := privado.sessao_atual();
  v_senha timestamptz := privado.senha_digitada_em();
begin
  if p_codigo is null or p_codigo !~ '^[0-9a-f]{64}$' then
    raise exception 'Confirme a senha para assinar' using errcode = 'insufficient_privilege', hint = 'senha_necessaria';
  end if;
  select * into c from public.confirmacao_assinatura
   where codigo_hash = encode(sha256(convert_to(p_codigo, 'UTF8')), 'hex')
   for update;
  if c.id is null or c.usada_em is not null or c.criada_em < now() - interval '5 minutes'
     or c.user_id is distinct from p_perfil.user_id or c.perfil_id is distinct from p_perfil.id
     or c.rascunho_id is distinct from p_rascunho or c.versao is distinct from p_versao
     or v_sessao is null or v_sessao is not distinct from c.sessao_pedido
     or v_senha is null or v_senha < date_trunc('second', c.criada_em)
     or exists (select 1 from public.confirmacao_assinatura u where u.sessao_uso = v_sessao) then
    raise exception 'Confirme a senha para assinar' using errcode = 'insufficient_privilege', hint = 'senha_necessaria';
  end if;
  begin
    update public.confirmacao_assinatura set usada_em = now(), sessao_uso = v_sessao where id = c.id;
  exception when unique_violation then
    -- a mesma sessão usada ao mesmo tempo para outra assinatura (B1 da reauditoria)
    raise exception 'Confirme a senha para assinar' using errcode = 'insufficient_privilege', hint = 'senha_necessaria';
  end;
end $$;
revoke all on function privado.usar_confirmacao(public.perfil, uuid, integer, text) from public;

-- Assinar (P4), com a confirmação de uso único. Minuta da minha área: "Eu assino agora".
-- Aguardando: assina quem foi chamado, se o pedido ainda vale (mesma lotação).
-- Travas: processo, depois a minuta, depois a assinatura (mesma ordem de salvar).
create function public.assinar_minuta(p_perfil uuid, p_rascunho uuid, p_versao integer, p_confirmacao text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v public.rascunho;
  v_proc uuid;
  v_assinatura public.assinatura;
  v_destino jsonb;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  select r.processo_id into v_proc from public.rascunho r where r.id = p_rascunho and r.entidade_id = v_perfil.entidade_id;
  if v_proc is null then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  perform 1 from public.processo where id = v_proc for update;
  select * into v from public.rascunho where id = p_rascunho for update;
  if v.id is null then
    raise exception 'Minuta não encontrada' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v.situacao = 'minuta' then
    v := privado.minuta_da_area(v_perfil, p_rascunho, p_versao);
    perform privado.exige_dados_para_assinar(v);
    perform privado.usar_confirmacao(v_perfil, v.id, p_versao, p_confirmacao);
    v_destino := privado.destino_da_minuta(v);
    insert into public.assinatura (entidade_id, processo_id, rascunho_id, perfil_id, user_id, nome, rotulo, area_id, pedida_por,
                                   assinada_em, versao_assinada, conteudo_assinado, texto_assinado, assunto_assinado, destino_assinado)
    values (v.entidade_id, v.processo_id, v.id, v_perfil.id, v_perfil.user_id, v_perfil.nome_exibicao,
            privado.rotulo_perfil(v_perfil), v_perfil.area_id, v_perfil.user_id, now(), v.versao, v.conteudo, v.texto,
            v.assunto, v_destino);
  elsif v.situacao = 'aguardando_assinatura' then
    select * into v_assinatura from public.assinatura a
     where a.rascunho_id = v.id and a.perfil_id = v_perfil.id and a.assinada_em is null and a.cancelada_em is null
     for update;
    if v_assinatura.id is null or not privado.pedido_vale(v_assinatura, v_perfil) then
      raise exception 'Sua assinatura não foi pedida' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
    end if;
    if v.versao is distinct from p_versao then
      raise exception 'A minuta mudou' using errcode = 'check_violation', hint = 'minuta_alterada';
    end if;
    perform privado.usar_confirmacao(v_perfil, v.id, p_versao, p_confirmacao);
    update public.assinatura
       set assinada_em = now(), versao_assinada = v.versao, conteudo_assinado = v.conteudo, texto_assinado = v.texto,
           assunto_assinado = v.assunto, destino_assinado = privado.destino_da_minuta(v)
     where id = v_assinatura.id;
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
revoke all on function public.assinar_minuta(uuid, uuid, integer, text) from public, anon;
grant execute on function public.assinar_minuta(uuid, uuid, integer, text) to authenticated;

-- Pedido que deixou de valer não volta a valer (I1 da reauditoria): quando o perfil muda de área,
-- é desativado ou muda de entidade, os pedidos PENDENTES incompatíveis ficam cancelados de vez
-- (voltar para a área depois não ressuscita o pedido). Assinaturas já feitas ficam como estão.
-- O bloco não espera por quem saiu: sem pedidos pendentes, a minuta fica Assinada se alguém do
-- bloco já assinou, ou volta a Minuta se ninguém assinou. Nada é enviado: o envio continua manual.
-- Travas na ordem única: processo, depois a minuta.
create function privado.invalidar_pedidos_do_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in
    select distinct a.rascunho_id, a.processo_id from public.assinatura a
     where a.perfil_id = new.id and a.assinada_em is null and a.cancelada_em is null and a.rascunho_id is not null
       and not privado.pedido_vale(a, new)
     order by a.processo_id, a.rascunho_id
  loop
    perform 1 from public.processo where id = r.processo_id for update;
    perform 1 from public.rascunho where id = r.rascunho_id for update;
    update public.assinatura a set cancelada_em = now()
     where a.rascunho_id = r.rascunho_id and a.perfil_id = new.id and a.assinada_em is null and a.cancelada_em is null;
    if not exists (select 1 from public.assinatura a where a.rascunho_id = r.rascunho_id and a.assinada_em is null and a.cancelada_em is null) then
      update public.rascunho x
         set situacao = case when exists (select 1 from public.assinatura a where a.rascunho_id = x.id
                                            and a.assinada_em is not null and a.cancelada_em is null)
                             then 'assinado' else 'minuta' end,
             versao = versao + 1
       where x.id = r.rascunho_id and x.situacao = 'aguardando_assinatura';
    end if;
  end loop;
  return null;
end $$;
revoke all on function privado.invalidar_pedidos_do_perfil() from public;
create trigger perfil_invalida_pedidos_de_assinatura after update of area_id, ativo, entidade_id, user_id on public.perfil
  for each row when (old.area_id is distinct from new.area_id or old.ativo is distinct from new.ativo
                     or old.entidade_id is distinct from new.entidade_id or old.user_id is distinct from new.user_id)
  execute function privado.invalidar_pedidos_do_perfil();

-- Recuperação (I2): se o encerramento normal da sessão aberta só para assinar falhar, o app pede
-- ao banco para encerrá-la. Encerra só a sessão DESTA chamada (é o mesmo que sair dela), tenha a
-- assinatura dado certo ou não (I2 da reauditoria: senha aceita e assinatura recusada também
-- encerra). Devolve true quando a sessão não existe mais.
create function public.encerrar_sessao_assinatura() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_sessao uuid := privado.sessao_atual();
begin
  if v_sessao is null or (select auth.uid()) is null then
    return false;
  end if;
  perform privado.trava_troca();
  delete from auth.sessions where id = v_sessao and user_id = (select auth.uid());
  return not exists (select 1 from auth.sessions where id = v_sessao);
end $$;
revoke all on function public.encerrar_sessao_assinatura() from public, anon;
grant execute on function public.encerrar_sessao_assinatura() to authenticated;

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
       and r.situacao = 'aguardando_assinatura' and privado.pedido_vale(a, v_perfil)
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
  -- Pedido ainda válido (mesma lotação) ou assinatura já feita por esta pessoa.
  select a.id into v_assinatura from public.assinatura a
   where a.rascunho_id = v.id and a.perfil_id = v_perfil.id and a.user_id = v_perfil.user_id and a.cancelada_em is null
     and (a.assinada_em is not null or privado.pedido_vale(a, v_perfil))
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
  v_destino jsonb;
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
  -- O que vai é o que foi assinado (I1): texto, Assunto e Para iguais em todas as assinaturas.
  select a.destino_assinado into v_destino from public.assinatura a
   where a.rascunho_id = v.id and a.cancelada_em is null and a.assinada_em is not null
   order by a.assinada_em limit 1;
  if exists (select 1 from public.assinatura a
              where a.rascunho_id = v.id and a.cancelada_em is null and a.assinada_em is not null
                and (a.conteudo_assinado is distinct from v.conteudo or a.assunto_assinado is distinct from v.assunto
                     or a.destino_assinado is distinct from v_destino)) then
    raise exception 'O documento mudou depois da assinatura: cancele a assinatura e assine de novo'
      using errcode = 'check_violation', hint = 'minuta_alterada';
  end if;
  -- O destino continua valendo no cadastro de hoje (o envio não manda para setor ou área desativados).
  if v.tipo = 'despacho' then
    if exists (select 1 from unnest(v.para_areas) x
                where not exists (select 1 from public.area a where a.id = x and a.entidade_id = v.entidade_id and a.ativa)) then
      raise exception 'Uma área do Para foi desativada: cancele a assinatura e escolha de novo'
        using errcode = 'check_violation', hint = 'destino_invalido';
    end if;
  elsif not exists (select 1 from public.ente_setor s join public.processo p on p.id = v.processo_id
                      join public.unidade u on u.id = p.unidade_id
                     where s.id = v.para_setor_id and s.ativo and s.ente_id = u.ente_id) then
    raise exception 'O setor do ente mudou no cadastro: cancele a assinatura e escolha de novo'
      using errcode = 'check_violation', hint = 'destino_invalido';
  end if;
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
    v_ente := v_destino ->> 'ente';
    v_numero := privado.proximo_numero(v.entidade_id, 'oficio_resposta', extract(year from v_hoje)::integer);
    v_titulo := format('Ofício nº %s/%s · %s', lpad(v_numero::text, greatest(3, char_length(v_numero::text)), '0'),
                       extract(year from v_hoje)::integer, v.assunto);
  end if;
  insert into public.documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_por,
                                modelo_versao_id, conteudo, assunto, destino)
  values (v.entidade_id, v.processo_id, v.tipo, v_titulo, v_perfil.area_id, privado.rotulo_perfil(v_perfil),
          v_perfil.nome_exibicao, v.texto, v_perfil.user_id, v.modelo_versao_id, v.conteudo, v.assunto, v_destino)
  returning id into v_doc;
  update public.assinatura set documento_id = v_doc where rascunho_id = v.id and cancelada_em is null;
  delete from public.rascunho where id = v.id;
  if v.tipo = 'despacho' then
    perform privado.registrar_andamento(v_perfil, v.processo_id, 'despacho', jsonb_build_object('documento_id', v_doc));
    perform public.tramitar(p_perfil, v.processo_id, v.para_areas, null, coalesce(p_manter_aberto, false), null);
  else
    perform privado.registrar_andamento(v_perfil, v.processo_id, 'oficio_enviado', jsonb_build_object(
      'documento_id', v_doc, 'ente', v_ente, 'setor', v_destino ->> 'setor'));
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
