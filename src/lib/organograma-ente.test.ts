import { describe, expect, it } from "vitest";
import { lerOrganogramaColado } from "./organograma-ente";

describe("lerOrganogramaColado", () => {
  it("lê sigla, nome e o superior pelo recuo (espaços e tabulação)", () => {
    const r = lerOrganogramaColado(["GAB - Gabinete", "  SUPLAN – Superintendência de Planejamento", "\tCOFIN: Coordenação de Finanças", "  SUAF - Superintendência Administrativa", "OUV - Ouvidoria"].join("\n"));
    expect(r.erros).toEqual([]);
    expect(r.setores.map((s) => [s.sigla, s.superior, s.nivel])).toEqual([
      ["GAB", null, 0],
      ["SUPLAN", "GAB", 1],
      ["COFIN", "SUPLAN", 2],
      ["SUAF", "GAB", 1],
      ["OUV", null, 0],
    ]);
  });

  it("aponta linha fora do formato e sigla repetida; ignora linhas vazias", () => {
    const r = lerOrganogramaColado("GAB - Gabinete\n\nsem separador\ngab - Outro");
    expect(r.setores).toHaveLength(1);
    expect(r.erros).toEqual(['Linha 3: use "SIGLA - Nome".', "Linha 4: a sigla GAB aparece mais de uma vez."]);
  });
});
