"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { mensagemDoEnvio, type ResultadoEnvio } from "@/lib/envio";
import { mensagemDeErro, mensagemJaAtribuido } from "@/lib/erros";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { conteudoValido, textoDe } from "@/lib/documento-formatado";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const dataOpcional = z
  .string()
  .trim()
  .refine((v) => v === "" || DIA.test(v), "Data inválida.")
  .transform((v) => v || null);

const versaoOpcional = z
  .string()
  .regex(/^\d*$/)
  .transform((v) => (v ? Number(v) : null));

const base = z.object({ perfil_id: z.uuid(), processo_id: z.uuid() });
/** Versão do modelo usada na minuta (opcional; o banco confere se a área pode usá-la). */
const modeloVersao = (d: FormData) => {
  const r = z.uuid().safeParse(d.get("modelo_versao_id"));
  return r.success ? r.data : null;
};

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

export async function responderProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const texto = z.string().trim().min(10, "Escreva o ofício de resposta.").max(100000).safeParse(dados.get("texto") ?? "");
  if (!texto.success) return { mensagem: texto.error.issues[0]?.message };
  const extras = z
    .object({ rascunho: z.uuid().nullable(), versao: versaoOpcional, justificativa: z.string().trim().max(5000) })
    .safeParse({
      rascunho: dados.get("rascunho_id") || null,
      versao: dados.get("versao") ?? "",
      justificativa: dados.get("justificativa") ?? "",
    });
  if (!extras.success) return { mensagem: "Pedido inválido." };
  const { error } = await supabase.rpc("responder", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_texto: texto.data,
    p_rascunho: extras.data.rascunho,
    p_versao: extras.data.versao,
    p_justificativa: extras.data.justificativa || null,
    p_modelo_versao: modeloVersao(dados),
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Resposta registrada. Processo concluído." };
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

/**
 * Minuta (rascunho) da área: o botão escolhido decide se salva, finaliza (despacho vira documento)
 * ou exclui. Só o rascunho é editável; o que é finalizado fica imutável nos autos.
 */
export async function minutaProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return erro;
  const r = z
    .object({
      tipo: z.enum(["despacho", "oficio_resposta"]),
      operacao: z.enum(["salvar", "finalizar", "excluir"]),
      rascunho_id: z.uuid().nullable(),
      versao: versaoOpcional,
      texto: z.string().trim().max(100000),
    })
    .safeParse({
      tipo: dados.get("tipo"),
      operacao: dados.get("operacao"),
      rascunho_id: dados.get("rascunho_id") || null,
      versao: dados.get("versao") ?? "",
      texto: dados.get("texto") ?? "",
    });
  if (!r.success) return { mensagem: "Pedido inválido." };
  // versao: a que estava na tela; o banco recusa se outra pessoa gravou ou excluiu depois.
  const { tipo, operacao, rascunho_id, versao, texto } = r.data;

  if (operacao === "excluir") {
    if (!rascunho_id) return { mensagem: "Não há minuta salva para excluir." };
    const { error } = await supabase.rpc("excluir_rascunho", { p_perfil: ids.perfil_id, p_rascunho: rascunho_id, p_versao: versao });
    if (error) return { mensagem: mensagemDeErro(error) };
    refresh();
    return { ok: true, mensagem: "Minuta excluída. A exclusão ficou registrada no andamento." };
  }

  if (texto.length < 3) return { mensagem: "Escreva o texto antes de salvar." };
  // Minuta aberta na tela: identidade e versão vão juntas; o banco confere as duas.
  const aberta = { p_rascunho: rascunho_id, p_versao: rascunho_id ? versao : null };
  if (operacao === "salvar" || tipo !== "despacho") {
    const { error } = await supabase.rpc("salvar_rascunho", {
      p_perfil: ids.perfil_id,
      p_processo: ids.processo_id,
      p_tipo: tipo,
      p_texto: texto,
      ...aberta,
      p_modelo_versao: modeloVersao(dados),
    });
    if (error) return { mensagem: mensagemDeErro(error) };
    refresh();
    return { ok: true, mensagem: "Minuta salva. Só a sua área vê." };
  }
  // Finalizar numa única operação no banco: confere a minuta aberta, registra o despacho com
  // o texto desta tela, em nome de quem finaliza, e apaga a minuta. Nunca o texto de outra pessoa.
  const { error } = await supabase.rpc("finalizar_despacho", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_texto: texto,
    ...aberta,
    p_modelo_versao: modeloVersao(dados),
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Despacho finalizado e incluído no processo." };
}

/**
 * Editor em tela inteira (Figma etapa 2): Salvar grava a mesma minuta, com a formatação, e o
 * editor continua aberto. Devolve a nova versão para o próximo Salvar; se falhar, nada muda na
 * tela (o texto fica no editor para tentar de novo).
 */
export async function salvarMinutaFormatada(entrada: {
  perfil_id: string;
  processo_id: string;
  tipo: "despacho" | "oficio_resposta";
  rascunho_id: string | null;
  versao: number | null;
  /** JSON do editor, em texto (chega ao servidor como dado puro, sem objetos do navegador). */
  conteudo: string;
}): Promise<{ ok: true; id: string; versao: number; texto: string } | { ok: false; mensagem: string }> {
  const dados = new FormData();
  dados.set("perfil_id", entrada.perfil_id);
  dados.set("processo_id", entrada.processo_id);
  const { ids, supabase, erro } = await preparar(dados);
  if (!ids) return { ok: false, mensagem: erro?.mensagem ?? "Pedido inválido." };
  const r = z
    .object({
      tipo: z.enum(["despacho", "oficio_resposta"]),
      rascunho_id: z.uuid().nullable(),
      versao: z.number().int().positive().nullable(),
    })
    .safeParse(entrada);
  let conteudo: unknown = null;
  try {
    conteudo = typeof entrada.conteudo === "string" && entrada.conteudo.length <= 1_000_000 ? JSON.parse(entrada.conteudo) : null;
  } catch {
    conteudo = null;
  }
  if (!r.success || !conteudoValido(conteudo)) return { ok: false, mensagem: "Não foi possível salvar: formatação inválida." };
  // O texto simples sai da formatação aqui no servidor: é o mesmo que a busca e a finalização usam.
  const texto = textoDe(conteudo).slice(0, 100000);
  if (texto.length < 3) return { ok: false, mensagem: "Escreva o texto antes de salvar." };
  const { data, error } = await supabase.rpc("salvar_minuta_formatada", {
    p_perfil: ids.perfil_id,
    p_processo: ids.processo_id,
    p_tipo: r.data.tipo,
    p_texto: texto,
    p_conteudo: conteudo,
    p_rascunho: r.data.rascunho_id,
    p_versao: r.data.rascunho_id ? r.data.versao : null,
  });
  if (error) return { ok: false, mensagem: mensagemDeErro(error) };
  const salvo = data as { id: string; versao: number };
  refresh();
  return { ok: true, id: salvo.id, versao: salvo.versao, texto: texto.trim() };
}
