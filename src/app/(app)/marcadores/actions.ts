"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { CORES_MARCADOR } from "@/lib/ferramentas";
import { clienteDoPerfil } from "@/lib/perfil-acao";

const campos = z.object({
  nome: z.string().trim().min(2, "Dê um nome ao marcador.").max(40, "O nome tem no máximo 40 caracteres."),
  cor: z.enum(CORES_MARCADOR as [string, ...string[]], { message: "Escolha a cor." }),
});

export async function criarMarcador(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"));
  if (!perfilId) return erro ?? null;
  const r = campos.safeParse({ nome: d.get("nome"), cor: d.get("cor") });
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const { error } = await supabase.rpc("criar_marcador", { p_perfil: perfilId, p_nome: r.data.nome, p_cor: r.data.cor });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Marcador criado." };
}

export async function alterarMarcador(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"));
  if (!perfilId) return erro ?? null;
  const id = z.uuid().safeParse(d.get("marcador_id"));
  const r = campos.safeParse({ nome: d.get("nome"), cor: d.get("cor") });
  if (!id.success) return { mensagem: "Pedido inválido." };
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const { error } = await supabase.rpc("alterar_marcador", { p_perfil: perfilId, p_marcador: id.data, p_nome: r.data.nome, p_cor: r.data.cor });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Marcador alterado. O histórico guarda o nome e a cor antigos." };
}

export async function ativarMarcador(_: EstadoForm, d: FormData): Promise<EstadoForm> {
  const { perfilId, supabase, erro } = await clienteDoPerfil(d.get("perfil_id"));
  if (!perfilId) return erro ?? null;
  const id = z.uuid().safeParse(d.get("marcador_id"));
  if (!id.success) return { mensagem: "Pedido inválido." };
  const ativo = d.get("ativo") === "true";
  const { error } = await supabase.rpc("ativar_marcador", { p_perfil: perfilId, p_marcador: id.data, p_ativo: ativo });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: ativo ? "Marcador reativado." : "Marcador desativado: saiu dos processos, o histórico fica." };
}
