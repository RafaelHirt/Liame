import { describe, expect, it } from "vitest";
import { mesDoDocumento, montarArvore, nomeNaArvore, rotuloMes } from "./arvore";

// Documentos em ordem de inclusão; `meses` diz quantos caem em cada mês (o mais antigo primeiro).
const docs = (...meses: [string, number][]) => {
  const lista: { id: string; criado_em: string }[] = [];
  for (const [mes, qtd] of meses) {
    for (let i = 0; i < qtd; i++) lista.push({ id: `d${lista.length + 1}`, criado_em: `${mes}-10T15:00:00Z` });
  }
  return lista;
};

describe("mês do documento", () => {
  it("usa o fuso de Brasília: 1º de dezembro à 01h UTC ainda é novembro", () => {
    expect(mesDoDocumento("2026-12-01T01:00:00Z")).toBe("2026-11");
    expect(mesDoDocumento("2026-12-01T04:00:00Z")).toBe("2026-12");
  });
  it("rótulo por extenso", () => {
    expect(rotuloMes("2026-12")).toBe("Dezembro de 2026");
    expect(rotuloMes("2027-03")).toBe("Março de 2027");
  });
});

describe("montarArvore por mês", () => {
  it("sem documentos: nenhuma pasta", () => {
    expect(montarArvore([])).toEqual({ pastas: [], semPastas: true, total: 0 });
  });

  it("tudo num mês: sem pastas, o último em cima, números de inclusão", () => {
    const a = montarArvore(docs(["2026-12", 3]));
    expect(a.semPastas).toBe(true);
    expect(a.pastas[0]!.itens.map((x) => [x.doc.id, x.numero])).toEqual([
      ["d3", 3],
      ["d2", 2],
      ["d1", 1],
    ]);
  });

  it("três meses: o mais recente em cima e aberto, números contínuos entre os meses", () => {
    const a = montarArvore(docs(["2026-10", 20], ["2026-11", 20], ["2026-12", 1]));
    expect(a.semPastas).toBe(false);
    expect(a.total).toBe(41);
    expect(a.pastas.map((p) => p.chave)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(a.pastas.map((p) => p.rotulo)).toEqual(["Dezembro de 2026", "Novembro de 2026", "Outubro de 2026"]);
    expect(a.pastas.map((p) => p.aberta)).toEqual([true, false, false]);
    expect(a.pastas[0]!.itens.map((x) => x.numero)).toEqual([41]);
    expect(a.pastas[1]!.itens.map((x) => x.numero)).toEqual(Array.from({ length: 20 }, (_, i) => 40 - i));
    expect(a.pastas[2]!.itens.at(-1)!.numero).toBe(1);
  });

  it("mês grande não é dividido: 300 documentos num mês ficam numa pasta só", () => {
    const a = montarArvore(docs(["2026-11", 300], ["2026-12", 2]));
    expect(a.pastas.map((p) => [p.chave, p.itens.length])).toEqual([
      ["2026-12", 2],
      ["2026-11", 300],
    ]);
  });

  it("abre também o mês do documento selecionado", () => {
    const a = montarArvore(docs(["2026-10", 20], ["2026-11", 20], ["2026-12", 5]), "d5");
    expect(a.pastas.map((p) => [p.chave, p.aberta])).toEqual([
      ["2026-12", true],
      ["2026-11", false],
      ["2026-10", true],
    ]);
  });

  it("documento selecionado inexistente ou raiz: só o mês mais recente aberto", () => {
    for (const sel of ["nao-existe", "raiz", null]) {
      expect(montarArvore(docs(["2026-10", 2], ["2026-11", 2], ["2026-12", 1]), sel).pastas.map((p) => p.aberta)).toEqual([true, false, false]);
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
