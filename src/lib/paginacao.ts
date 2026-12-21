/**
 * Linhas por consulta que o PostgREST devolve no máximo (`max_rows` do Supabase: 1000 no
 * config.jsonc e no padrão do hospedado). Uma lista maior vem cortada sem aviso; por isso as
 * listas que precisam vir inteiras (estrutura, organograma, especialidades) pedem página a página.
 */
export const PAGINA_BANCO = 1000;

/** Limite de segurança: 200 páginas (200 mil linhas) por lista. */
const MAX_PAGINAS = 200;

/**
 * Todas as linhas de uma consulta, pedindo de `PAGINA_BANCO` em `PAGINA_BANCO`. A consulta precisa
 * de ordem determinística (termine com `.order("id")`), senão as páginas podem repetir ou pular
 * linhas. Para quando uma página vem incompleta.
 */
export async function todasAsLinhas<T>(
  pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  tamanho = PAGINA_BANCO,
): Promise<T[]> {
  const todas: T[] = [];
  for (let n = 0; n < MAX_PAGINAS; n++) {
    const de = n * tamanho;
    const { data, error } = await pagina(de, de + tamanho - 1);
    if (error) throw new Error("Não foi possível carregar a lista completa.");
    todas.push(...(data ?? []));
    if (!data || data.length < tamanho) return todas;
  }
  throw new Error("Lista grande demais para carregar de uma vez.");
}
