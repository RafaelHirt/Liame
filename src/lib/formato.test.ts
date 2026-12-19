import { describe, expect, it } from "vitest";
import { caminhoArea, formatarData, iniciais, normalizarSigla, ROTULO_PAPEL, SIGLA_REGEX } from "./formato";

describe("formatarData", () => {
  it("usa dd/mm/aaaa", () => {
    expect(formatarData("2026-12-19T15:00:00Z")).toBe("19/12/2026");
  });

  it("converte para o fuso de São Paulo (02:00 UTC ainda é o dia anterior)", () => {
    expect(formatarData("2026-12-20T02:00:00Z")).toBe("19/12/2026");
  });
});

describe("caminhoArea", () => {
  it("monta ENTIDADE/UNIDADE/AREA", () => {
    expect(caminhoArea("HMTJ", "HEAL", "GEMOD")).toBe("HMTJ/HEAL/GEMOD");
  });

  it("omite a unidade nas áreas do nível da entidade", () => {
    expect(caminhoArea("HMTJ", null, "DIREX")).toBe("HMTJ/DIREX");
  });
});

describe("siglas", () => {
  it("normaliza acento, caixa e espaços", () => {
    expect(normalizarSigla("  gêmod ")).toBe("GEMOD");
  });

  it("aceita só letras e números, de 2 a 12", () => {
    expect(SIGLA_REGEX.test("GEMOD")).toBe(true);
    expect(SIGLA_REGEX.test("G")).toBe(false);
    expect(SIGLA_REGEX.test("GE MOD")).toBe(false);
    expect(SIGLA_REGEX.test("GE/MOD")).toBe(false);
  });
});

describe("rótulos", () => {
  it("tem rótulo em português para os 5 papéis", () => {
    expect(Object.keys(ROTULO_PAPEL)).toHaveLength(5);
  });

  it("gera iniciais ignorando complementos entre parênteses", () => {
    expect(iniciais("Bianca (monitora Liame)")).toBe("B");
    expect(iniciais("Juliana Costa")).toBe("JC");
  });
});
