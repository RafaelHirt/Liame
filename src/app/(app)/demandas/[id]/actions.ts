"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { mensagemDeErro } from "@/lib/erros";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const base = z.object({ perfil_id: z.uuid(), processo_id: z.uuid() });

/** Valida o perfil atuante (o banco revalida tudo) e devolve o cliente Supabase da sessão. */
async function preparar(dados: FormData) {
  const r = base.safeParse({ perfil_id: dados.get("perfil_id"), processo_id: dados.get("processo_id") });
  if (!r.success) return { erro: { mensagem: "Pedido inválido." } as EstadoForm };
  const s = await obterSessao();
  if (!perfisAtuantes(s).some((p) => p.id === r.data.perfil_id)) {
    return { erro: { mensagem: "Seu perfil não tramita processos." } as EstadoForm };
  }
  return { ids: r.data, supabase: await criarClienteServidor() };
}

export async function tramitarProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const r = z
    .object({
      destinos: z.array(z.uuid()).min(1, "Escolha pelo menos uma área.").max(20),
      orientacao: z.string().trim().max(5000),
      manter_aberto: z.boolean(),
    })
    .safeParse({
      destinos: dados.getAll("destinos"),
      orientacao: dados.get("orientacao") ?? "",
      manter_aberto: dados.get("manter_aberto") === "on",
    });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  const { error } = await supabase.rpc("tramitar", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_destinos: r.data.destinos,
    p_orientacao: r.data.orientacao || null,
    p_manter_aberto: r.data.manter_aberto,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Processo tramitado." };
}

export async function despacharProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const texto = z.string().trim().min(3, "Escreva o despacho.").max(20000).safeParse(dados.get("texto") ?? "");
  if (!texto.success) return { mensagem: texto.error.issues[0]?.message };
  const { error } = await supabase.rpc("despachar", { p_perfil: ids.perfil_id, p_processo: ids.processo_id, p_texto: texto.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Despacho registrado." };
}

export async function concluirProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const { error } = await supabase.rpc("concluir_na_area", { p_perfil: ids.perfil_id, p_processo: ids.processo_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Registrado." };
}

export async function responderProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const texto = z.string().trim().min(10, "Escreva o ofício de resposta.").max(100000).safeParse(dados.get("texto") ?? "");
  if (!texto.success) return { mensagem: texto.error.issues[0]?.message };
  const { error } = await supabase.rpc("responder", { p_perfil: ids.perfil_id, p_processo: ids.processo_id, p_texto: texto.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Resposta registrada. Processo concluído." };
}
