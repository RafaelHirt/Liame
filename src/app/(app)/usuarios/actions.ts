"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { conferirEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

async function exigirAdmin(dados: FormData) {
  const s = await obterSessao({ uso: "estrutura" });
  // Formulário aberto em outra entidade (troca em outra aba): nada é gravado.
  const trocou = conferirEntidade(dados, s);
  if (trocou) return { erro: trocou };
  if (!s.eAdmin) return { erro: { mensagem: "Só a administração da entidade altera perfis." } as EstadoForm };
  return { sessao: s };
}

const transferencia = z.object({
  perfil_id: z.uuid(),
  area_id: z.union([z.uuid(), z.literal("")]),
});

/**
 * Transfere a lotação de um perfil para outra área (ou para o nível da entidade).
 * É assim que se troca uma diretoria: transfere-se o perfil e só então a área antiga é desativada.
 */
export async function transferirLotacao(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = transferencia.safeParse({ perfil_id: dados.get("perfil_id"), area_id: dados.get("area_id") ?? "" });
  if (!r.success) return { mensagem: "Escolha a nova lotação." };

  const supabase = await criarClienteServidor();
  let unidadeId: string | null = null;
  if (r.data.area_id) {
    const { data: area } = await supabase
      .from("vw_area")
      .select("unidade_id, disponivel")
      .eq("id", r.data.area_id)
      .eq("entidade_id", sessao.entidade.id)
      .maybeSingle();
    if (!area) return { mensagem: "Área não encontrada." };
    if (!area.disponivel) return { mensagem: "A área escolhida está inativa ou numa unidade inativa." };
    unidadeId = area.unidade_id as string | null;
  }

  const { data, error } = await supabase
    .from("perfil")
    .update({ area_id: r.data.area_id || null, unidade_id: unidadeId })
    .eq("id", r.data.perfil_id)
    .eq("entidade_id", sessao.entidade.id)
    .select("id");
  if (error) {
    return {
      mensagem:
        error.code === "23514" && !r.data.area_id
          ? "Este papel exige uma área de lotação."
          : mensagemDeErro(error),
    };
  }
  if (!data?.length) return { mensagem: "Perfil não encontrado ou sem permissão." };
  refresh();
  return { ok: true, mensagem: "Lotação transferida." };
}

const alternar = z.object({
  perfil_id: z.uuid(),
  ativo: z.enum(["true", "false"]).transform((v) => v === "true"),
});

/** Ativa ou desativa um perfil. Nunca apaga: o histórico continua apontando para ele. */
export async function alternarPerfil(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = alternar.safeParse({ perfil_id: dados.get("perfil_id"), ativo: dados.get("ativo") });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const proprioAdmin = sessao.perfisNaEntidade.some((p) => p.id === r.data.perfil_id && p.papel === "admin_entidade");
  if (proprioAdmin && !r.data.ativo) return { mensagem: "Você não pode desativar o próprio perfil de administração." };

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from("perfil")
    .update({ ativo: r.data.ativo })
    .eq("id", r.data.perfil_id)
    .eq("entidade_id", sessao.entidade.id)
    .select("id");
  if (error) {
    // Reativar com a lotação antiga desativada: orienta a transferir antes.
    if (r.data.ativo && (error.hint === "area_inativa" || error.hint === "unidade_inativa")) {
      return { mensagem: "A lotação deste perfil está inativa. Transfira para uma área ativa antes de reativar." };
    }
    return { mensagem: mensagemDeErro(error) };
  }
  if (!data?.length) return { mensagem: "Perfil não encontrado ou sem permissão." };
  refresh();
  return { ok: true };
}
