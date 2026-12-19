import { describe, expect, it } from "vitest";
import { mensagemDeErro } from "./erros";

describe("mensagemDeErro", () => {
  it("usa o motivo informado pelo banco quando existe", () => {
    expect(mensagemDeErro({ code: "23514", hint: "area_com_perfis" })).toMatch(/Transfira-as/);
    expect(mensagemDeErro({ code: "23514", hint: "unidade_inativa" })).toMatch(/unidade está inativa/);
  });

  it("cai no código quando o motivo é desconhecido", () => {
    expect(mensagemDeErro({ code: "23505", hint: "outro" })).toBe("Já existe um cadastro com essa sigla.");
    expect(mensagemDeErro({ code: "42501" })).toBe("Você não tem permissão para esta ação.");
  });

  it("nunca repassa a mensagem interna do banco", () => {
    expect(mensagemDeErro({ code: "XX000", message: "detalhe interno" })).toBe("Não foi possível salvar. Tente novamente.");
    expect(mensagemDeErro(null)).toBe("Não foi possível salvar. Tente novamente.");
  });
});
