"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { perfisAtuantes } from "@/lib/atuacao";
import { TIPOS_DEMANDA } from "@/lib/demanda";
import { mensagemDeErro } from "@/lib/erros";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const esquema = z
  .object({
    perfil_id: z.uuid(),
    unidade_id: z.uuid({ message: "Escolha a unidade." }),
    tipo: z.enum(TIPOS_DEMANDA, { message: "Escolha o tipo de demanda." }),
    assunto: z.string().trim().min(3, "Informe o assunto.").max(200),
    objeto: opcional(2000),
    // Processo interno: sem prazo é permitido. Ofício do ente: o banco exige o prazo.
    prazo_tipo: z.enum(["sem", "corridos", "uteis", "data_fixa"]),
    prazo_dias: z.coerce.number().int().optional(),
    prazo_data: z.union([z.iso.date(), z.literal("")]).optional(),
    areas: z.array(z.uuid()).max(20),
    risco: opcional(500),
  })
  .superRefine((v, ctx) => {
    if (v.prazo_tipo === "data_fixa" && !v.prazo_data) ctx.addIssue({ code: "custom", message: "Informe a data final do prazo." });
    if ((v.prazo_tipo === "corridos" || v.prazo_tipo === "uteis") && !(v.prazo_dias && v.prazo_dias >= 1 && v.prazo_dias <= 365))
      ctx.addIssue({ code: "custom", message: "Prazo em dias: de 1 a 365." });
  });

/**
 * Inicia o processo. Sem mensagem: processo interno, na área de quem cria (sem órgão nem número;
 * prazo opcional). A partir do ofício da Entrada: órgão, número e texto vêm da mensagem guardada.
 */
export async function autuarProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessao();
  const r = esquema.safeParse({
    perfil_id: dados.get("perfil_id"),
    unidade_id: dados.get("unidade_id"),
    tipo: dados.get("tipo"),
    assunto: dados.get("assunto"),
    objeto: dados.get("objeto") ?? "",
    prazo_tipo: dados.get("prazo_tipo"),
    prazo_dias: dados.get("prazo_dias") || undefined,
    prazo_data: dados.get("prazo_data") ?? "",
    areas: dados.getAll("areas"),
    risco: dados.get("risco") ?? "",
  });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Confira os campos." };
  if (perfilDeOutraEntidade(s, r.data.perfil_id)) return { mensagem: AVISO_ENTIDADE_TROCADA };
  if (!perfisAtuantes(s).some((p) => p.id === r.data.perfil_id)) return { mensagem: "Escolha a área em que está para iniciar o processo." };

  const v = r.data;
  const supabase = await criarClienteServidor(v.perfil_id);
  // A partir de uma mensagem da Entrada: o banco usa o texto e a data da mensagem guardada (o que a
  // tela manda nesses campos é ignorado) e marca a mensagem como iniciada na mesma transação.
  // Campo ausente: autuação de sempre. Presente e inválido: recusa (I5 da auditoria do PR #20), para
  // nunca criar um processo sem o vínculo com a mensagem que lhe deu origem.
  const campoMensagem = dados.get("mensagem_id");
  const mensagem = z.uuid().safeParse(campoMensagem);
  if (campoMensagem !== null && !mensagem.success) return { mensagem: mensagemDeErro({ hint: "mensagem_invalida" }) };
  const prazoTipo = v.prazo_tipo === "sem" ? null : v.prazo_tipo;
  if (mensagem.success) {
    if (!prazoTipo) return { mensagem: "Informe o prazo do ofício." };
    const { data, error } = await supabase.rpc("autuar_mensagem", {
      p_perfil: v.perfil_id,
      p_mensagem: mensagem.data,
      p_unidade: v.unidade_id,
      p_orgao: null,
      p_tipo: v.tipo,
      p_assunto: v.assunto,
      p_objeto: v.objeto,
      p_numero_documento: null,
      p_prazo_tipo: prazoTipo,
      p_prazo_dias: v.prazo_tipo === "data_fixa" ? null : v.prazo_dias,
      p_prazo_data: v.prazo_tipo === "data_fixa" ? v.prazo_data : null,
      p_areas: v.areas,
      p_risco: v.risco,
    });
    if (error) return { mensagem: mensagemDeErro(error) };
    redirect(`/processos/${data as string}?como=${v.perfil_id}&novo=1`);
  }
  const { data, error } = await supabase.rpc("iniciar_processo", {
    p_perfil: v.perfil_id,
    p_unidade: v.unidade_id,
    p_tipo: v.tipo,
    p_assunto: v.assunto,
    p_objeto: v.objeto,
    p_prazo_tipo: prazoTipo,
    p_prazo_dias: prazoTipo === "corridos" || prazoTipo === "uteis" ? (v.prazo_dias ?? null) : null,
    p_prazo_data: prazoTipo === "data_fixa" ? v.prazo_data || null : null,
    p_risco: v.risco,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  redirect(`/processos/${data as string}?como=${v.perfil_id}&novo=1`);
}

const esquemaJuntada = z.object({ perfil_id: z.uuid(), mensagem_id: z.uuid(), processo_id: z.uuid() });

/** Junta o ofício da Entrada a um processo que já existe; o processo abre na caixa do protocolo. */
export async function juntarMensagem(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessao();
  const r = esquemaJuntada.safeParse({
    perfil_id: dados.get("perfil_id"),
    mensagem_id: dados.get("mensagem_id"),
    processo_id: dados.get("processo_id"),
  });
  if (!r.success) return { mensagem: "Confira o processo escolhido." };
  if (perfilDeOutraEntidade(s, r.data.perfil_id)) return { mensagem: AVISO_ENTIDADE_TROCADA };
  const supabase = await criarClienteServidor(r.data.perfil_id);
  const { error } = await supabase.rpc("juntar_mensagem", {
    p_perfil: r.data.perfil_id,
    p_mensagem: r.data.mensagem_id,
    p_processo: r.data.processo_id,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  redirect(`/processos/${r.data.processo_id}?como=${r.data.perfil_id}`);
}

/**
 * Busca, pelo número (do ente ou LIA), processo da entidade para juntar o ofício. Só número
 * exato: a busca não lista processos por assunto (o protocolo não vê o que não é dele).
 */
export async function buscarProcessoParaJuntar(perfilId: string, numero: string) {
  const s = await obterSessao();
  if (!z.uuid().safeParse(perfilId).success || perfilDeOutraEntidade(s, perfilId)) return [];
  const n = numero.trim().slice(0, 60);
  if (n.length < 3) return [];
  const supabase = await criarClienteServidor(perfilId);
  const { data } = await supabase.rpc("buscar_processo_por_numero", { p_perfil: perfilId, p_numero: n });
  return (data ?? []).map((p: { id: string; nup: string; numero_ente: string | null; assunto: string }) => ({ ...p, motivo: "numero_ente" as const }));
}
