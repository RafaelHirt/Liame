/**
 * Chave de busca por número (Fase 2.3, seção 6): minúsculas, sem acentos, só letras e dígitos.
 * Igual a `privado.chave_busca` no banco (colunas `nup_busca` e `numero_busca`): a mesma tabela
 * fixa, sem depender de configuração regional, conferida pelos mesmos exemplos
 * (`tests/fixtures/chave-busca.json`). Vazio vira null: a condição normalizada é ignorada.
 */
const DE = "ABCDEFGHIJKLMNOPQRSTUVWXYZÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ";
const PARA = "abcdefghijklmnopqrstuvwxyzaaaaaaaaaaaaeeeeeeeeiiiiiiiioooooooooouuuuuuuuccnnyyy";
const TABELA = new Map([...DE].map((c, i) => [c, PARA[i]!]));

export function chaveBusca(termo: string | null | undefined): string | null {
  if (!termo) return null;
  let chave = "";
  for (const c of termo) {
    const t = TABELA.get(c) ?? c;
    if (/^[0-9a-z]$/.test(t)) chave += t;
  }
  return chave === "" ? null : chave;
}
