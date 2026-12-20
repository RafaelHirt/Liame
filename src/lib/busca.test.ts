import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { chaveBusca } from "./busca";

// Mesmos exemplos usados no teste de banco de privado.chave_busca (tests/db/usabilidade.test.ts).
const { casos } = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../tests/fixtures/chave-busca.json", import.meta.url)), "utf8"),
) as { casos: [string | null, string | null][] };

describe("chave de busca por número (igual a privado.chave_busca)", () => {
  it.each(casos)("%j → %j", (termo, chave) => {
    expect(chaveBusca(termo)).toBe(chave);
  });

  it("forma decomposta (acento separado) dá a mesma chave", () => {
    expect(chaveBusca("Ac\u0327a\u0303o")).toBe("acao");
  });

  it("tabela do plano: a chave do termo está contida na chave cadastrada", () => {
    const numero = chaveBusca("Ofício nº 2.184/2026")!;
    const nup = chaveBusca("LIA-2026.000412")!;
    for (const t of ["2184/2026", "21842026", "2.184/2026", "2184"]) expect(numero).toContain(chaveBusca(t));
    for (const t of ["LIA2026000412", "lia-2026.000412", "2026000412"]) expect(nup).toContain(chaveBusca(t));
    expect(numero).not.toContain(chaveBusca("2184/2025"));
  });
});
