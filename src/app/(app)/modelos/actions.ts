"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { clienteDoPerfil } from "@/lib/perfil-acao";

const campos = z.object({
  nome: z.string().trim().min(2, "Dê um nome ao modelo.").max(120, "O nome tem no máximo 120 caracteres."),
  texto: z.string().trim().min(3, "Escreva o texto do modelo.").max(50000),
});

export async function criarModelo(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"), { administracao: true });
  if (!perfilId) return erro ?? null;
  const tipo = z.enum(["despacho", "oficio_resposta"]).safeParse(d.get("tipo"));
  const r = campos.safeParse({ nome: d.get("nome"), texto: d.get("texto") });
  if (!tipo.success) return { mensagem: "Escolha o tipo do modelo." };
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const { error } = await supabase.rpc("criar_modelo", {
    p_perfil: perfilId,
    p_tipo: tipo.data,
    p_nome: r.data.nome,
    p_texto: r.data.texto,
    p_institucional: d.get("institucional") === "on",
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Modelo criado." };
}

/** Alterar cria uma versão nova; `versao` é a que estava na tela (o banco recusa se outra pessoa gravou antes). */
export async function alterarModelo(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"), { administracao: true });
  if (!perfilId) return erro ?? null;
  const id = z.object({ modelo_id: z.uuid(), versao: z.coerce.number().int().min(1) }).safeParse({
    modelo_id: d.get("modelo_id"),
    versao: d.get("versao"),
  });
  const r = campos.safeParse({ nome: d.get("nome"), texto: d.get("texto") });
  if (!id.success) return { mensagem: "Pedido inválido." };
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const { data, error } = await supabase.rpc("alterar_modelo", {
    p_perfil: perfilId,
    p_modelo: id.data.modelo_id,
    p_nome: r.data.nome,
    p_texto: r.data.texto,
    p_versao: id.data.versao,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: `Modelo salvo na versão ${data as number}. As minutas e documentos já feitos não mudam.` };
}

export async function ativarModelo(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"), { administracao: true });
  if (!perfilId) return erro ?? null;
  const id = z.uuid().safeParse(d.get("modelo_id"));
  if (!id.success) return { mensagem: "Pedido inválido." };
  const ativo = d.get("ativo") === "true";
  const { error } = await supabase.rpc("ativar_modelo", { p_perfil: perfilId, p_modelo: id.data, p_ativo: ativo });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: ativo ? "Modelo reativado." : "Modelo desativado." };
}
