import "server-only";
import { criarClienteServidor } from "@/lib/supabase/server";

export type Unidade = { id: string; sigla: string; nome: string; ativa: boolean };
export type Area = {
  id: string;
  unidade_id: string | null;
  sigla: string;
  nome: string;
  e_diretoria: boolean;
  recebe_ciencia: boolean;
  ativa: boolean;
  /** Área e unidade ativas: pode receber processos. */
  disponivel: boolean;
  caminho: string;
};
export type Orgao = { id: string; sigla: string; nome: string; ativo: boolean };

/** Estrutura da entidade (unidades, áreas com caminho e órgãos externos). O RLS filtra o que o usuário pode ver. */
export async function carregarEstrutura(entidadeId: string) {
  const supabase = await criarClienteServidor();
  const [unidades, areas, orgaos] = await Promise.all([
    supabase.from("unidade").select("id, sigla, nome, ativa").eq("entidade_id", entidadeId).order("sigla"),
    supabase
      .from("vw_area")
      .select("id, unidade_id, sigla, nome, e_diretoria, recebe_ciencia, ativa, disponivel, caminho")
      .eq("entidade_id", entidadeId)
      .order("e_diretoria", { ascending: false })
      .order("sigla"),
    supabase.from("orgao_externo").select("id, sigla, nome, ativo").eq("entidade_id", entidadeId).order("sigla"),
  ]);
  if (unidades.error || areas.error || orgaos.error) throw new Error("Não foi possível carregar a estrutura.");
  return {
    unidades: (unidades.data ?? []) as Unidade[],
    areas: (areas.data ?? []) as Area[],
    orgaos: (orgaos.data ?? []) as Orgao[],
  };
}
