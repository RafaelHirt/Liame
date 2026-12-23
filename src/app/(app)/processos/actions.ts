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
    orgao_id: z.uuid({ message: "Escolha o órgão de origem." }),
    tipo: z.enum(TIPOS_DEMANDA, { message: "Escolha o tipo de demanda." }),
    numero_documento: opcional(80),
    assunto: z.string().trim().min(3, "Informe o assunto.").max(200),
    objeto: opcional(2000),
    texto: z.string().trim().min(10, "Cole o texto do documento recebido.").max(100000),
    recebido_em: z.iso.date({ message: "Informe a data de recebimento." }),
    prazo_tipo: z.enum(["corridos", "uteis", "data_fixa"]),
    prazo_dias: z.coerce.number().int().optional(),
    prazo_data: z.union([z.iso.date(), z.literal("")]).optional(),
    areas: z.array(z.uuid()).max(20),
    risco: opcional(500),
  })
  .superRefine((v, ctx) => {
    if (v.prazo_tipo === "data_fixa" && !v.prazo_data) ctx.addIssue({ code: "custom", message: "Informe a data final do prazo." });
    if (v.prazo_tipo !== "data_fixa" && !(v.prazo_dias && v.prazo_dias >= 1 && v.prazo_dias <= 365))
      ctx.addIssue({ code: "custom", message: "Prazo em dias: de 1 a 365." });
  });

/** Inicia o processo a partir do documento recebido e abre nas áreas escolhidas (ou fica na própria área). */
export async function autuarProcesso(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessao();
  const r = esquema.safeParse({
    perfil_id: dados.get("perfil_id"),
    unidade_id: dados.get("unidade_id"),
    orgao_id: dados.get("orgao_id"),
    tipo: dados.get("tipo"),
    numero_documento: dados.get("numero_documento") ?? "",
    assunto: dados.get("assunto"),
    objeto: dados.get("objeto") ?? "",
    texto: dados.get("texto"),
    recebido_em: dados.get("recebido_em"),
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
  if (mensagem.success) {
    const { data, error } = await supabase.rpc("autuar_mensagem", {
      p_perfil: v.perfil_id,
      p_mensagem: mensagem.data,
      p_unidade: v.unidade_id,
      p_orgao: v.orgao_id,
      p_tipo: v.tipo,
      p_assunto: v.assunto,
      p_objeto: v.objeto,
      p_numero_documento: v.numero_documento,
      p_prazo_tipo: v.prazo_tipo,
      p_prazo_dias: v.prazo_tipo === "data_fixa" ? null : v.prazo_dias,
      p_prazo_data: v.prazo_tipo === "data_fixa" ? v.prazo_data : null,
      p_areas: v.areas,
      p_risco: v.risco,
    });
    if (error) return { mensagem: mensagemDeErro(error) };
    redirect(`/processos/${data as string}?como=${v.perfil_id}&novo=1`);
  }
  const { data, error } = await supabase.rpc("autuar", {
    p_perfil: v.perfil_id,
    p_unidade: v.unidade_id,
    p_orgao: v.orgao_id,
    p_tipo: v.tipo,
    p_assunto: v.assunto,
    p_objeto: v.objeto,
    p_numero_documento: v.numero_documento,
    p_texto_documento: v.texto,
    p_recebido_em: v.recebido_em,
    p_prazo_tipo: v.prazo_tipo,
    p_prazo_dias: v.prazo_tipo === "data_fixa" ? null : v.prazo_dias,
    p_prazo_data: v.prazo_tipo === "data_fixa" ? v.prazo_data : null,
    p_areas: v.areas,
    p_risco: v.risco,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  redirect(`/processos/${data as string}?como=${v.perfil_id}&novo=1`);
}
