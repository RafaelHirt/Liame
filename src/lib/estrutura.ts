import "server-only";
import { cache } from "react";
import { todasAsLinhas } from "@/lib/paginacao";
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
export const carregarEstrutura = cache(async (entidadeId: string) => {
  const supabase = await criarClienteServidor();
  // Listas inteiras (uma entidade grande passa de 1.000 áreas): página a página, com ordem estável.
  const [unidades, areas, orgaos] = await Promise.all([
    todasAsLinhas<Unidade>((de, ate) =>
      supabase.from("unidade").select("id, sigla, nome, ativa").eq("entidade_id", entidadeId).order("sigla").order("id").range(de, ate),
    ),
    todasAsLinhas<Area>((de, ate) =>
      supabase
        .from("vw_area")
        .select("id, unidade_id, sigla, nome, e_diretoria, recebe_ciencia, ativa, disponivel, caminho")
        .eq("entidade_id", entidadeId)
        .order("e_diretoria", { ascending: false })
        .order("sigla")
        .order("id")
        .range(de, ate),
    ),
    todasAsLinhas<Orgao>((de, ate) =>
      supabase.from("orgao_externo").select("id, sigla, nome, ativo").eq("entidade_id", entidadeId).order("sigla").order("id").range(de, ate),
    ),
  ]).catch(() => {
    throw new Error("Não foi possível carregar a estrutura.");
  });
  return {
    unidades,
    areas,
    orgaos,
  };
});
