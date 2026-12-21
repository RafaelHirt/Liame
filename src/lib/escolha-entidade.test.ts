import { describe, expect, it } from "vitest";
import { escolherEntidade } from "./escolha-entidade";

const IMP = { id: "1", sigla: "AAA", situacao: "implantacao" as const };
const ATIVA = { id: "2", sigla: "FAUR", situacao: "ativa" as const };
const OUTRA = { id: "3", sigla: "HMTJ", situacao: "ativa" as const };

describe("escolherEntidade", () => {
  it("sem escolha: a primeira ativa, mesmo que uma em implantação venha antes na ordem", () => {
    expect(escolherEntidade([IMP, OUTRA, ATIVA])?.sigla).toBe("FAUR");
  });

  it("a escolha da pessoa vale, inclusive a entidade em implantação", () => {
    expect(escolherEntidade([IMP, ATIVA], "1")?.sigla).toBe("AAA");
    expect(escolherEntidade([IMP, ATIVA, OUTRA], "3")?.sigla).toBe("HMTJ");
  });

  it("escolha que não vale mais (perfil desativado, entidade suspensa): volta à regra", () => {
    expect(escolherEntidade([IMP, ATIVA], "99")?.sigla).toBe("FAUR");
  });

  it("só em implantação: ela mesma; nenhuma: null", () => {
    expect(escolherEntidade([IMP])?.sigla).toBe("AAA");
    expect(escolherEntidade([])).toBeNull();
  });
});
