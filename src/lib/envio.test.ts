import { describe, expect, it } from "vitest";
import { mensagemDoEnvio } from "./envio";

describe("mensagemDoEnvio (caixa sem usuários habilitados)", () => {
  it("envio direto", () => {
    expect(mensagemDoEnvio({ entregues: ["HMTJ/HEAL/GEFIN"], nao_entregues: [], redirecionados: [] })).toBe(
      "Processo enviado para HMTJ/HEAL/GEFIN.",
    );
  });
  it("redirecionado para a área de cima, com caminhos completos (S2)", () => {
    expect(
      mensagemDoEnvio({ entregues: ["HMTJ/HEAL/DIR"], redirecionados: [{ de: "HMTJ/HEAL/GEMOD", para: "HMTJ/HEAL/DIR" }] }),
    ).toBe("Processo encaminhado para HMTJ/HEAL/DIR porque HMTJ/HEAL/GEMOD está sem usuários habilitados.");
  });
  it("direto e redirecionado juntos", () => {
    expect(
      mensagemDoEnvio({
        entregues: ["HMTJ/HEAL/DIR", "HMTJ/HEAL/GEPES"],
        redirecionados: [{ de: "HMTJ/HEAL/GEMOD", para: "HMTJ/HEAL/DIR" }],
      }),
    ).toBe("Processo enviado para HMTJ/HEAL/GEPES. Processo encaminhado para HMTJ/HEAL/DIR porque HMTJ/HEAL/GEMOD está sem usuários habilitados.");
  });
  it("parcial: o que não pôde ser entregue fica na origem", () => {
    expect(mensagemDoEnvio({ entregues: ["HMTJ/HEAL/GEFIN"], nao_entregues: ["HMTJ/HEAL/E3"], origem_aberta: true })).toBe(
      "Processo enviado para HMTJ/HEAL/GEFIN. Não entregue a HMTJ/HEAL/E3: a caixa e as áreas de cima estão sem usuários habilitados. O processo continua aberto na sua área.",
    );
  });
  it("redirecionado para a própria área", () => {
    expect(
      mensagemDoEnvio({ entregues: [], redirecionados: [{ de: "HMTJ/HEAL/E4", para: "HMTJ/HEAL/GEMOD" }], origem_aberta: true }),
    ).toBe("HMTJ/HEAL/E4 está sem usuários habilitados e quem recebe por ela é a sua área (HMTJ/HEAL/GEMOD): o processo continua aberto nela.");
  });
  it("sem resultado do banco", () => {
    expect(mensagemDoEnvio(null)).toBe("Processo enviado.");
    expect(mensagemDoEnvio({ entregues: [] })).toBe("Nenhuma área recebeu o processo.");
  });
});
