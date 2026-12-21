"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { mensagemDeErro } from "@/lib/erros";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

// Fase 2.2 · Ferramentas da área na tela do processo: modelos, marcadores, anotação, relacionar
// e acompanhamento especial. O perfil em uso vai no cabeçalho; o banco revalida tudo.

const base = z.object({ perfil_id: z.uuid(), processo_id: z.uuid() });
const versao = z
  .string()
  .regex(/^\d*$/)
  .transform((v) => (v ? Number(v) : null));

async function preparar(perfilId: unknown, processoId: unknown) {
  const r = base.safeParse({ perfil_id: perfilId, processo_id: processoId });
  if (!r.success) return { erro: { mensagem: "Pedido inválido." } as EstadoForm };
  const s = await obterSessao();
  if (perfilDeOutraEntidade(s, r.data.perfil_id)) return { erro: { mensagem: AVISO_ENTIDADE_TROCADA } as EstadoForm };
  if (!perfisAtuantes(s).some((p) => p.id === r.data.perfil_id)) return { erro: { mensagem: "Escolha a área em que está." } as EstadoForm };
  return { ids: r.data, supabase: await criarClienteServidor(r.data.perfil_id) };
}
const doForm = (d: FormData) => preparar(d.get("perfil_id"), d.get("processo_id"));

/** Preenche um modelo para o processo. Não grava nada: a pessoa decide o que fazer com o texto. */
export async function aplicarModelo(
  perfilId: string,
  processoId: string,
  modeloId: string,
): Promise<{ ok: true; versaoId: string; texto: string } | { ok: false; mensagem: string }> {
  const { ids, supabase, erro } = await preparar(perfilId, processoId);
  if (!ids) return { ok: false, mensagem: erro?.mensagem ?? "Pedido inválido." };
  if (!z.uuid().safeParse(modeloId).success) return { ok: false, mensagem: "Escolha um modelo." };
  const { data, error } = await supabase.rpc("aplicar_modelo", { p_perfil: ids.perfil_id, p_processo: ids.processo_id, p_modelo: modeloId });
  const linha = (data as { versao_id: string; texto: string }[] | null)?.[0];
  if (error || !linha) return { ok: false, mensagem: error ? mensagemDeErro(error) : "Modelo não encontrado." };
  return { ok: true, versaoId: linha.versao_id, texto: linha.texto };
}

export async function marcarProcesso(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const r = z.object({ marcador_id: z.uuid({ message: "Escolha um marcador." }), texto: z.string().trim().max(200) }).safeParse({
    marcador_id: d.get("marcador_id"),
    texto: d.get("texto") ?? "",
  });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  const { error } = await supabase.rpc("marcar", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_marcador: r.data.marcador_id,
    p_texto: r.data.texto || null,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Marcador aplicado." };
}

export async function desmarcarProcesso(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const m = z.uuid().safeParse(d.get("marcador_id"));
  if (!m.success) return { mensagem: "Pedido inválido." };
  const { error } = await supabase.rpc("desmarcar", { p_perfil: ids.perfil_id, p_processo: ids.processo_id, p_marcador: m.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Marcador retirado." };
}

export async function salvarAnotacao(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const r = z
    .object({
      texto: z.string().trim().min(1, "Escreva a anotação.").max(2000, "A anotação tem no máximo 2.000 caracteres."),
      prioridade: z.boolean(),
      anotacao_id: z.uuid().nullable(),
      versao,
    })
    .safeParse({
      texto: d.get("texto") ?? "",
      prioridade: d.get("prioridade") === "on",
      anotacao_id: d.get("anotacao_id") || null,
      versao: d.get("versao") ?? "",
    });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  // A anotação como estava na tela (id e versão juntos): o banco recusa se outra pessoa gravou antes.
  const { error } = await supabase.rpc("salvar_anotacao", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_texto: r.data.texto,
    p_prioridade: r.data.prioridade,
    p_anotacao: r.data.anotacao_id,
    p_versao: r.data.anotacao_id ? r.data.versao : null,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Anotação salva. Só a sua área vê." };
}

export async function removerAnotacao(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const r = z.object({ anotacao_id: z.uuid(), versao }).safeParse({ anotacao_id: d.get("anotacao_id"), versao: d.get("versao") ?? "" });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const { error } = await supabase.rpc("remover_anotacao", { p_perfil: ids.perfil_id, p_anotacao: r.data.anotacao_id, p_versao: r.data.versao });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Anotação removida." };
}

export async function relacionarProcesso(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const nup = z.string().trim().min(3, "Informe o número do processo.").max(40).safeParse(d.get("nup") ?? "");
  if (!nup.success) return { mensagem: nup.error.issues[0]?.message };
  // Só acha processos que o perfil em uso vê; os demais respondem como inexistentes.
  const achado = await supabase.rpc("processo_por_nup", { p_perfil: ids.perfil_id, p_nup: nup.data });
  if (achado.error) return { mensagem: mensagemDeErro(achado.error) };
  if (!achado.data) return { mensagem: "Processo não encontrado entre os que você pode ver." };
  const { error } = await supabase.rpc("relacionar", { p_perfil: ids.perfil_id, p_processo: ids.processo_id, p_outro: achado.data as string });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Processos relacionados. O vínculo ficou registrado no andamento dos dois." };
}

export async function desfazerRelacionamento(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const rel = z.uuid().safeParse(d.get("relacionamento_id"));
  if (!rel.success) return { mensagem: "Pedido inválido." };
  const { error } = await supabase.rpc("desfazer_relacionamento", { p_perfil: ids.perfil_id, p_relacionamento: rel.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Vínculo desfeito. Fica registrado no andamento dos dois processos." };
}

export async function acompanharProcesso(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const r = z.object({ grupo_id: z.uuid().nullable(), observacao: z.string().trim().max(500) }).safeParse({
    grupo_id: d.get("grupo_id") || null,
    observacao: d.get("observacao") ?? "",
  });
  if (!r.success) return { mensagem: "Confira os campos." };
  const { error } = await supabase.rpc("acompanhar", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_grupo: r.data.grupo_id,
    p_observacao: r.data.observacao || null,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Processo no acompanhamento especial da área." };
}

export async function deixarDeAcompanhar(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await doForm(d);
  if (!ids) return erro;
  const { error } = await supabase.rpc("deixar_de_acompanhar", { p_perfil: ids.perfil_id, p_processo: ids.processo_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Processo fora do acompanhamento especial." };
}
