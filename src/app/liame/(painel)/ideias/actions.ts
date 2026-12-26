"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { CATEGORIAS_IDEIA } from "@/lib/ideias";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";

// Caixa de Ideias: só a equipe Liame (a sessão confere aqui e o banco confere de novo em cada função).

export async function criarIdeia(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({
      titulo: z.string().trim().min(3, "Escreva a ideia (3 a 200 caracteres).").max(200, "Escreva a ideia (3 a 200 caracteres)."),
      categoria: z.enum(Object.keys(CATEGORIAS_IDEIA) as [string, ...string[]]),
      detalhe: z.string().trim().max(2000, "Detalhe: até 2.000 caracteres.").transform((v) => v || null),
    })
    .safeParse({ titulo: dados.get("titulo"), categoria: dados.get("categoria"), detalhe: dados.get("detalhe") ?? "" });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("criar_ideia", { p_titulo: r.data.titulo, p_categoria: r.data.categoria, p_detalhe: r.data.detalhe });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Ideia anotada." };
}

const FALHA_CHECK = "Não foi possível atualizar a ideia. Tente novamente.";

/** Check: a ideia vai para "Já implementado"; desmarcar devolve à lista. Falha volta como mensagem na própria linha. */
export async function marcarIdeia(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({ id: z.uuid(), implementada: z.enum(["sim", "nao"]) })
    .safeParse({ id: dados.get("id"), implementada: dados.get("implementada") });
  if (!r.success) return { mensagem: FALHA_CHECK };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("marcar_ideia", { p_ideia: r.data.id, p_implementada: r.data.implementada === "sim" });
  if (error) return { mensagem: error.hint === "sem_permissao" ? mensagemDeErro(error) : FALHA_CHECK };
  refresh();
  return { ok: true };
}
