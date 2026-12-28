"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { MOTIVOS } from "@/lib/entrada";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const esquemaSimular = z.object({
  entidade_id: z.uuid(),
  para_unidade_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
  orgao_id: z.uuid({ message: "Escolha o órgão que envia." }),
  remetente_nome: z.string().trim().min(2, "Informe o nome de quem envia.").max(120),
  remetente_email: z.email({ message: "Informe um e-mail fictício válido." }).max(200),
  // Mesmos limites do Iniciar processo (I1 da auditoria do PR #20).
  assunto: z.string().trim().min(3, "Informe o assunto.").max(200, "Assunto com até 200 caracteres."),
  numero_documento: z.string().trim().max(80, "Nº do documento com até 80 caracteres.").transform((v) => v || null),
  texto: z.string().trim().min(10, "Escreva o texto do ofício (fictício).").max(100000),
  numero_processo_ente: z.string().trim().max(60, "Nº do processo no ente com até 60 caracteres.").transform((v) => v || null),
});

/**
 * Simular o envio do órgão (administração da entidade ou equipe Liame). O banco recusa sem a
 * simulação ligada e confere quem pode. Depois de enviar, volta para onde a pessoa estava.
 */
export async function simularMensagem(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const r = esquemaSimular.safeParse({
    entidade_id: dados.get("entidade_id"),
    para_unidade_id: dados.get("para_unidade_id") ?? "",
    orgao_id: dados.get("orgao_id"),
    remetente_nome: dados.get("remetente_nome"),
    remetente_email: dados.get("remetente_email"),
    assunto: dados.get("assunto"),
    numero_documento: dados.get("numero_documento") ?? "",
    texto: dados.get("texto"),
    numero_processo_ente: dados.get("numero_processo_ente") ?? "",
  });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("simular_mensagem", {
    p_entidade: r.data.entidade_id,
    p_para_unidade: r.data.para_unidade_id,
    p_orgao: r.data.orgao_id,
    p_remetente_nome: r.data.remetente_nome,
    p_remetente_email: r.data.remetente_email,
    p_assunto: r.data.assunto,
    p_numero_documento: r.data.numero_documento,
    p_numero_processo_ente: r.data.numero_processo_ente,
    p_texto: r.data.texto,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  const volta = String(dados.get("volta") ?? "");
  redirect(volta.startsWith("/") && !volta.startsWith("//") ? `${volta}${volta.includes("?") ? "&" : "?"}enviada=1` : "/entrada?enviada=1");
}

/** "Não é processo": um clique no motivo encerra, sem formulário nem confirmação (I5). */
export async function marcarNaoProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessao();
  const r = z
    .object({ perfil_id: z.uuid(), mensagem_id: z.uuid(), motivo: z.enum(MOTIVOS.map(([m]) => m) as [string, ...string[]]) })
    .safeParse({ perfil_id: dados.get("perfil_id"), mensagem_id: dados.get("mensagem_id"), motivo: dados.get("motivo") });
  if (!r.success) return { mensagem: "Pedido inválido." };
  if (perfilDeOutraEntidade(s, r.data.perfil_id)) return { mensagem: AVISO_ENTIDADE_TROCADA };
  const supabase = await criarClienteServidor(r.data.perfil_id);
  const { error } = await supabase.rpc("marcar_nao_processo", {
    p_perfil: r.data.perfil_id,
    p_mensagem: r.data.mensagem_id,
    p_motivo: r.data.motivo,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Registrado: não é processo." };
}

/**
 * Número de novas para o menu, pelo perfil da tela (I6 da reauditoria do PR #20). O banco confere
 * que é o perfil em uso e que ele confere; senão null.
 */
export async function contarNovas(perfilId: string): Promise<number | null> {
  const r = z.uuid().safeParse(perfilId);
  if (!r.success) return null;
  const s = await obterSessao();
  if (!s.perfisNaEntidade.some((p) => p.id === r.data)) return null;
  const { data } = await (await criarClienteServidor(r.data)).rpc("entrada_novas", { p_entidade: s.entidade.id });
  return (data as number | null) ?? null;
}
