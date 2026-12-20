-- Fase 2.1 · correção (revisão automática do Codex no PR #3, depois do merge).
-- prorrogar_retorno e cancelar_retorno liam o retorno antes de travar o processo: uma devolução
-- concorrente já concluída podia virar "cancelado" (ou receber uma prorrogação indevida).
-- Agora travam o processo e só então releem o retorno com trava. Assinaturas e privilégios
-- não mudam.

-- Localiza o retorno de quem deu o prazo (sem trava): o processo é travado antes de o retorno
-- ser relido e alterado, como nas demais funções, para não agir sobre um retrato antigo.
create function privado.retorno_para_agir(p_perfil public.perfil, p_retorno uuid) returns public.retorno_programado
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.retorno_programado;
begin
  select * into v from public.retorno_programado where id = p_retorno;
  if v.id is null or v.area_origem_id is distinct from p_perfil.area_id then
    raise exception 'Retorno programado não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  return v;
end $$;
revoke all on function privado.retorno_para_agir(public.perfil, uuid) from public;

create or replace function public.prorrogar_retorno(p_perfil uuid, p_retorno uuid, p_data date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_ret public.retorno_programado;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_ret := privado.retorno_para_agir(v_perfil, p_retorno);
  v_proc := privado.processo_para_agir(v_perfil, v_ret.processo_id);
  -- Relido depois de travar o processo: uma devolução concorrente já terminou e conta.
  select * into v_ret from public.retorno_programado where id = p_retorno for update;
  if v_ret.area_origem_id is distinct from v_perfil.area_id then
    raise exception 'Retorno programado não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_ret.situacao <> 'pendente' then
    raise exception 'Este retorno já foi encerrado' using errcode = 'check_violation', hint = 'retorno_encerrado';
  end if;
  if p_data is null or p_data <= privado.hoje() then
    raise exception 'O retorno programado precisa ser uma data futura' using errcode = 'check_violation', hint = 'retorno_invalido';
  end if;
  update public.retorno_programado set data = p_data where id = v_ret.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'retorno_prorrogado', jsonb_build_object(
    'destino', privado.caminho_area(v_ret.area_destino_id), 'de', v_ret.data, 'para', p_data));
end $$;

create or replace function public.cancelar_retorno(p_perfil uuid, p_retorno uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.perfil;
  v_ret public.retorno_programado;
  v_proc public.processo;
begin
  v_perfil := privado.perfil_atuante(p_perfil);
  v_ret := privado.retorno_para_agir(v_perfil, p_retorno);
  v_proc := privado.processo_para_agir(v_perfil, v_ret.processo_id);
  -- Relido depois de travar o processo: uma devolução concorrente já terminou e conta.
  select * into v_ret from public.retorno_programado where id = p_retorno for update;
  if v_ret.area_origem_id is distinct from v_perfil.area_id then
    raise exception 'Retorno programado não encontrado' using errcode = 'insufficient_privilege', hint = 'sem_permissao';
  end if;
  if v_ret.situacao <> 'pendente' then
    raise exception 'Este retorno já foi encerrado' using errcode = 'check_violation', hint = 'retorno_encerrado';
  end if;
  update public.retorno_programado set situacao = 'cancelado', encerrado_em = now() where id = v_ret.id;
  perform privado.registrar_andamento(v_perfil, v_proc.id, 'retorno_cancelado', jsonb_build_object(
    'destino', privado.caminho_area(v_ret.area_destino_id), 'data', v_ret.data));
end $$;
