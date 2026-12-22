/**
 * Caixa sugerida pelo tema no "Iniciar processo" (I3 das auditorias do PR #11).
 *
 * A sugestão só mexe no que ela mesma marcou. Caixa que a pessoa marcou ou desmarcou à mão, na
 * unidade escolhida, fica como a pessoa deixou: a sugestão não a remarca, não a tira e não passa a
 * tratá-la como sugestão (uma troca de tema depois não a remove).
 */
export function aplicarSugestao(
  marcadas: ReadonlySet<string>,
  anterior: string | null,
  nova: string | null,
  manuais: ReadonlyMap<string, boolean>,
): { marcadas: Set<string>; sugerida: string | null } {
  const n = new Set(marcadas);
  if (anterior && !manuais.has(anterior)) n.delete(anterior);
  if (nova && !manuais.has(nova)) {
    n.add(nova);
    return { marcadas: n, sugerida: nova };
  }
  return { marcadas: n, sugerida: null };
}
