/** Regras puras da caixa de demandas (filtros, paginação, busca). */

export const FILTROS_CAIXA = ["abertos", "minha", "risco", "respondidos", "todos"] as const;
export type FiltroCaixa = (typeof FILTROS_CAIXA)[number];
export const POR_PAGINA = 50;

/** Soma dias a uma data aaaa-mm-dd (sem fuso). */
export function somarDias(iso: string, dias: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Termo de busca seguro para o filtro `or` do PostgREST: sem curingas, aspas, vírgulas nem
 * parênteses (que mudariam o filtro). Vazio se não sobrar nada.
 */
export function termoBusca(q: string): string {
  return q.replace(/[^\p{L}\p{N}\s./º°-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
