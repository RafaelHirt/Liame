import { describe, expect, it } from "vitest";
import { destinoSeguro, rotuloVolta, voltaDoProcesso } from "./redirecionamento";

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

describe("voltaDoProcesso", () => {
  const COMO = "6b000000-0000-0000-0000-000000000001";
  const PADRAO = `/processos?como=${COMO}`;
  it("aceita as telas de origem com filtros", () => {
    expect(voltaDoProcesso(`/processos?como=${COMO}&pagina=2&visao=lista&ordem=prazo`, COMO)).toBe(
      `/processos?como=${COMO}&pagina=2&visao=lista&ordem=prazo`,
    );
    expect(voltaDoProcesso(`/?como=${COMO}&filtro=vencidos`, COMO)).toBe(`/?como=${COMO}&filtro=vencidos`);
    expect(voltaDoProcesso(`/pesquisa?como=${COMO}&q=2184%2F2026`, COMO)).toBe(`/pesquisa?como=${COMO}&q=2184%2F2026`);
    expect(voltaDoProcesso(`/processos/7b000000-0000-0000-0000-000000000001?como=${COMO}`, COMO)).toBe(
      `/processos/7b000000-0000-0000-0000-000000000001?como=${COMO}`,
    );
  });
  it.each([
    [null],
    [""],
    ["https://exemplo.invalido/processos"],
    ["//exemplo.invalido/processos"],
    ["/\\exemplo.invalido"],
    ["/\texemplo.invalido"],
    ["javascript:alert(1)"],
    ["/usuarios"],
    ["/processos/novo"],
    ["/processos/../usuarios"],
    ["processos"],
  ])("recusa %s e volta ao Controle com o perfil em uso", (volta) => {
    expect(voltaDoProcesso(volta, COMO)).toBe(PADRAO);
  });
});


describe("rotuloVolta", () => {
  it.each([
    ["/?como=x&filtro=vencidos", "Início"],
    ["/processos?como=x", "Controle de Processos"],
    ["/pesquisa?q=1", "Pesquisa"],
    ["/processos/7b000000-0000-0000-0000-000000000001?como=x", "Processo anterior"],
  ])("%s → %s", (d, r) => expect(rotuloVolta(d)).toBe(r));
  it("volta ao painel das caixas sem usuários habilitados, com o filtro por unidade", () => {
    expect(voltaDoProcesso("/caixas?unidade=20000000-0000-4000-8000-000000000001", "p")).toBe(
      "/caixas?unidade=20000000-0000-4000-8000-000000000001",
    );
    expect(rotuloVolta("/caixas")).toBe("Caixas sem usuários habilitados");
  });
});
