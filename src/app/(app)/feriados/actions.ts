"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { conferirEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export async function criarFeriado(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessao({ uso: "estrutura" });
  const trocou = conferirEntidade(dados, s);
  if (trocou) return trocou;
  if (!s.eAdmin) return { mensagem: "Só a administração da entidade cadastra feriados." };
  const r = z
    .object({
      data: z.iso.date({ message: "Informe a data." }),
      descricao: z.string().trim().min(2, "Informe a descrição.").max(120),
    })
    .safeParse({ data: dados.get("data"), descricao: dados.get("descricao") });
  if (!r.success) return { mensagem: r.error.issues[0]?.message };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.from("feriado").insert({ entidade_id: s.entidade.id, ...r.data });
  if (error) return { mensagem: error.code === "23505" ? "Já existe um feriado nessa data." : mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: "Feriado cadastrado. Vale para os prazos calculados daqui em diante." };
}

export async function alternarFeriado(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const s = await obterSessao({ uso: "estrutura" });
  const trocou = conferirEntidade(dados, s);
  if (trocou) return trocou;
  if (!s.eAdmin) return { mensagem: "Só a administração da entidade altera feriados." };
  const r = z
    .object({ id: z.uuid(), ativo: z.enum(["true", "false"]).transform((v) => v === "true") })
    .safeParse({ id: dados.get("id"), ativo: dados.get("ativo") });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from("feriado")
    .update({ ativo: r.data.ativo })
    .eq("id", r.data.id)
    .eq("entidade_id", s.entidade.id)
    .select("id");
  if (error) return { mensagem: mensagemDeErro(error) };
  if (!data?.length) return { mensagem: "Feriado não encontrado ou sem permissão." };
  refresh();
  return { ok: true };
}
