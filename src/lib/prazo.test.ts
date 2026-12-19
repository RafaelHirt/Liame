import { describe, expect, it } from "vitest";
import { diasEntre, formatarDia, hojeISO, rotuloPrazo, situacao } from "./prazo";

describe("prazo", () => {
  it("hoje no fuso de São Paulo, mesmo quando em UTC já é o dia seguinte", () => {
    expect(hojeISO(new Date("2026-12-20T02:30:00Z"))).toBe("2026-12-19");
    expect(hojeISO(new Date("2026-12-20T03:30:00Z"))).toBe("2026-12-20");
  });

  it("dias entre datas, atravessando o ano", () => {
    expect(diasEntre("2026-12-30", "2027-01-02")).toBe(3);
    expect(diasEntre("2026-12-19", "2026-12-17")).toBe(-2);
  });

  it("formata coluna date sem deslocar o dia", () => {
    expect(formatarDia("2026-12-01")).toBe("01/12/2026");
  });

  it.each([
    ["2026-12-17", null, "vencido", "Vencido há 2 dias"],
    ["2026-12-18", null, "vencido", "Vencido há 1 dia"],
    ["2026-12-19", null, "hoje", "Vence hoje"],
    ["2026-12-21", null, "risco", "Vence em 2 dias"],
    ["2026-12-22", null, "risco", "Vence em 3 dias"],
    ["2026-12-23", null, "no_prazo", "4 dias restantes"],
    ["2026-12-10", "2026-12-10", "respondido", "Respondido no prazo"],
    ["2026-12-10", "2026-12-12", "respondido_atraso", "Respondido com atraso"],
  ])("prazo %s, concluído %s → %s", (prazo, concluido, chave, rotulo) => {
    expect(situacao(prazo, concluido, "2026-12-19")).toMatchObject({ chave, rotulo });
  });

  it("rótulo do tipo de prazo", () => {
    expect(rotuloPrazo("corridos", 10)).toBe("10 dias corridos");
    expect(rotuloPrazo("uteis", 1)).toBe("1 dia útil");
    expect(rotuloPrazo("uteis", 5)).toBe("5 dias úteis");
    expect(rotuloPrazo("data_fixa", null)).toBe("data fixa");
  });
});
