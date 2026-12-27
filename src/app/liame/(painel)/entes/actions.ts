"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { lerOrganogramaColado } from "@/lib/organograma-ente";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";

// Ente público e organograma (cadastro da equipe Liame). O banco confere a equipe com segundo
// fator em cada função (privado.exige_equipe_liame).

export async function salvarEnte(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const r = z
    .object({
      id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
      sigla: z.string().trim().min(2, "Informe a sigla.").max(23),
      nome: z.string().trim().min(3, "Informe o nome.").max(200),
    })
    .safeParse({ id: dados.get("id") ?? "", sigla: dados.get("sigla"), nome: dados.get("nome") });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("salvar_ente", { p_id: r.data.id, p_sigla: r.data.sigla, p_nome: r.data.nome, p_ativo: true });
  if (error) return { mensagem: error.code === "23514" && !error.hint ? "Sigla em maiúsculas e números (ex.: SES-GO)." : mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Ente salvo." };
}

/** Importa a lista colada (já conferida na prévia). Setor que existe é atualizado; nada é apagado. */
export async function importarOrganogramaEnte(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  await obterSessaoLiame();
  const ente = z.uuid().safeParse(dados.get("ente_id"));
  if (!ente.success) return { mensagem: "Pedido inválido." };
  const { setores, erros } = lerOrganogramaColado(String(dados.get("texto") ?? ""));
  if (erros.length) return { mensagem: erros[0]! };
  if (!setores.length) return { mensagem: "Cole ao menos um setor." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("importar_setores_ente", {
    p_ente: ente.data,
    p_setores: setores.map(({ sigla, nome, superior }) => ({ sigla, nome, superior })),
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  const r = data as { novos: number; atualizados: number };
  refresh();
  return { ok: true, mensagem: `${r.novos} setores novos, ${r.atualizados} atualizados.` };
}
