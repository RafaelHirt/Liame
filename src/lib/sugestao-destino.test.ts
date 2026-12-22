import { describe, expect, it } from "vitest";
import { aplicarSugestao } from "./sugestao-destino";

const s = (...x: string[]) => new Set(x);
const sem = new Map<string, boolean>();

describe("aplicarSugestao (I3 da 3ª auditoria do PR #11)", () => {
  it("marca a sugestão e troca só a sugestão anterior", () => {
    expect(aplicarSugestao(s("A", "X"), "A", "B", sem)).toEqual({ marcadas: s("X", "B"), sugerida: "B" });
    expect(aplicarSugestao(s("A"), "A", null, sem)).toEqual({ marcadas: s(), sugerida: null });
  });

  it("caixa desmarcada à mão antes da resposta não volta a ser marcada", () => {
    const manuais = new Map([["GEFIN", false]]);
    expect(aplicarSugestao(s(), null, "GEFIN", manuais)).toEqual({ marcadas: s(), sugerida: null });
  });

  it("caixa marcada à mão que coincide com a sugestão não vira sugestão: troca de tema não a tira", () => {
    const manuais = new Map([["GEFIN", true]]);
    const r = aplicarSugestao(s("GEFIN"), null, "GEFIN", manuais);
    expect(r).toEqual({ marcadas: s("GEFIN"), sugerida: null });
    expect(aplicarSugestao(r.marcadas, r.sugerida, "GEPES", manuais)).toEqual({ marcadas: s("GEFIN", "GEPES"), sugerida: "GEPES" });
  });

  it("anterior mexida à mão depois de sugerida fica como a pessoa deixou", () => {
    expect(aplicarSugestao(s("A"), "A", "B", new Map([["A", true]]))).toEqual({ marcadas: s("A", "B"), sugerida: "B" });
  });
});
