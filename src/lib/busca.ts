/**
 * Chave de busca por número (Fase 2.3, seção 6): minúsculas, sem acentos, só letras e dígitos.
 * Igual a `privado.chave_busca` no banco (colunas `nup_busca` e `numero_busca`). Vazio vira null:
 * a condição normalizada é ignorada.
 */
export function chaveBusca(termo: string | null | undefined): string | null {
  if (!termo) return null;
  const chave = termo
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return chave === "" ? null : chave;
}
