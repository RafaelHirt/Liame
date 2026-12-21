"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { mensagemDeErro } from "@/lib/erros";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const base = z.object({ perfil_id: z.uuid(), retorno_id: z.uuid() });

async function preparar(dados: FormData) {
  const r = base.safeParse({ perfil_id: dados.get("perfil_id"), retorno_id: dados.get("retorno_id") });
  if (!r.success) return { erro: { mensagem: "Pedido inválido." } as EstadoForm };
  const s = await obterSessao();
  if (perfilDeOutraEntidade(s, r.data.perfil_id)) return { erro: { mensagem: AVISO_ENTIDADE_TROCADA } as EstadoForm };
  if (!perfisAtuantes(s).some((p) => p.id === r.data.perfil_id)) {
    return { erro: { mensagem: "Escolha a área em que está." } as EstadoForm };
  }
  return { ids: r.data, supabase: await criarClienteServidor(r.data.perfil_id) };
}

/** Quem deu o prazo muda a data do retorno programado (o banco confere a área e registra no andamento). */
export async function prorrogarRetorno(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Escolha a nova data.").safeParse(dados.get("data") ?? "");
  if (!data.success) return { mensagem: data.error.issues[0]?.message };
  const { error } = await supabase.rpc("prorrogar_retorno", { p_perfil: ids.perfil_id, p_retorno: ids.retorno_id, p_data: data.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Retorno prorrogado." };
}

export async function cancelarRetorno(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const { error } = await supabase.rpc("cancelar_retorno", { p_perfil: ids.perfil_id, p_retorno: ids.retorno_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Retorno cancelado." };
}
