// Fase 2.5i · laço da limpeza dos originais (I2 da auditoria do PR #13), sem dependência do Deno
// para ser testado com dublês. Percorre TODOS os arquivos vencidos em lotes, por cursor (sem limite
// fixo), até acabar ou até o tempo da execução; confere cada erro; um lote que falha não é
// marcado como removido e volta na próxima execução (repetir é seguro). O resultado diz se houve
// falha: a Edge Function responde com erro e a execução do GitHub falha.

export type ArquivoVencido = { id: string; caminho: string };
export type DependenciasLimpeza = {
  /** Próximo lote depois do cursor (null = do começo), em ordem de id. */
  listar(depois: string | null, limite: number): Promise<ArquivoVencido[]>;
  /** Remove do armazenamento; devolve os caminhos que o Storage disse ter removido. */
  remover(caminhos: string[]): Promise<{ removidos: string[] } | { erro: string }>;
  /**
   * Dos caminhos que não voltaram como removidos, quais comprovadamente já não existem (I2 da
   * reauditoria). Na dúvida (erro na consulta), o caminho não entra: fica para a próxima execução.
   */
  ausentes(caminhos: string[]): Promise<string[]>;
  /** Marca como removidos no banco; devolve quantos foram marcados agora. */
  marcar(ids: string[]): Promise<number>;
  agora(): number;
};
export type ResultadoLimpeza = { ok: boolean; removidos: number; falhas: number; lotes: number; completa: boolean };

export const LOTE_LIMPEZA = 100;

export async function limparOriginais(d: DependenciasLimpeza, prazoMs: number): Promise<ResultadoLimpeza> {
  const inicio = d.agora();
  let cursor: string | null = null;
  let removidos = 0;
  let falhas = 0;
  let lotes = 0;
  for (;;) {
    if (d.agora() - inicio > prazoMs) return { ok: false, removidos, falhas, lotes, completa: false };
    const lote = await d.listar(cursor, LOTE_LIMPEZA);
    if (lote.length === 0) break;
    lotes++;
    cursor = lote[lote.length - 1]!.id;
    const r = await d.remover(lote.map((a) => a.caminho));
    if ("erro" in r) {
      falhas += lote.length;
      continue; // o lote fica para a próxima execução; os seguintes ainda são tentados
    }
    // Só sai do banco o que tem ausência comprovada: devolvido como removido, ou conferido como
    // inexistente. O resto continua pendente e volta na próxima execução.
    const devolvidos = new Set(r.removidos);
    const faltando = lote.filter((a) => !devolvidos.has(a.caminho)).map((a) => a.caminho);
    const confirmados = new Set(faltando.length ? await d.ausentes(faltando) : []);
    const saiu = lote.filter((a) => devolvidos.has(a.caminho) || confirmados.has(a.caminho));
    falhas += lote.length - saiu.length;
    if (saiu.length) removidos += await d.marcar(saiu.map((a) => a.id));
  }
  return { ok: falhas === 0, removidos, falhas, lotes, completa: true };
}
