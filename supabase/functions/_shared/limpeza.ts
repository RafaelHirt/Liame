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

/** O pedaço do cliente do Storage (um bucket) que a remoção confirmada usa. */
export type Balde = {
  remove(caminhos: string[]): PromiseLike<{ data: { name: string }[] | null; error: { name: string } | null }>;
  list(pasta: string, opcoes: { search: string; limit: number }): PromiseLike<{ data: { name: string }[] | null; error: unknown }>;
};

/**
 * remover/ausentes sobre um bucket do Storage. Usado pela limpeza diária (Edge Function) e pela
 * remoção imediata do arquivo recusado no servidor do Liame (I2 das reauditorias do PR #13).
 */
export function armazenamento(b: Balde): Pick<DependenciasLimpeza, "remover" | "ausentes"> {
  return {
    async remover(caminhos) {
      const { data, error } = await b.remove(caminhos);
      if (error) return { erro: error.name };
      // O Storage devolve os objetos efetivamente removidos, com o caminho completo.
      return { removidos: (data ?? []).map((o) => o.name) };
    },
    async ausentes(caminhos) {
      // Confere um a um, listando a pasta pelo nome do arquivo. Erro na consulta = dúvida = fica.
      const fora: string[] = [];
      for (const c of caminhos) {
        const i = c.lastIndexOf("/");
        const nome = c.slice(i + 1);
        const { data, error } = await b.list(c.slice(0, i), { search: nome, limit: 10 });
        if (!error && !(data ?? []).some((o) => o.name === nome)) fora.push(c);
      }
      return fora;
    },
  };
}

/**
 * Remove e devolve só os caminhos com ausência comprovada: devolvidos pelo Storage como removidos,
 * ou conferidos como inexistentes. Erro geral = nenhum confirmado.
 */
export async function removerConfirmado(d: Pick<DependenciasLimpeza, "remover" | "ausentes">, caminhos: string[]): Promise<{ erro: string } | string[]> {
  const r = await d.remover(caminhos);
  if ("erro" in r) return r;
  const devolvidos = new Set(r.removidos);
  const faltando = caminhos.filter((c) => !devolvidos.has(c));
  const confirmados = new Set(faltando.length ? await d.ausentes(faltando) : []);
  return caminhos.filter((c) => devolvidos.has(c) || confirmados.has(c));
}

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
    const r = await removerConfirmado(d, lote.map((a) => a.caminho));
    if ("erro" in r) {
      falhas += lote.length;
      continue; // o lote fica para a próxima execução; os seguintes ainda são tentados
    }
    // Só sai do banco o que tem ausência comprovada. O resto continua pendente e volta depois.
    const confirmados = new Set(r);
    const saiu = lote.filter((a) => confirmados.has(a.caminho));
    falhas += lote.length - saiu.length;
    if (saiu.length) removidos += await d.marcar(saiu.map((a) => a.id));
  }
  return { ok: falhas === 0, removidos, falhas, lotes, completa: true };
}
