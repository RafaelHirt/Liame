import { describe, expect, it } from "vitest";
import { alertaPrazo, FILTROS_CAIXA, somarDias, termoBusca, tomRetorno } from "./caixa";

describe("caixa", () => {
  it("soma dias atravessando mês e ano", () => {
    expect(somarDias("2026-12-30", 3)).toBe("2027-01-02");
    expect(somarDias("2027-02-27", 2)).toBe("2027-03-01");
  });

  it("termo de busca não altera o filtro do PostgREST", () => {
    expect(termoBusca("LIA-2026.000453")).toBe("LIA-2026.000453");
    expect(termoBusca("Ofício nº 12/2026")).toBe("Ofício nº 12/2026");
    expect(termoBusca('a,b)or(id.eq.1*%"\\')).toBe("a b or id.eq.1");
    expect(termoBusca("  ")).toBe("");
    expect(termoBusca("x".repeat(200))).toHaveLength(80);
  });

  it("alerta de prazo: vencidos (vermelho) separados dos que vencem hoje e nos próximos 3 dias (aviso)", () => {
    expect(alertaPrazo({ vencidos: 0, venceHoje: 0, proximos: 0 })).toBeNull();
    expect(alertaPrazo({ vencidos: 2, venceHoje: 1, proximos: 3 })).toEqual({
      tom: "perigo",
      destaque: "2 processos com prazo vencido.",
      complemento: "1 vence hoje; 3 vencem nos próximos 3 dias.",
    });
    expect(alertaPrazo({ vencidos: 1, venceHoje: 0, proximos: 0 })).toEqual({
      tom: "perigo",
      destaque: "1 processo com prazo vencido.",
      complemento: null,
    });
    // Vencer hoje não é atraso: aviso, não vermelho, e nunca contado como vencido.
    expect(alertaPrazo({ vencidos: 0, venceHoje: 2, proximos: 1 })).toEqual({
      tom: "alerta",
      destaque: "2 processos vencem hoje.",
      complemento: "1 vence nos próximos 3 dias.",
    });
    expect(alertaPrazo({ vencidos: 0, venceHoje: 0, proximos: 10 })).toEqual({
      tom: "alerta",
      destaque: "10 processos vencem nos próximos 3 dias.",
      complemento: null,
    });
    expect(alertaPrazo({ vencidos: 0, venceHoje: 0, proximos: 1 })?.destaque).toBe("1 processo vence nos próximos 3 dias.");
  });

  it("retorno programado: vencido antes de hoje, alerta até 3 dias, neutro depois", () => {
    expect(tomRetorno("2026-12-18", "2026-12-19")).toBe("perigo");
    expect(tomRetorno("2026-12-19", "2026-12-19")).toBe("alerta");
    expect(tomRetorno("2026-12-22", "2026-12-19")).toBe("alerta");
    expect(tomRetorno("2026-12-23", "2026-12-19")).toBe("neutro");
  });

  it("a Pesquisa não tem filtro por área (isso é o Controle de Processos)", () => {
    expect(FILTROS_CAIXA).toEqual(["abertos", "risco", "respondidos", "todos"]);
  });
});
