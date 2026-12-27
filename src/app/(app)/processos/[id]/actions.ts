"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { mensagemDoEnvio, type ResultadoEnvio } from "@/lib/envio";
import { mensagemDeErro, mensagemJaAtribuido } from "@/lib/erros";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const dataOpcional = z
  .string()
  .trim()
  .refine((v) => v === "" || DIA.test(v), "Data inválida.")
  .transform((v) => v || null);

const base = z.object({ perfil_id: z.uuid(), processo_id: z.uuid() });
/** Valida o perfil atuante (o banco revalida tudo) e devolve o cliente Supabase da sessão. */
async function preparar(dados: FormData) {
  const r = base.safeParse({ perfil_id: dados.get("perfil_id"), processo_id: dados.get("processo_id") });
  if (!r.success) return { erro: { mensagem: "Pedido inválido." } as EstadoForm };
  const s = await obterSessao();
  if (perfilDeOutraEntidade(s, r.data.perfil_id)) return { erro: { mensagem: AVISO_ENTIDADE_TROCADA } as EstadoForm };
  if (!perfisAtuantes(s).some((p) => p.id === r.data.perfil_id)) {
    return { erro: { mensagem: "Seu perfil não tramita processos." } as EstadoForm };
  }
  return { ids: r.data, supabase: await criarClienteServidor(r.data.perfil_id) };
}

export async function tramitarProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const r = z
    .object({
      destinos: z.array(z.uuid()).min(1, "Escolha pelo menos uma área.").max(20),
      orientacao: z.string().trim().max(5000),
      manter_aberto: z.boolean(),
      retorno: dataOpcional,
    })
    .safeParse({
      destinos: dados.getAll("destinos"),
      orientacao: dados.get("orientacao") ?? "",
      manter_aberto: dados.get("manter_aberto") === "on",
      retorno: dados.get("retorno") ?? "",
    });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  const { data, error } = await supabase.rpc("tramitar", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_destinos: r.data.destinos,
    p_orientacao: r.data.orientacao || null,
    p_manter_aberto: r.data.manter_aberto,
    p_retorno: r.data.retorno,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  // Caixa sem ninguém: informa para onde foi, sem confirmação (o banco resolveu o destino).
  return { ok: true, mensagem: mensagemDoEnvio(data as ResultadoEnvio | null) };
}

export async function concluirProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const { error } = await supabase.rpc("concluir_na_area", { p_perfil: ids.perfil_id, p_processo: ids.processo_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Registrado." };
}

export async function reabrirProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const { error } = await supabase.rpc("reabrir", { p_perfil: ids.perfil_id, p_processo: ids.processo_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Processo reaberto na sua área." };
}

export async function atribuirProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const usuario = z.uuid().nullable().safeParse(dados.get("usuario_id") || null);
  if (!usuario.success) return { mensagem: "Escolha uma pessoa da área." };
  const { error } = await supabase.rpc("atribuir", { p_perfil: ids.perfil_id, p_processo: ids.processo_id, p_usuario: usuario.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: usuario.data ? "Processo atribuído." : "Atribuição removida." };
}

/**
 * Assumir o processo (Fase 2.3): só quando a área está sem responsável. O banco trava o processo
 * e relê a linha; se outra pessoa assumiu antes, recusa com o nome dela e a tela é atualizada.
 */
export async function assumirProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const { error } = await supabase.rpc("assumir_processo", { p_perfil: ids.perfil_id, p_processo: ids.processo_id });
  if (error?.hint === "ja_atribuido") {
    refresh();
    return { mensagem: mensagemJaAtribuido(error.details) };
  }
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Você assumiu o processo." };
}
