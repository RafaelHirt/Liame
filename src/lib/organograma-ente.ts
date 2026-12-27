/**
 * Organograma do ente público colado como texto: uma linha por setor, "SIGLA - Nome" (também vale
 * "SIGLA: Nome" ou "SIGLA – Nome"); o recuo (espaços ou tabulação) diz quem está abaixo de quem.
 * Sem IA e sem rede: a equipe Liame confere a prévia antes de importar.
 */
export type SetorLido = { sigla: string; nome: string; superior: string | null; nivel: number };
export type Leitura = { setores: SetorLido[]; erros: string[] };

const LINHA = /^([A-Za-z0-9][A-Za-z0-9/.-]{0,39})\s*(?:-|–|—|:)\s*(.{2,200})$/;

export function lerOrganogramaColado(texto: string): Leitura {
  const setores: SetorLido[] = [];
  const erros: string[] = [];
  // Pilha de [recuo, sigla]: o superior é o último com recuo menor.
  const pilha: { recuo: number; sigla: string }[] = [];
  const vistas = new Set<string>();
  texto.split(/\r?\n/).forEach((bruta, i) => {
    if (!bruta.trim()) return;
    const recuo = (bruta.match(/^[\t ]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
    const m = bruta.trim().match(LINHA);
    if (!m) {
      erros.push(`Linha ${i + 1}: use "SIGLA - Nome".`);
      return;
    }
    const sigla = m[1]!.toUpperCase();
    const nome = m[2]!.trim();
    if (vistas.has(sigla)) {
      erros.push(`Linha ${i + 1}: a sigla ${sigla} aparece mais de uma vez.`);
      return;
    }
    vistas.add(sigla);
    while (pilha.length && pilha.at(-1)!.recuo >= recuo) pilha.pop();
    setores.push({ sigla, nome, superior: pilha.at(-1)?.sigla ?? null, nivel: pilha.length });
    pilha.push({ recuo, sigla });
  });
  if (setores.length > 2000) erros.push("No máximo 2.000 setores por vez.");
  return { setores, erros };
}
