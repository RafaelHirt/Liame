import { describe, expect, it } from "vitest";
import { somarDias, termoBusca } from "./caixa";

describe("caixa", () => {
  it("soma dias atravessando mês e ano", () => {
    expect(somarDias("2026-12-30", 3)).toBe("2027-01-02");
    expect(somarDias("2027-02-27", 2)).toBe("2027-03-01");
  });

  it("termo de busca não altera o filtro do PostgREST", () => {
    expect(termoBusca("LIA-2026.000453")).toBe("LIA-2026.000453");
    expect(termoBusca("Ofício nº 12/2026")).toBe("Ofício nº 12/2026");
    expect(termoBusca('a,b)or(id.eq.1*%"\\')).toBe("a b or id.eq.1");
    expect(termoBusca("  ")).toBe("");
    expect(termoBusca("x".repeat(200))).toHaveLength(80);
  });
});
