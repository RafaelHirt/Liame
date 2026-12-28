import { describe, expect, it } from "vitest";
import { lerOrganogramaColado, textoDaProposta } from "./organograma-ente";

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

describe("textoDaProposta (I3 do PR #35: proposta da IA vira o texto do Colar)", () => {
  const c = (ref: string, sigla: string, nome: string, pai: string | null) => ({ ref, sigla_sugerida: sigla, nome, ligada_a_ref: pai });

  it("monta o recuo pela hierarquia e a prévia do Colar lê o mesmo superior", () => {
    const texto = textoDaProposta([c("c1", "GAB", "Gabinete", null), c("c3", "COFIN", "Coordenação  de Finanças", "c2"), c("c2", "SUPLAN", "Superintendência", "c1"), c("c4", "OUV", "Ouvidoria", null)]);
    expect(texto).toBe("GAB - Gabinete\n  SUPLAN - Superintendência\n    COFIN - Coordenação de Finanças\nOUV - Ouvidoria");
    const r = lerOrganogramaColado(texto);
    expect(r.erros).toEqual([]);
    expect(r.setores.map((s) => [s.sigla, s.superior])).toEqual([["GAB", null], ["SUPLAN", "GAB"], ["COFIN", "SUPLAN"], ["OUV", null]]);
  });

  it("ligação para ref inexistente ou ciclo não some com o setor: vai ao topo", () => {
    const texto = textoDaProposta([c("a", "AA", "Setor A", "b"), c("b", "BB", "Setor B", "a"), c("x", "XX", "Setor X", "nao-existe")]);
    expect(texto.split("\n").map((l) => l.trim().split(" ")[0]).sort()).toEqual(["AA", "BB", "XX"]);
  });

  it("sigla repetida aparece na prévia como erro, para a equipe corrigir antes de importar", () => {
    const r = lerOrganogramaColado(textoDaProposta([c("a", "GAB", "Gabinete", null), c("b", "GAB", "Gabinete Adjunto", null)]));
    expect(r.erros).toEqual(["Linha 2: a sigla GAB aparece mais de uma vez."]);
  });
});
