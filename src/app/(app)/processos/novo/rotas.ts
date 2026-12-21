"use server";

import { z } from "zod";
import { rotasDaUnidade } from "@/lib/implantacao";
import { obterSessao } from "@/lib/sessao";

/**
 * Para onde vai cada tema na unidade escolhida (mesma regra do Testar da implantação). Uma unidade
 * por vez: unidades × temas pode passar do limite de linhas da API (I3 da auditoria do PR #11).
 */
export async function destinosDaUnidade(unidade: string) {
  const r = z.uuid().safeParse(unidade);
  if (!r.success) return [];
  const s = await obterSessao();
  try {
    return (await rotasDaUnidade(s.entidade.id, r.data)).filter((x) => x.area_id);
  } catch {
    return [];
  }
}
