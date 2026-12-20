import { describe, expect, it } from "vitest";
import { camposAlterados, rotuloOperacao } from "./registro";

describe("rotuloOperacao", () => {
  it("traduz operações específicas e as genéricas de inclusão e alteração", () => {
    expect(rotuloOperacao("entidade.situacao")).toBe("Entidade · mudança de situação");
    expect(rotuloOperacao("area.alterar")).toBe("Área · alteração");
    expect(rotuloOperacao("unidade.incluir")).toBe("Unidade · inclusão");
    expect(rotuloOperacao("mfa.fator_removido")).toBe("Segundo fator · remoção");
    expect(rotuloOperacao("outra.coisa")).toBe("outra.coisa");
  });
});

describe("camposAlterados", () => {
  it("na alteração, só o que mudou; na inclusão, tudo", () => {
    expect(camposAlterados({ nome: "A", sigla: "X" }, { nome: "B", sigla: "X" })).toEqual([{ campo: "nome", de: "A", para: "B" }]);
    expect(camposAlterados(null, { sigla: "X" })).toEqual([{ campo: "sigla", de: null, para: "X" }]);
  });
});
