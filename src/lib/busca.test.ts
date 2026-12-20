import { describe, expect, it } from "vitest";
import { chaveBusca } from "./busca";

describe("chave de busca por número (igual a privado.chave_busca)", () => {
  it.each([
    ["Ofício nº 2.184/2026", "oficion2184/2026".replace("/", "")],
    ["2184/2026", "21842026"],
    ["2.184/2026", "21842026"],
    ["LIA-2026.000412", "lia2026000412"],
    ["lia-2026.000412", "lia2026000412"],
    ["  AÇÃO ÉÍ 12 ", "acaoei12"],
    ["Ñandú", "nandu"],
  ])("%s → %s", (termo, chave) => {
    expect(chaveBusca(termo)).toBe(chave);
  });

  it.each([["./-"], [""], ["   "], ["%_*"], [null], [undefined]])("sem letras nem dígitos (%s) → null", (termo) => {
    expect(chaveBusca(termo)).toBeNull();
  });

  it("tabela do plano: a chave do termo está contida na chave cadastrada", () => {
    const numero = chaveBusca("Ofício nº 2.184/2026")!;
    const nup = chaveBusca("LIA-2026.000412")!;
    for (const t of ["2184/2026", "21842026", "2.184/2026", "2184"]) expect(numero).toContain(chaveBusca(t));
    for (const t of ["LIA2026000412", "lia-2026.000412", "2026000412"]) expect(nup).toContain(chaveBusca(t));
    expect(numero).not.toContain(chaveBusca("2184/2025"));
  });
});
