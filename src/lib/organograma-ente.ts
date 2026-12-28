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

/** O que a conversão precisa da proposta da IA (mesmo formato da importação da implantação). */
type CaixaDaProposta = { ref: string; nome: string; sigla_sugerida: string; ligada_a_ref: string | null };

/**
 * Proposta da IA → texto no formato do "Colar" (I3 do PR #35): uma linha por setor, recuo pela
 * hierarquia. O texto vai para a mesma caixa do "Colar", editável e com a mesma prévia; nada é
 * gravado até a equipe clicar em importar. Caixa ligada a uma ref inexistente fica no topo.
 */
export function textoDaProposta(caixas: CaixaDaProposta[]): string {
  const refs = new Set(caixas.map((c) => c.ref));
  const filhos = new Map<string | null, CaixaDaProposta[]>();
  for (const c of caixas) {
    const pai = c.ligada_a_ref && refs.has(c.ligada_a_ref) && c.ligada_a_ref !== c.ref ? c.ligada_a_ref : null;
    filhos.set(pai, [...(filhos.get(pai) ?? []), c]);
  }
  const linhas: string[] = [];
  const vistos = new Set<string>();
  const visitar = (c: CaixaDaProposta, nivel: number) => {
    if (vistos.has(c.ref)) return;
    vistos.add(c.ref);
    linhas.push(`${"  ".repeat(nivel)}${c.sigla_sugerida} - ${c.nome.replace(/\s+/g, " ").trim().slice(0, 200)}`);
    for (const f of filhos.get(c.ref) ?? []) visitar(f, nivel + 1);
  };
  for (const c of filhos.get(null) ?? []) visitar(c, 0);
  // Ciclo (a proposta já é conferida contra ciclos; isto é só garantia): o que sobrou vai ao topo.
  for (const c of caixas) visitar(c, 0);
  return linhas.join("\n");
}
