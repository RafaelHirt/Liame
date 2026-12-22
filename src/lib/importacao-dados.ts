import type { Destino } from "@/lib/importacao";
import { todasAsLinhas } from "@/lib/paginacao";

// Carga da conferência (I5 da auditoria do PR #13): unidades ativas e caixas ativas SÓ do destino,
// com o filtro no banco e todas as páginas (a API devolve no máximo 1.000 linhas por vez), em ordem
// determinística (sigla, id) para nenhuma linha repetir ou sumir entre páginas.

export type LinhaCaixa = { id: string; sigla: string; nome: string; unidade_id: string | null; e_diretoria: boolean; e_diretoria_executiva: boolean };

/** O mínimo do cliente do Supabase que a carga usa (facilita o teste com dublê). */
type Consulta<T> = PromiseLike<{ data: T[] | null; error: unknown }> & {
  eq(coluna: string, valor: unknown): Consulta<T>;
  is(coluna: string, valor: null): Consulta<T>;
  order(coluna: string): Consulta<T>;
  range(de: number, ate: number): Consulta<T>;
};
type Cliente = { from(tabela: string): { select(colunas: string): unknown } };

function consulta<T>(cliente: Cliente, tabela: string, colunas: string) {
  return cliente.from(tabela).select(colunas) as Consulta<T>;
}

export function caixasDoDestino(cliente: Cliente, entidade: string, destino: Destino): Promise<LinhaCaixa[]> {
  if (destino.tipo === "nova_unidade") return Promise.resolve([]);
  return todasAsLinhas<LinhaCaixa>((de, ate) => {
    const q = consulta<LinhaCaixa>(cliente, "area", "id, sigla, nome, unidade_id, e_diretoria, e_diretoria_executiva").eq("entidade_id", entidade).eq("ativa", true);
    return (destino.unidade_id ? q.eq("unidade_id", destino.unidade_id) : q.is("unidade_id", null)).order("sigla").order("id").range(de, ate);
  });
}

export function unidadesAtivas(cliente: Cliente, entidade: string) {
  return todasAsLinhas<{ id: string; sigla: string; nome: string }>((de, ate) =>
    consulta<{ id: string; sigla: string; nome: string }>(cliente, "unidade", "id, sigla, nome").eq("entidade_id", entidade).eq("ativa", true).order("sigla").order("id").range(de, ate),
  );
}
