import { describe, expect, it } from "vitest";
import { diasEntre, formatarDia, hojeISO, indicadoresDePrazo, restante, resumoAguardando, rotuloPrazo, situacao } from "./prazo";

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

  it("vencer hoje é alerta; vermelho só para atraso", () => {
    expect(situacao("2026-12-19", null, "2026-12-19").tom).toBe("alerta");
    expect(situacao("2026-12-18", null, "2026-12-19").tom).toBe("perigo");
  });

  it.each([
    ["2026-12-17", "vencido há 2 dias", "perigo"],
    ["2026-12-18", "vencido há 1 dia", "perigo"],
    ["2026-12-19", "vence hoje", "alerta"],
    ["2026-12-20", "falta 1 dia", "alerta"],
    ["2026-12-22", "faltam 3 dias", "alerta"],
    ["2026-12-23", "faltam 4 dias", "neutro"],
  ])("restante até %s", (data, texto, tom) => {
    expect(restante(data, "2026-12-19")).toEqual(expect.objectContaining({ texto, tom }));
  });

  it("dias até o prazo viram à meia-noite de São Paulo, não de UTC", () => {
    // 23h30 de 19/12 em São Paulo = 02h30 de 20/12 em UTC: ainda falta 1 dia para 20/12.
    expect(restante("2026-12-20", hojeISO(new Date("2026-12-20T02:30:00Z"))).texto).toBe("falta 1 dia");
    expect(restante("2026-12-20", hojeISO(new Date("2026-12-20T03:30:00Z"))).texto).toBe("vence hoje");
  });

  it("indicadores: os dois prazos, o mais urgente primeiro, sem misturar", () => {
    expect(indicadoresDePrazo("2026-12-27", { para: "HMTJ/HEAL", data: "2026-12-17" }, "2026-12-19")).toEqual([
      { rotulo: "Devolver a HMTJ/HEAL", data: "2026-12-17", texto: "vencido há 2 dias", tom: "perigo" },
      { rotulo: "Prazo do órgão", data: "2026-12-27", texto: "faltam 8 dias", tom: "neutro" },
    ]);
    expect(indicadoresDePrazo("2026-12-20", { para: "HMTJ/HEAL", data: "2026-12-26" }, "2026-12-19").map((i) => i.rotulo)).toEqual([
      "Prazo do órgão",
      "Devolver a HMTJ/HEAL",
    ]);
    expect(indicadoresDePrazo("2026-12-20", null, "2026-12-19")).toHaveLength(1);
  });
});

describe("resumoAguardando", () => {
  it("um retorno: aviso só se vencer depois do prazo", () => {
    expect(resumoAguardando(1, 0)).toEqual({ mais: null, aviso: null });
    expect(resumoAguardando(1, 1)).toEqual({ mais: null, aviso: "O retorno pedido vence depois do prazo do órgão." });
  });
  it("vários retornos: conta as outras áreas e quantas ultrapassam o prazo, mesmo que não seja o mais próximo", () => {
    expect(resumoAguardando(2, 0)).toEqual({ mais: "e mais 1 área", aviso: null });
    expect(resumoAguardando(3, 1)).toEqual({ mais: "e mais 2 áreas", aviso: "1 de 3 áreas aguardadas tem retorno depois do prazo do órgão." });
    expect(resumoAguardando(3, 2).aviso).toBe("2 de 3 áreas aguardadas têm retorno depois do prazo do órgão.");
  });
  it("sem retorno pendente: nada", () => {
    expect(resumoAguardando(0, 0)).toEqual({ mais: null, aviso: null });
  });
});
