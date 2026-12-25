import { describe, expect, it } from "vitest";
import { montarArvore, nomeNaArvore, POR_PASTA, romano } from "./arvore";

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

describe("montarArvore nas bordas das pastas (auditoria do PR #24)", () => {
  it(`exatamente ${POR_PASTA}: sem pastas, 20 em cima e 1 embaixo`, () => {
    const a = montarArvore(docs(20));
    expect(a.semPastas).toBe(true);
    expect(a.pastas).toHaveLength(1);
    expect(a.pastas[0]!.itens[0]!.numero).toBe(20);
    expect(a.pastas[0]!.itens.at(-1)!.numero).toBe(1);
  });
  it("21: pastas II (só o 21) e I (20 a 1)", () => {
    const a = montarArvore(docs(21));
    expect(a.semPastas).toBe(false);
    expect(a.pastas.map((p) => [p.romano, p.itens.length])).toEqual([
      ["II", 1],
      ["I", 20],
    ]);
    expect(a.pastas[0]!.itens[0]!.doc.id).toBe("d21");
  });
  it("40: duas pastas cheias, II com 40 a 21 e I com 20 a 1", () => {
    const a = montarArvore(docs(40));
    expect(a.pastas.map((p) => p.romano)).toEqual(["II", "I"]);
    expect(a.pastas[0]!.itens.map((x) => x.numero)).toEqual(Array.from({ length: 20 }, (_, i) => 40 - i));
    expect(a.pastas[1]!.itens.map((x) => x.numero)).toEqual(Array.from({ length: 20 }, (_, i) => 20 - i));
  });
  it("documento selecionado inexistente ou raiz: só a pasta mais recente aberta", () => {
    for (const sel of ["nao-existe", "raiz", null]) {
      expect(montarArvore(docs(41), sel).pastas.map((p) => p.aberta)).toEqual([true, false, false]);
    }
  });
});

describe("nomeNaArvore", () => {
  it("usa o título quando já começa pelo tipo, sem ligar para maiúsculas, acento ou espaço", () => {
    expect(nomeNaArvore({ tipo: "despacho", titulo: "Despacho DR12" })).toBe("Despacho DR12");
    expect(nomeNaArvore({ tipo: "oficio_recebido", titulo: "  OFICIO nº 12/2026 " })).toBe("OFICIO nº 12/2026");
    expect(nomeNaArvore({ tipo: "oficio_resposta", titulo: "ofício de resposta" })).toBe("ofício de resposta");
  });
  it("prefixa o tipo quando o título não começa por ele; título vazio vira só o tipo", () => {
    expect(nomeNaArvore({ tipo: "oficio_recebido", titulo: "Solicitação de documentos" })).toBe("Ofício · Solicitação de documentos");
    expect(nomeNaArvore({ tipo: "despacho", titulo: "   " })).toBe("Despacho");
  });
});
