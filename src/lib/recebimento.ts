import "server-only";
import { todasAsLinhas } from "@/lib/paginacao";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * Caixa sem ninguém (docs/PLANO-caixa-sem-ninguem.md): para cada caixa ativa, quantas pessoas
 * cadastradas e habilitadas tem e para onde vai o que for enviado a ela. Uma consulta para todas
 * as caixas; a decisão é sempre do banco (que resolve de novo ao gravar).
 */
export type Recebimento = {
  area_id: string;
  cadastradas: number;
  habilitadas: number;
  efetiva_id: string | null;
  motivo: "propria" | "superior" | "diretoria" | "caixa_maxima" | "sem_destino";
};

export async function carregarRecebimento(entidadeId: string): Promise<Map<string, Recebimento>> {
  const supabase = await criarClienteServidor();
  const linhas = await todasAsLinhas<Recebimento>((de, ate) =>
    supabase.rpc("recebimento_das_caixas", { p_entidade: entidadeId }).order("area_id").range(de, ate),
  ).catch(() => {
    throw new Error("Não foi possível carregar as caixas.");
  });
  return new Map(linhas.map((r) => [r.area_id, r]));
}

/** Quem responde ao órgão agora (regra central do banco): a diretoria ou, sem ninguém nela, a caixa máxima. */
export type Competencia = {
  area_id: string | null;
  motivo: "diretoria" | "caixa_maxima" | "sem_quem_responda";
  diretoria_id: string | null;
  unidade_sigla: string;
  diretoria_caminho: string | null;
};

export async function competenciaResposta(processoId: string): Promise<Competencia | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("competencia_resposta", { p_processo: processoId });
  // Sem acesso ou falha: os botões de resposta não aparecem; o banco revalida ao gravar.
  if (error) return null;
  return ((data as Competencia[] | null) ?? [])[0] ?? null;
}
