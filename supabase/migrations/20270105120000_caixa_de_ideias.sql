-- Caixa de Ideias do Ambiente Liame (pedido do Rafael, 26/12/2026).
-- A equipe Liame anota ideias e marca quando foram feitas; as feitas vão para "Já implementado",
-- que fica como histórico do que o Liame já ganhou. Só a equipe Liame (com segundo fator) vê e mexe.
-- Ideias não são apagadas: marcar de novo como aberta devolve à lista.

create table public.ideia (
  id uuid primary key default gen_random_uuid(),
  categoria text not null default 'funcionalidade'
    check (categoria in ('seguranca', 'usabilidade', 'funcionalidade', 'correcao', 'melhoria')),
  titulo text not null check (char_length(btrim(titulo)) between 3 and 200),
  detalhe text check (detalhe is null or char_length(detalhe) <= 2000),
  criada_por uuid references auth.users (id) on delete set null,
  criada_em timestamptz not null default now(),
  implementada_em timestamptz,
  implementada_por uuid references auth.users (id) on delete set null,
  -- Nome de quem deu o check, guardado no momento (a equipe não lê equipe_liame diretamente).
  implementada_por_nome text
);
comment on table public.ideia is
  'Caixa de Ideias da equipe Liame. Aberta: implementada_em nulo. Já implementado: com data.';
create index ideia_abertas on public.ideia (criada_em desc, id desc) where implementada_em is null;
create index ideia_feitas on public.ideia (implementada_em desc, id desc) where implementada_em is not null;

alter table public.ideia enable row level security;
create policy ideia_ler on public.ideia for select to authenticated using (privado.e_equipe_liame());
-- Sem insert/update/delete direto: só pelas funções abaixo.
-- Tabela da plataforma: anon sem nada; authenticated só lê (a política restringe à equipe).
revoke all on public.ideia from anon, authenticated;
grant select on public.ideia to authenticated;
-- Auditoria da troca de usuário (a equipe testando como cliente), como em todas as tabelas de public.
select privado.auditar_em_teste('public.ideia');
create trigger ideia_sem_apagar before delete on public.ideia
  for each row execute function privado.impede_alteracao();

create function public.criar_ideia(p_titulo text, p_categoria text default 'funcionalidade', p_detalhe text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not privado.e_equipe_liame() then
    raise exception 'Só a equipe Liame' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  insert into public.ideia (titulo, categoria, detalhe, criada_por)
  values (btrim(p_titulo), coalesce(p_categoria, 'funcionalidade'), nullif(btrim(coalesce(p_detalhe, '')), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.criar_ideia(text, text, text) from public, anon;
grant execute on function public.criar_ideia(text, text, text) to authenticated;

-- Marca como feita (vai para "Já implementado") ou devolve à lista.
create function public.marcar_ideia(p_ideia uuid, p_implementada boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.e_equipe_liame() then
    raise exception 'Só a equipe Liame' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if p_implementada is null then
    raise exception 'Informe se a ideia foi implementada' using errcode = 'null_value_not_allowed', hint = 'ideia_sem_situacao';
  end if;
  -- Check repetido não muda data nem autor; desmarcar limpa os três.
  update public.ideia
     set implementada_em = case when p_implementada then coalesce(implementada_em, now()) end,
         implementada_por_nome = case when p_implementada then
           case when implementada_em is null
                then (select e.nome from public.equipe_liame e where e.user_id = (select auth.uid()))
                else implementada_por_nome end
         end,
         implementada_por = case when p_implementada then
           case when implementada_em is null then (select auth.uid()) else implementada_por end
         end
   where id = p_ideia;
  if not found then
    raise exception 'Ideia não encontrada' using errcode = 'no_data_found', hint = 'nao_encontrado';
  end if;
end $$;
revoke all on function public.marcar_ideia(uuid, boolean) from public, anon;
grant execute on function public.marcar_ideia(uuid, boolean) to authenticated;
