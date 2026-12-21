import { describe, expect, it } from "vitest";
import { type ItemPainel, progressoPainel } from "./painel-implantacao";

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
