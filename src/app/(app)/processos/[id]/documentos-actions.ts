"use server";

import { createClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { conteudoValido, MAXIMO_TEXTO, textoDe } from "@/lib/documento-formatado";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { envPublico } from "@/lib/env";
import { falhaIncerta, mensagemDeErro } from "@/lib/erros";
import { obterSessao } from "@/lib/sessao";
import { CABECALHO_PERFIL, criarClienteServidor } from "@/lib/supabase/server";

// Documentos (docs/PLANO-documentos.md): minutas com Assunto e Para, assinatura (com a senha de
// novo), bloco de assinatura, envio só assinado e concluir o processo. O banco confere tudo.

export type Resultado = { ok: true; mensagem?: string; situacao?: "minuta" | "aguardando_assinatura" | "assinado"; versao?: number } | { ok: false; mensagem: string };
export type ResultadoSalvar = { ok: true; id: string; versao: number; texto: string } | { ok: false; mensagem: string; incerto?: boolean };

const uuid = z.uuid();
const versao = z.number().int().positive();

/** O perfil é da pessoa e atua (tem área); devolve o cliente com o perfil em uso. */
async function perfilDaSessao(perfilId: unknown) {
  const r = uuid.safeParse(perfilId);
  if (!r.success) return { erro: "Pedido inválido." };
  const s = await obterSessao();
  if (perfilDeOutraEntidade(s, r.data)) return { erro: AVISO_ENTIDADE_TROCADA };
  if (!perfisAtuantes(s).some((p) => p.id === r.data)) return { erro: "Seu perfil não tramita processos." };
  return { s, perfilId: r.data, supabase: await criarClienteServidor(r.data) };
}

const falha = (error: { code?: string; hint?: string; message?: string } | null): Resultado => ({ ok: false, mensagem: mensagemDeErro(error) });

export async function salvarMinuta(entrada: {
  perfil_id: string;
  processo_id: string;
  tipo: "despacho" | "oficio" | "oficio_resposta";
  rascunho_id: string | null;
  versao: number | null;
  /** JSON do editor, em texto. */
  conteudo: string;
  operacao?: string;
  pendentes?: string[];
  assunto: string;
  para_setor: string | null;
  para_areas: string[];
  modelo_versao?: string | null;
}): Promise<ResultadoSalvar> {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase) return { ok: false, mensagem: p.erro ?? "Pedido inválido." };
  const r = z
    .object({
      processo_id: uuid,
      tipo: z.enum(["despacho", "oficio", "oficio_resposta"]),
      rascunho_id: uuid.nullable(),
      versao: versao.nullable(),
      assunto: z.string().max(200, "Assunto com até 200 caracteres."),
      para_setor: uuid.nullable(),
      para_areas: z.array(uuid).max(20),
      modelo_versao: uuid.nullable().optional(),
    })
    .safeParse(entrada);
  if (!r.success) return { ok: false, mensagem: r.error.issues[0]?.message ?? "Pedido inválido." };
  let conteudo: unknown = null;
  try {
    conteudo = typeof entrada.conteudo === "string" && entrada.conteudo.length <= 1_000_000 ? JSON.parse(entrada.conteudo) : null;
  } catch {
    conteudo = null;
  }
  if (!conteudoValido(conteudo)) return { ok: false, mensagem: "Não foi possível salvar: formatação inválida." };
  const previa = textoDe(conteudo);
  if (previa.length < 3) return { ok: false, mensagem: "Escreva o texto antes de salvar." };
  if (previa.length > MAXIMO_TEXTO) {
    return { ok: false, mensagem: `O documento passou do tamanho máximo (${MAXIMO_TEXTO.toLocaleString("pt-BR")} caracteres). Divida em mais de um documento.` };
  }
  const ehUuid = (v: unknown): v is string => uuid.safeParse(v).success;
  const { data, error } = await p.supabase.rpc("salvar_minuta_formatada", {
    p_perfil: p.perfilId,
    p_processo: r.data.processo_id,
    p_tipo: r.data.tipo,
    p_conteudo: conteudo,
    p_rascunho: r.data.rascunho_id,
    p_versao: r.data.rascunho_id ? r.data.versao : null,
    p_modelo_versao: r.data.modelo_versao ?? null,
    p_operacao: ehUuid(entrada.operacao) ? entrada.operacao : null,
    p_pendentes: Array.isArray(entrada.pendentes) && entrada.pendentes.some(ehUuid) ? entrada.pendentes.filter(ehUuid).slice(-100) : null,
    p_com_dados: true,
    p_assunto: r.data.assunto.trim() || null,
    p_para_setor: r.data.tipo === "despacho" ? null : r.data.para_setor,
    p_para_areas: r.data.tipo === "despacho" && r.data.para_areas.length ? r.data.para_areas : null,
  });
  if (error) return { ok: false, mensagem: mensagemDeErro(error), ...(falhaIncerta(error) ? { incerto: true } : {}) };
  const salvo = data as { id: string; versao: number; texto: string };
  return { ok: true, id: salvo.id, versao: salvo.versao, texto: salvo.texto };
}

/** Atualiza a página do processo (depois de Salvar e sair, por exemplo). */
export async function atualizarProcesso(): Promise<void> {
  refresh();
}

export async function excluirMinuta(entrada: { perfil_id: string; rascunho_id: string; versao: number }): Promise<Resultado> {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase) return { ok: false, mensagem: p.erro ?? "Pedido inválido." };
  if (!uuid.safeParse(entrada.rascunho_id).success || !versao.safeParse(entrada.versao).success) return { ok: false, mensagem: "Pedido inválido." };
  const { error } = await p.supabase.rpc("excluir_rascunho", { p_perfil: p.perfilId, p_rascunho: entrada.rascunho_id, p_versao: entrada.versao });
  if (error) return falha(error);
  refresh();
  return { ok: true, mensagem: "Minuta excluída." };
}

export async function pedirAssinaturas(entrada: { perfil_id: string; rascunho_id: string; versao: number; perfis: string[] }): Promise<Resultado> {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase) return { ok: false, mensagem: p.erro ?? "Pedido inválido." };
  const r = z.object({ rascunho_id: uuid, versao, perfis: z.array(uuid).min(1, "Escolha quem vai assinar.").max(10) }).safeParse(entrada);
  if (!r.success) return { ok: false, mensagem: r.error.issues[0]?.message ?? "Pedido inválido." };
  const { error } = await p.supabase.rpc("pedir_assinaturas", { p_perfil: p.perfilId, p_rascunho: r.data.rascunho_id, p_versao: r.data.versao, p_perfis: r.data.perfis });
  if (error) return falha(error);
  refresh();
  return { ok: true, mensagem: r.data.perfis.length > 1 ? "Documento no bloco de assinatura." : "Assinatura pedida." };
}

/**
 * Assinar pede a senha de novo (P4). O servidor abre uma sessão só com a senha digitada, assina
 * com ela (o banco exige sessão aberta com senha há até 5 minutos) e a encerra em seguida. A senha
 * não fica guardada nem vai para registro algum.
 */
export async function assinarMinuta(entrada: { perfil_id: string; rascunho_id: string; versao: number; senha: string }): Promise<Resultado> {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase) return { ok: false, mensagem: p.erro ?? "Pedido inválido." };
  const r = z.object({ rascunho_id: uuid, versao, senha: z.string().min(1, "Digite a sua senha.").max(200) }).safeParse(entrada);
  if (!r.success) return { ok: false, mensagem: r.error.issues[0]?.message ?? "Pedido inválido." };
  if (!p.s.email) return { ok: false, mensagem: "Não foi possível confirmar a sua senha. Entre de novo e tente outra vez." };
  // 1. Pede a confirmação com a sessão em uso (código de uso único para esta minuta e versão).
  const { data: codigo, error: erroPreparo } = await p.supabase.rpc("preparar_assinatura", {
    p_perfil: p.perfilId,
    p_rascunho: r.data.rascunho_id,
    p_versao: r.data.versao,
  });
  if (erroPreparo || typeof codigo !== "string") return erroPreparo ? falha(erroPreparo) : { ok: false, mensagem: "Pedido inválido." };
  // 2. Confere a senha abrindo uma sessão nova, só para assinar (nada é guardado em cookie).
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: chave } = envPublico();
  const semGuardar = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
  const auth = createClient(url, chave, { auth: semGuardar });
  const { data: entrou, error: erroSenha } = await auth.auth.signInWithPassword({ email: p.s.email, password: r.data.senha });
  if (erroSenha || !entrou.session) return { ok: false, mensagem: "Senha incorreta. Confira e tente de novo." };
  const assinante = createClient(url, chave, {
    auth: semGuardar,
    global: { headers: { Authorization: `Bearer ${entrou.session.access_token}`, [CABECALHO_PERFIL]: p.perfilId } },
  });
  try {
    if (entrou.user.id !== p.s.userId) return { ok: false, mensagem: "A senha é de outra conta." };
    // 3. Assina com o código; o banco confere sessão nova, senha depois do pedido e uso único.
    const { data, error } = await assinante.rpc("assinar_minuta", {
      p_perfil: p.perfilId,
      p_rascunho: r.data.rascunho_id,
      p_versao: r.data.versao,
      p_confirmacao: codigo,
    });
    if (error) return falha(error);
    refresh();
    const feito = (data ?? {}) as { situacao?: "minuta" | "aguardando_assinatura" | "assinado"; versao?: number };
    return {
      ok: true,
      situacao: feito.situacao,
      versao: feito.versao,
      mensagem: feito.situacao === "assinado" ? "Documento assinado." : "Sua assinatura foi registrada. Faltam outras pessoas do bloco.",
    };
  } finally {
    // Encerra a sessão aberta só para assinar. A assinatura (se feita) não se repete aqui.
    await encerrarSessaoDeAssinatura(auth, assinante);
  }
}

/**
 * Encerra a sessão temporária da assinatura (I2): primeiro pelo Auth; se falhar (erro devolvido ou
 * exceção), pede ao banco para apagar essa sessão. Não registra senha nem token.
 */
type Cliente = ReturnType<typeof createClient<any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function encerrarSessaoDeAssinatura(auth: Cliente, assinante: Cliente): Promise<void> {
  try {
    const { error } = await auth.auth.signOut({ scope: "local" });
    if (!error) return;
  } catch {
    // segue para a recuperação
  }
  try {
    const { error } = await assinante.rpc("encerrar_sessao_assinatura");
    if (!error) return;
  } catch {
    // registra abaixo, sem dados sensíveis
  }
  console.error("Assinatura: não foi possível encerrar a sessão temporária; ela expira sozinha.");
}

export async function cancelarAssinatura(entrada: { perfil_id: string; rascunho_id: string; versao: number }): Promise<Resultado> {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase) return { ok: false, mensagem: p.erro ?? "Pedido inválido." };
  if (!uuid.safeParse(entrada.rascunho_id).success || !versao.safeParse(entrada.versao).success) return { ok: false, mensagem: "Pedido inválido." };
  const { data, error } = await p.supabase.rpc("cancelar_assinatura", { p_perfil: p.perfilId, p_rascunho: entrada.rascunho_id, p_versao: entrada.versao });
  if (error) return falha(error);
  return { ok: true, situacao: "minuta", versao: typeof data === "number" ? data : undefined, mensagem: "Assinatura cancelada. O documento voltou a ser minuta." };
}

export async function enviarMinuta(entrada: { perfil_id: string; rascunho_id: string; versao: number; manter_aberto: boolean }): Promise<Resultado> {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase) return { ok: false, mensagem: p.erro ?? "Pedido inválido." };
  const r = z.object({ rascunho_id: uuid, versao, manter_aberto: z.boolean() }).safeParse(entrada);
  if (!r.success) return { ok: false, mensagem: "Pedido inválido." };
  const { error } = await p.supabase.rpc("enviar_minuta", {
    p_perfil: p.perfilId,
    p_rascunho: r.data.rascunho_id,
    p_versao: r.data.versao,
    p_manter_aberto: r.data.manter_aberto,
  });
  if (error) return falha(error);
  refresh();
  return { ok: true, mensagem: "Documento enviado." };
}

/** Concluir o processo (diretoria), separado do envio do ofício; pendências pedem justificativa. */
export async function concluirProcessoInteiro(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const p = await perfilDaSessao(dados.get("perfil_id"));
  if (!p.supabase) return { mensagem: p.erro ?? "Pedido inválido." };
  const r = z
    .object({ processo_id: uuid, justificativa: z.string().trim().max(5000) })
    .safeParse({ processo_id: dados.get("processo_id"), justificativa: dados.get("justificativa") ?? "" });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const { error } = await p.supabase.rpc("concluir_processo", {
    p_perfil: p.perfilId,
    p_processo: r.data.processo_id,
    p_justificativa: r.data.justificativa || null,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Processo concluído." };
}

/** Consultar o processo dentro do editor: lê o documento com registro de acesso (ler_documento). */
export async function lerParaConsulta(entrada: { perfil_id: string; processo_id: string; documento_id: string }) {
  const p = await perfilDaSessao(entrada.perfil_id);
  if (!p.supabase || !uuid.safeParse(entrada.processo_id).success || !uuid.safeParse(entrada.documento_id).success) {
    return { ok: false as const, mensagem: p.erro ?? "Pedido inválido." };
  }
  const { data, error } = await p.supabase.rpc("ler_documento_formatado", {
    p_processo: entrada.processo_id,
    p_documento: entrada.documento_id,
    p_perfil: p.perfilId,
  });
  if (error) return { ok: false as const, mensagem: mensagemDeErro(error) };
  const d = data as { texto: string; conteudo: unknown } | null;
  return { ok: true as const, texto: d?.texto ?? "", conteudo: d?.conteudo ?? null };
}
