"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { mensagemDeErro } from "@/lib/erros";
import { vencidaNoServidor, type RespostaLeituras } from "@/lib/acompanhar-leituras";
import { MENSAGEM_INICIO, prazoDe, type Pendencia } from "@/lib/importacao";
import { verificarArquivos } from "@/lib/importacao-servidor";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { LIMITE_ARQUIVO, TIPOS_ACEITOS } from "../../../../../../supabase/functions/_shared/importacao";

// Ações da importação com IA (Fase 2.5i). O banco confere permissão, entidade e situação em cada
// função; aqui só a forma dos dados. Os arquivos vão do navegador direto ao Storage privado, no
// caminho que o banco definiu; antes de fechar o envio, o servidor do Liame verifica os bytes
// armazenados (B2 da auditoria do PR #13). Nenhum conteúdo de documento volta nas respostas.

export type ResultadoImportacao =
  | { ok: true; mensagem?: string; id?: string; caminho?: string; anterior?: string | null; conflitos?: undefined }
  | { ok: false; mensagem: string; conflitos?: Pendencia[]; motivo?: string; seguir?: boolean };

const uuid = z.uuid();
const falha = (mensagem: string, conflitos?: Pendencia[]): ResultadoImportacao => ({ ok: false, mensagem, conflitos });
type Resposta = { ok: boolean; erro?: string; [k: string]: unknown } | null;

function recusa(error: Parameters<typeof mensagemDeErro>[0] | null, data: unknown): ResultadoImportacao | null {
  if (error) return falha(mensagemDeErro(error));
  const r = data as Resposta;
  if (r && r.ok === false) {
    const conflitos = r.conflitos as Pendencia[] | undefined;
    if (conflitos?.length) return falha("Há itens para corrigir antes de aplicar.", conflitos);
    return falha(MENSAGEM_INICIO[r.erro ?? ""] ?? mensagemDeErro({ hint: r.erro }));
  }
  return null;
}

async function cliente() {
  await obterSessaoLiame();
  return criarClienteServidor();
}

export async function criarImportacao(entrada: { entidade_id: string; unidade_id: string | null; criar_unidade: boolean }): Promise<ResultadoImportacao> {
  const r = z.object({ entidade_id: uuid, unidade_id: uuid.nullable(), criar_unidade: z.boolean() }).safeParse(entrada);
  if (!r.success) return falha("Escolha onde importar.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("criar_importacao", {
    p_entidade: r.data.entidade_id,
    p_unidade: r.data.unidade_id,
    p_criar_unidade: r.data.criar_unidade,
  });
  return recusa(error, data) ?? { ok: true, id: (data as { id: string }).id };
}

export async function adicionarArquivo(entrada: {
  importacao_id: string;
  papel: string;
  nome: string;
  tipo: string;
  bytes: number;
  sha256: string;
  paginas_originais?: number;
  paginas_retiradas?: number[];
}): Promise<ResultadoImportacao> {
  const r = z
    .object({
      importacao_id: uuid,
      papel: z.enum(["organograma", "cargos"]),
      nome: z.string().max(400),
      tipo: z.enum(TIPOS_ACEITOS),
      bytes: z.number().int().min(1).max(LIMITE_ARQUIVO),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      paginas_originais: z.number().int().min(1).max(1000).optional(),
      paginas_retiradas: z.array(z.number().int().min(1).max(1000)).max(999).optional(),
    })
    .safeParse(entrada);
  if (!r.success) return falha("Arquivo inválido: PDF, PNG, JPG ou WEBP de até 20 MB.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("adicionar_arquivo", {
    p_importacao: r.data.importacao_id,
    p_papel: r.data.papel,
    p_nome: r.data.nome,
    p_tipo: r.data.tipo,
    p_bytes: r.data.bytes,
    p_sha256: r.data.sha256,
    p_paginas_originais: r.data.paginas_originais ?? null,
    p_paginas_retiradas: r.data.paginas_retiradas ?? [],
  });
  const x = recusa(error, data);
  if (x) return x;
  const d = data as { id: string; caminho: string };
  return { ok: true, id: d.id, caminho: d.caminho };
}

/** Fecha o envio e, se não houver leitura anterior do mesmo conjunto, já pede a leitura. */
export async function confirmarEnvio(entrada: { importacao_id: string }): Promise<ResultadoImportacao> {
  const r = uuid.safeParse(entrada.importacao_id);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  // Verificação independente do navegador, sobre o que ficou no armazenamento (B2).
  const { data: arquivos, error: e } = await supabase
    .from("importacao_arquivo")
    .select("id, caminho, tipo, bytes, sha256")
    .eq("importacao_id", r.data)
    .is("removido_em", null)
    .is("verificado_em", null);
  if (e) return falha("Não foi possível conferir os arquivos. Tente de novo.");
  const problema = await verificarArquivos(arquivos ?? []);
  if (problema) return falha(MENSAGEM_INICIO[problema] ?? "Não foi possível conferir os arquivos. Tente de novo.");
  const { data, error } = await supabase.rpc("confirmar_envio", { p_importacao: r.data });
  const x = recusa(error, data);
  if (x) return x;
  const anterior = ((data as { anterior?: string | null }).anterior ?? null) as string | null;
  if (anterior) return { ok: true, anterior };
  // Envio fechado: se a leitura não começar, a tela da importação mostra o motivo e oferece ler de novo.
  const leitura = await lerImportacao({ importacao_id: r.data });
  return leitura.ok ? leitura : { ...leitura, seguir: true };
}

/** Pede a leitura à Edge Function com o token desta sessão (ela confere tudo de novo no banco). */
export async function lerImportacao(entrada: { importacao_id: string }): Promise<ResultadoImportacao> {
  const r = uuid.safeParse(entrada.importacao_id);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.functions.invoke("ler-importacao", { body: { importacao_id: r.data } });
  if (error) {
    let erro = "";
    try {
      const corpo = (await (error as { context?: Response }).context?.json()) as { erro?: string } | undefined;
      erro = corpo?.erro ?? "";
    } catch {
      // resposta sem JSON
    }
    refresh();
    return {
      ok: false,
      mensagem: MENSAGEM_INICIO[erro] ?? "O serviço de leitura não respondeu. Tente de novo em instantes.",
      motivo: MENSAGEM_INICIO[erro] ? erro : "servico",
    };
  }
  void data;
  refresh();
  return { ok: true, mensagem: "Lendo o documento…" };
}

export async function reaproveitarLeitura(entrada: { importacao_id: string; anterior: string }): Promise<ResultadoImportacao> {
  const r = z.object({ importacao_id: uuid, anterior: uuid }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("reaproveitar_leitura", { p_importacao: r.data.importacao_id, p_anterior: r.data.anterior });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Leitura anterior usada (sem nova cobrança)." };
}

/**
 * Situação de várias leituras numa consulta só, para a lista de unidades (reauditorias do PR #14).
 * `vencida` é decidida aqui, com o horário em que a consulta começou: só é verdadeira se a leitura
 * continuava pendente numa consulta iniciada depois do prazo. Falha da consulta volta como
 * `ok: false` (diferente de lista vazia), para a tela manter o último estado e esperar mais.
 */
export async function situacaoImportacoes(entrada: { ids: string[] }): Promise<RespostaLeituras> {
  const r = z.object({ ids: z.array(uuid).min(1).max(20) }).safeParse(entrada);
  if (!r.success) return { ok: false };
  const supabase = await cliente();
  const inicio = Date.now();
  const { data, error } = await supabase
    .from("importacao")
    .select("id, situacao, tentativa:importacao_tentativa!importacao_tentativa_atual(prazo)")
    .in("id", r.data.ids);
  if (error || !data) return { ok: false };
  return {
    ok: true,
    itens: data.map((x) => {
      const prazo = prazoDe(x.tentativa);
      return { id: x.id as string, situacao: x.situacao as string, prazo, vencida: vencidaNoServidor(x.situacao as string, prazo, inicio) };
    }),
  };
}

/** Situação atual, para acompanhar a leitura sem recarregar a página inteira. */
export async function situacaoImportacao(entrada: { importacao_id: string }): Promise<{ situacao: string | null }> {
  const r = uuid.safeParse(entrada.importacao_id);
  if (!r.success) return { situacao: null };
  const supabase = await cliente();
  const { data } = await supabase.from("importacao").select("situacao").eq("id", r.data).maybeSingle();
  return { situacao: (data?.situacao as string | undefined) ?? null };
}

export async function salvarConferencia(entrada: { importacao_id: string; conferencia: unknown }): Promise<ResultadoImportacao> {
  const r = z.object({ importacao_id: uuid, conferencia: z.record(z.string(), z.unknown()) }).safeParse(entrada);
  if (!r.success) return falha("Pedido inválido.");
  if (JSON.stringify(r.data.conferencia).length > 400_000) return falha("Conferência grande demais.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("salvar_conferencia", { p_importacao: r.data.importacao_id, p_conferencia: r.data.conferencia });
  return recusa(error, data) ?? { ok: true };
}

const caixa = z.object({
  ref: z.string().min(1).max(60),
  nome: z.string().max(200),
  sigla: z.string().max(12),
  diretoria: z.boolean(),
  usar_existente: uuid.nullable(),
  ligada_a_ref: z.string().max(60).nullable(),
  ligada_a_id: uuid.nullable(),
});
const cargo = z.object({
  nome: z.string().max(80),
  todos: z.boolean(),
  corporativo: z.boolean(),
  unidades: z.array(uuid).max(500),
  nova_unidade: z.boolean(),
});

export async function aplicarImportacao(entrada: { importacao_id: string; itens: unknown }): Promise<ResultadoImportacao> {
  const r = z
    .object({
      importacao_id: uuid,
      itens: z.object({
        unidade: z.object({ sigla: z.string().max(12), nome: z.string().max(200) }).nullable(),
        caixas: z.array(caixa).max(400),
        cargos: z.array(cargo).max(400),
      }),
    })
    .safeParse(entrada);
  if (!r.success) return falha("A conferência tem itens inválidos. Recarregue a página.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("aplicar_importacao", { p_importacao: r.data.importacao_id, p_itens: r.data.itens });
  const x = recusa(error, data);
  if (x) return x;
  const d = data as { caixas_criadas: number; caixas_reaproveitadas: number; cargos_criados: number; unidade_id: string | null };
  refresh();
  return {
    ok: true,
    id: d.unidade_id ?? undefined,
    mensagem: `Aplicado: ${d.caixas_criadas} caixa(s) criada(s), ${d.caixas_reaproveitadas} existente(s) usada(s), ${d.cargos_criados} cargo(s) novo(s).`,
  };
}

export async function descartarImportacao(entrada: { importacao_id: string }): Promise<ResultadoImportacao> {
  const r = uuid.safeParse(entrada.importacao_id);
  if (!r.success) return falha("Pedido inválido.");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("descartar_importacao", { p_importacao: r.data });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: "Importação descartada." };
}

export async function salvarPortal(entrada: { entidade_id: string; url: string }): Promise<ResultadoImportacao> {
  const r = z.object({ entidade_id: uuid, url: z.string().trim().max(300) }).safeParse(entrada);
  if (!r.success) return falha("Use um endereço que comece com https:// (até 300 caracteres).");
  const supabase = await cliente();
  const { data, error } = await supabase.rpc("salvar_portal_transparencia", { p_entidade: r.data.entidade_id, p_url: r.data.url });
  const x = recusa(error, data);
  if (x) return x;
  refresh();
  return { ok: true, mensagem: r.data.url ? "Portal salvo." : "Portal removido." };
}

