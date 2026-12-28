"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { MENSAGEM_INICIO } from "@/lib/importacao";
import { lerOrganogramaColado, textoDaProposta } from "@/lib/organograma-ente";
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
  const lista = setores.map(({ sigla, nome, superior }) => ({ sigla, nome, superior }));
  // Lista vinda da leitura por IA (I3 do PR #35): mesma gravação, e a importação fica como aplicada.
  const importacao = z.uuid().safeParse(dados.get("importacao_id"));
  const { data, error } = importacao.success
    ? await supabase.rpc("aplicar_importacao_ente", { p_importacao: importacao.data, p_ente: ente.data, p_setores: lista })
    : await supabase.rpc("importar_setores_ente", { p_ente: ente.data, p_setores: lista });
  if (error) return { mensagem: mensagemDeErro(error) };
  const r = data as { ok?: boolean; erro?: string; novos: number; atualizados: number };
  if (r.ok === false) return { mensagem: MENSAGEM_INICIO[r.erro ?? ""] ?? mensagemDeErro({ hint: r.erro }) };
  refresh();
  return { ok: true, mensagem: `${r.novos} setores novos, ${r.atualizados} atualizados.` };
}

// ---------------------------------------------------------------- leitura por IA (I3 do PR #35)
// Mesma importação com IA da implantação: envio, verificação e leitura pelas ações de
// importacao-acoes (genéricas pelo id). Aqui só o que é do ente: criar e trazer a proposta.

export async function criarImportacaoEnte(entrada: { ente_id: string }): Promise<{ ok: true; id: string } | { ok: false; mensagem: string }> {
  await obterSessaoLiame();
  const r = z.uuid().safeParse(entrada.ente_id);
  if (!r.success) return { ok: false, mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("criar_importacao_ente", { p_ente: r.data });
  if (error) return { ok: false, mensagem: mensagemDeErro(error) };
  const d = data as { ok: boolean; erro?: string; id?: string };
  if (!d.ok || !d.id) return { ok: false, mensagem: MENSAGEM_INICIO[d.erro ?? ""] ?? mensagemDeErro({ hint: d.erro }) };
  return { ok: true, id: d.id };
}

/** Situação da leitura e, quando pronta, a lista proposta no formato do "Colar" (só nomes de setor). */
export async function propostaDoEnte(entrada: { importacao_id: string }): Promise<{ situacao: string | null; texto?: string }> {
  await obterSessaoLiame();
  const r = z.uuid().safeParse(entrada.importacao_id);
  if (!r.success) return { situacao: null };
  const supabase = await criarClienteServidor();
  const { data } = await supabase.from("importacao").select("situacao, proposta, ente_id").eq("id", r.data).maybeSingle();
  if (!data?.ente_id) return { situacao: null };
  const caixas = (data.proposta as { caixas?: { ref: string; nome: string; sigla_sugerida: string; ligada_a_ref: string | null }[] } | null)?.caixas;
  return { situacao: data.situacao as string, texto: data.situacao === "proposta" && caixas ? textoDaProposta(caixas) : undefined };
}
