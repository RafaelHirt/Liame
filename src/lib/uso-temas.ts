import { todasAsLinhas } from "@/lib/paginacao";

export type UsoTema = { especialidade_id: string; entidades: number };

/**
 * Uso de cada tema, página a página (reauditoria 2 do PR #12): o catálogo pode passar do limite de
 * linhas da API, e um tema cortado apareceria como "sem uso". Qualquer página com erro devolve null,
 * e a tela mostra "Uso indisponível".
 */
export async function carregarUsoDosTemas(
  pagina: (de: number, ate: number) => PromiseLike<{ data: UsoTema[] | null; error: unknown }>,
  tamanho?: number,
): Promise<Map<string, number> | null> {
  try {
    const linhas = await todasAsLinhas<UsoTema>(pagina, tamanho);
    return new Map(linhas.map((u) => [u.especialidade_id, u.entidades]));
  } catch {
    return null;
  }
}
