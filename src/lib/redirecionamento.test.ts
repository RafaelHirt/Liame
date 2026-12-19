import { describe, expect, it } from "vitest";
import { destinoSeguro } from "./redirecionamento";

describe("destinoSeguro", () => {
  it("mantém caminhos internos com busca", () => {
    expect(destinoSeguro("/estrutura")).toBe("/estrutura");
    expect(destinoSeguro("/usuarios?x=1#topo")).toBe("/usuarios?x=1#topo");
  });

  it("vazio ou ausente volta para o início", () => {
    expect(destinoSeguro("")).toBe("/");
    expect(destinoSeguro(null)).toBe("/");
    expect(destinoSeguro(undefined)).toBe("/");
  });

  it.each([
    "https://exemplo.com",
    "//exemplo.com",
    "/\\exemplo.com",
    "\\\\exemplo.com",
    "/\t/exemplo.com", // apontamento do Codex: o navegador remove a tabulação
    "/\n/exemplo.com",
    "/\r\n/exemplo.com",
    " //exemplo.com",
    "/.//exemplo.com",
    "javascript:alert(1)",
    "http:exemplo.com",
  ])("recusa destino externo ou ambíguo: %j", (volta) => {
    expect(destinoSeguro(volta)).toBe("/");
  });
});
