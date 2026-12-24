import { describe, expect, it } from "vitest";
import { montarArvore, romano } from "./arvore";

const docs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i + 1}` }));

describe("romano", () => {
  it("converte como nas pastas do SEI", () => {
    expect([1, 4, 9, 14, 40, 41, 49, 90, 2026].map(romano)).toEqual(["I", "IV", "IX", "XIV", "XL", "XLI", "XLIX", "XC", "MMXXVI"]);
  });
  it("fora do intervalo devolve o número", () => {
    expect(romano(0)).toBe("0");
    expect(romano(4000)).toBe("4000");
  });
});

describe("montarArvore", () => {
  it("sem documentos: nenhuma pasta", () => {
    expect(montarArvore([])).toEqual({ pastas: [], semPastas: true, total: 0 });
  });

  it("até 20 documentos: uma pasta só, o último em cima, números de inclusão", () => {
    const a = montarArvore(docs(3));
    expect(a.semPastas).toBe(true);
    expect(a.pastas[0]!.itens.map((x) => [x.doc.id, x.numero])).toEqual([
      ["d3", 3],
      ["d2", 2],
      ["d1", 1],
    ]);
  });

  it("41 documentos: pastas III, II, I; a III aberta com o 41 em cima", () => {
    const a = montarArvore(docs(41));
    expect(a.semPastas).toBe(false);
    expect(a.pastas.map((p) => p.romano)).toEqual(["III", "II", "I"]);
    expect(a.pastas.map((p) => p.aberta)).toEqual([true, false, false]);
    expect(a.pastas[0]!.itens.map((x) => x.numero)).toEqual([41]);
    expect(a.pastas[1]!.itens[0]!.numero).toBe(40);
    expect(a.pastas[1]!.itens.at(-1)!.numero).toBe(21);
    expect(a.pastas[2]!.itens.at(-1)!.numero).toBe(1);
  });

  it("abre também a pasta do documento selecionado", () => {
    const a = montarArvore(docs(45), "d5");
    expect(a.pastas.map((p) => [p.romano, p.aberta])).toEqual([
      ["III", true],
      ["II", false],
      ["I", true],
    ]);
  });
});
