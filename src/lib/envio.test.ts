import { describe, expect, it } from "vitest";
import { mensagemDoEnvio } from "./envio";

describe("mensagemDoEnvio (caixa sem ninguém)", () => {
  it("envio direto", () => {
    expect(mensagemDoEnvio({ entregues: ["HMTJ/HEAL/GEFIN"], nao_entregues: [], redirecionados: [] })).toBe(
      "Processo enviado para HMTJ/HEAL/GEFIN.",
    );
  });
  it("redirecionado para a área de cima", () => {
    expect(
      mensagemDoEnvio({ entregues: ["HMTJ/HEAL/GEFIN"], redirecionados: [{ de: "HMTJ/HEAL/GEMOD", para: "HMTJ/HEAL/GEFIN" }] }),
    ).toBe("Processo enviado para HMTJ/HEAL/GEFIN. GEMOD ainda não tem pessoas habilitadas: foi para GEFIN.");
  });
  it("parcial: o que não pôde ser entregue fica na origem", () => {
    expect(mensagemDoEnvio({ entregues: ["HMTJ/HEAL/GEFIN"], nao_entregues: ["HMTJ/HEAL/E3"], origem_aberta: true })).toBe(
      "Processo enviado para HMTJ/HEAL/GEFIN. E3 não recebeu: não há pessoas habilitadas nem na área de cima. O processo continua aberto na sua área.",
    );
  });
  it("redirecionado para a própria área", () => {
    expect(
      mensagemDoEnvio({ entregues: [], redirecionados: [{ de: "HMTJ/HEAL/E4", para: "HMTJ/HEAL/GEMOD" }], origem_aberta: true }),
    ).toBe("Nada foi entregue em outra área. E4 ainda não tem pessoas habilitadas: foi para GEMOD. O processo continua aberto na sua área.");
  });
});
