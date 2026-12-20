"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { clienteDoPerfil } from "@/lib/perfil-acao";

const nome = z.string().trim().min(2, "Dê um nome ao grupo.").max(60, "O nome tem no máximo 60 caracteres.");

export async function criarGrupo(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"));
  if (!perfilId) return erro ?? null;
  const r = nome.safeParse(d.get("nome") ?? "");
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const { error } = await supabase.rpc("criar_grupo_acompanhamento", { p_perfil: perfilId, p_nome: r.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Grupo criado." };
}

/** Renomeia e ativa/desativa um grupo; os processos do grupo continuam nele. */
export async function alterarGrupo(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"));
  if (!perfilId) return erro ?? null;
  const id = z.uuid().safeParse(d.get("grupo_id"));
  const r = nome.safeParse(d.get("nome") ?? "");
  if (!id.success) return { mensagem: "Pedido inválido." };
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const ativo = d.get("ativo") === "true";
  const { error } = await supabase.rpc("alterar_grupo_acompanhamento", { p_perfil: perfilId, p_grupo: id.data, p_nome: r.data, p_ativo: ativo });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Grupo atualizado." };
}
