import { describe, expect, it } from "vitest";
import { comQuemEsta, condicoesDaAba, condicoesDoFiltro, enderecoAntigo, lerAba, lerConsulta } from "./caixa-abas";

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
  it("endereço atual: aba e filtro do endereço", () => {
    expect(lerConsulta({ caixa: "gerados", filtro: "retorno" })).toEqual({ aba: "gerados", filtro: "retorno", meus: false });
    expect(lerConsulta({ filtro: "outro" })).toEqual({ aba: "entrada", filtro: null, meus: false });
    expect(lerConsulta({})).toEqual({ aba: "entrada", filtro: null, meus: false });
  });

  it("endereços antigos do Controle mostram o mesmo de antes (auditoria do PR #28, I4)", () => {
    expect(lerConsulta({ prazo: "vencidos" })).toEqual({ aba: "abertos", filtro: "vencidos", meus: false });
    expect(lerConsulta({ prazo: "vence_hoje" })).toEqual({ aba: "abertos", filtro: "vence-hoje", meus: false });
    expect(lerConsulta({ prazo: "proximos" })).toEqual({ aba: "abertos", filtro: "proximos", meus: false });
    expect(lerConsulta({ ver: "meus" })).toEqual({ aba: "abertos", filtro: null, meus: true });
    expect(lerConsulta({ ver: "meus", prazo: "vencidos" })).toEqual({ aba: "abertos", filtro: "vencidos", meus: true });
    // Recebidos e gerados juntos (sem condição de origem); vence hoje = só hoje; próximos = amanhã a +3.
    expect(condicoesDaAba("abertos")).toEqual([]);
    expect(condicoesDoFiltro("abertos", "vence-hoje", HOJE, "u")).toEqual([
      { tipo: "eq", coluna: "papel", valor: "providencias" },
      { tipo: "eq", coluna: "prazo", valor: HOJE },
    ]);
    expect(condicoesDoFiltro("abertos", "proximos", HOJE, "u")).toEqual([
      { tipo: "eq", coluna: "papel", valor: "providencias" },
      { tipo: "gt", coluna: "prazo", valor: HOJE },
      { tipo: "lte", coluna: "prazo", valor: "2026-12-29" },
    ]);
    expect(condicoesDoFiltro("abertos", "vencidos", HOJE, "u-1", true)).toEqual([
      { tipo: "eq", coluna: "atribuida_a", valor: "u-1" },
      { tipo: "eq", coluna: "papel", valor: "providencias" },
      { tipo: "lt", coluna: "prazo", valor: HOJE },
    ]);
    // Paginação e visão mantêm o endereço antigo.
    expect(enderecoAntigo({ aba: "abertos", filtro: "vence-hoje", meus: true })).toEqual({ prazo: "vence_hoje", ver: "meus" });
    // Endereço novo tem prioridade.
    expect(lerConsulta({ caixa: "todos", prazo: "vencidos" }).aba).toBe("todos");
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
