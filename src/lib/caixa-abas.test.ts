import { describe, expect, it } from "vitest";
import { comQuemEsta, condicoesDaAba, condicoesDoFiltro, lerAba, lerFiltro } from "./caixa-abas";

const HOJE = "2026-12-26";

describe("caixa da área: abas", () => {
  it("lê a aba do endereço; inválida ou ausente é a Entrada", () => {
    expect(lerAba({ caixa: "encaminhados" })).toBe("encaminhados");
    expect(lerAba({ caixa: "gerados" })).toBe("gerados");
    expect(lerAba({ caixa: "x" })).toBe("entrada");
    expect(lerAba({})).toBe("entrada");
  });

  it("cada aba vira a condição certa", () => {
    expect(condicoesDaAba("entrada")).toEqual([{ tipo: "eq", coluna: "origem", valor: "recebido" }]);
    expect(condicoesDaAba("gerados")).toEqual([{ tipo: "eq", coluna: "origem", valor: "gerado" }]);
    expect(condicoesDaAba("encaminhados")).toEqual([{ tipo: "eq", coluna: "encaminhado", valor: true }]);
    expect(condicoesDaAba("todos")).toEqual([]);
  });
});

describe("caixa da área: filtros rápidos", () => {
  it("aceita os endereços antigos do Controle", () => {
    expect(lerFiltro({ filtro: "retorno" })).toBe("retorno");
    expect(lerFiltro({ prazo: "vencidos" })).toBe("vencidos");
    expect(lerFiltro({ prazo: "vence_hoje" })).toBe("ate-3-dias");
    expect(lerFiltro({ prazo: "proximos" })).toBe("ate-3-dias");
    expect(lerFiltro({ ver: "meus" })).toBe("meus");
    expect(lerFiltro({ filtro: "outro" })).toBeNull();
  });

  it("prazo: só providências; até 3 dias inclui hoje; fora da área aberta, só processo não concluído", () => {
    expect(condicoesDoFiltro("entrada", "ate-3-dias", HOJE, "u")).toEqual([
      { tipo: "eq", coluna: "papel", valor: "providencias" },
      { tipo: "gte", coluna: "prazo", valor: HOJE },
      { tipo: "lte", coluna: "prazo", valor: "2026-12-29" },
    ]);
    expect(condicoesDoFiltro("gerados", "mais-de-3-dias", HOJE, "u")).toContainEqual({ tipo: "gt", coluna: "prazo", valor: "2026-12-29" });
    expect(condicoesDoFiltro("encaminhados", "vencidos", HOJE, "u")).toEqual([
      { tipo: "eq", coluna: "papel", valor: "providencias" },
      { tipo: "nulo", coluna: "concluido_em" },
      { tipo: "lt", coluna: "prazo", valor: HOJE },
    ]);
  });

  it("com retorno muda conforme a aba; atribuídos a mim usa o usuário", () => {
    expect(condicoesDoFiltro("entrada", "retorno", HOJE, "u")).toEqual([{ tipo: "naoNulo", coluna: "retorno_data" }]);
    expect(condicoesDoFiltro("encaminhados", "retorno", HOJE, "u")).toEqual([{ tipo: "naoNulo", coluna: "aguardando_data" }]);
    expect(condicoesDoFiltro("todos", "retorno", HOJE, "u")).toEqual([
      { tipo: "ou", expressao: "retorno_data.not.is.null,aguardando_data.not.is.null" },
    ]);
    expect(condicoesDoFiltro("todos", "meus", HOJE, "u-1")).toEqual([{ tipo: "eq", coluna: "atribuida_a", valor: "u-1" }]);
    expect(condicoesDoFiltro("todos", null, HOJE, "u")).toEqual([]);
  });

  it("com quem está não repete a própria área", () => {
    expect(comQuemEsta(["HMTJ/HEAL/GEFIN", "HMTJ/HEAL/GEMOD"], "HMTJ/HEAL/GEMOD")).toEqual(["HMTJ/HEAL/GEFIN"]);
    expect(comQuemEsta(["HMTJ/HEAL/GEMOD"], "HMTJ/HEAL/GEMOD")).toEqual([]);
  });
});
