// Árvore do processo no estilo do SEI, invertida (pacote D do plano de melhorias): o último
// documento em cima e a raiz (número do processo) embaixo. Pastas de 20 numeradas em romanos,
// como no SEI; o número de ordem de cada documento (1, 2, 3…) segue a ordem de inclusão e não muda
// ao inverter. Regra pura, testada em arvore.test.ts.

export const POR_PASTA = 20;

export type ItemArvore<T> = { doc: T; numero: number };
export type PastaArvore<T> = {
  numero: number;
  romano: string;
  itens: ItemArvore<T>[];
  aberta: boolean;
};

/** Número romano (1 a 3999), como nas pastas do SEI. */
export function romano(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const tabela: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let resto = n;
  let s = "";
  for (const [v, r] of tabela) {
    while (resto >= v) {
      s += r;
      resto -= v;
    }
  }
  return s;
}

/**
 * Monta a árvore a partir dos documentos na ordem de inclusão (o mais antigo primeiro).
 * Devolve as pastas da mais recente para a mais antiga e, dentro de cada uma, os documentos do
 * último para o primeiro. Até 20 documentos não há pastas (uma pasta só, `semPastas`). Fica aberta
 * a pasta mais recente e a do documento selecionado.
 */
export function montarArvore<T extends { id: string }>(documentos: T[], selecionado?: string | null) {
  const itens = documentos.map((doc, i) => ({ doc, numero: i + 1 }));
  const pastas: PastaArvore<T>[] = [];
  for (let i = 0; i < itens.length; i += POR_PASTA) {
    const numero = i / POR_PASTA + 1;
    const fatia = itens.slice(i, i + POR_PASTA);
    pastas.push({
      numero,
      romano: romano(numero),
      itens: fatia.reverse(),
      aberta: false,
    });
  }
  pastas.reverse();
  for (const p of pastas) p.aberta = p === pastas[0] || p.itens.some((x) => x.doc.id === selecionado);
  return { pastas, semPastas: pastas.length <= 1, total: itens.length };
}
