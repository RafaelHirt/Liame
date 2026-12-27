-- Contas de teste no organograma da implantação (pedido do Rafael, 27/12/2026). O organograma
-- conta só as pessoas cadastradas no funil; as contas de teste (marcadas na página da entidade)
-- têm perfil direto na caixa e apareciam como "ninguém". Agora aparecem com o selo "teste".
-- Só leitura, só para a equipe Liame; não muda quem recebe processos nem conta como pessoa.
create function public.contas_de_teste_nas_caixas(p_entidade uuid)
returns table (area_id uuid, user_id uuid, nome text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.e_equipe_liame() then
    return;
  end if;
  return query
    select distinct on (p.area_id, p.user_id) p.area_id, p.user_id, p.nome_exibicao
      from public.perfil p
      join privado.conta_ficticia f on f.user_id = p.user_id and f.entidade_id = p.entidade_id
     where p.entidade_id = p_entidade and p.ativo and p.area_id is not null
     order by p.area_id, p.user_id, p.criado_em;
end $$;
revoke all on function public.contas_de_teste_nas_caixas(uuid) from public, anon;
grant execute on function public.contas_de_teste_nas_caixas(uuid) to authenticated;
