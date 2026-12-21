import { describe, expect, it } from "vitest";
import { type ItemPainel, progressoPainel, soFaltaAdministrador } from "./painel-implantacao";

const item = (etapa: string, ok: boolean, obrigatoria = true): ItemPainel => ({ etapa, rotulo: `Item ${etapa}`, ok, obrigatoria, detalhe: null });

describe("progressoPainel", () => {
  it("conta só os obrigatórios e lista o que falta", () => {
    const p = progressoPainel([item("unidades", true), item("areas", true), item("administrador", false), item("organograma", false, false)]);
    expect(p).toEqual({ feitos: 2, total: 3, percentual: 67, faltam: ["Item administrador"] });
  });
  it("painel vazio não divide por zero", () => {
    expect(progressoPainel([]).percentual).toBe(0);
  });
});

describe("soFaltaAdministrador", () => {
  it("verdadeiro só quando o administrador é a única pendência obrigatória", () => {
    expect(soFaltaAdministrador([item("unidades", true), item("administrador", false), item("monitores", false, false)])).toBe(true);
    expect(soFaltaAdministrador([item("unidades", false), item("administrador", false)])).toBe(false);
    expect(soFaltaAdministrador([item("administrador", true)])).toBe(false);
  });
});
