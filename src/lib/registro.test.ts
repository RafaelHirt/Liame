import { describe, expect, it } from "vitest";
import { camposAlterados, rotuloAutoria, rotuloOperacao } from "./registro";

describe("rotuloOperacao", () => {
  it("traduz operações específicas e as genéricas de inclusão e alteração", () => {
    expect(rotuloOperacao("entidade.situacao")).toBe("Entidade · mudança de situação");
    expect(rotuloOperacao("area.alterar")).toBe("Área · alteração");
    expect(rotuloOperacao("unidade.incluir")).toBe("Unidade · inclusão");
    expect(rotuloOperacao("mfa.fator_removido")).toBe("Segundo fator · remoção");
    expect(rotuloOperacao("mfa.recuperacao_emergencial")).toBe("Segundo fator · recuperação emergencial (único integrante)");
    expect(rotuloOperacao("outra.coisa")).toBe("outra.coisa");
  });
});

describe("rotuloAutoria", () => {
  it("nunca apresenta como do titular o que não foi comprovado", () => {
    expect(rotuloAutoria("servico_autenticacao", "nao_comprovada")).toBe("Pelo serviço de autenticação · autor não comprovado");
    expect(rotuloAutoria("banco_direto", "nao_comprovada")).toBe("Fora da aplicação · autor não comprovado");
    expect(rotuloAutoria("conferencia", "nao_comprovada")).toBe("Encontrado na conferência · autor não comprovado");
    expect(rotuloAutoria("recuperacao_administrativa", "declarada")).toBe("Recuperação administrativa (autor declarado)");
    expect(rotuloAutoria("aplicacao", "comprovada")).toBeNull();
    expect(rotuloAutoria(null, null)).toBeNull();
  });
});

describe("camposAlterados", () => {
  it("na alteração, só o que mudou; na inclusão, tudo", () => {
    expect(camposAlterados({ nome: "A", sigla: "X" }, { nome: "B", sigla: "X" })).toEqual([{ campo: "nome", de: "A", para: "B" }]);
    expect(camposAlterados(null, { sigla: "X" })).toEqual([{ campo: "sigla", de: null, para: "X" }]);
  });
});
