import { describe, expect, it } from "vitest";
import { atributos, lerAparencia } from "./aparencia";

describe("aparência", () => {
  it("sem nada guardado: claro, verde, 100%", () => {
    expect(lerAparencia(() => null)).toEqual({ paleta: "verde", modo: "claro", escala: "100" });
  });
  it("valor desconhecido volta ao padrão", () => {
    const g: Record<string, string> = { liame_paleta: "laranja", liame_tema: "noite", liame_escala: "300" };
    expect(lerAparencia((k) => g[k] ?? null)).toEqual({ paleta: "verde", modo: "claro", escala: "100" });
  });
  it("lê o que foi guardado (inclusive o 'escuro' do modo escuro antigo)", () => {
    const g: Record<string, string> = { liame_paleta: "roxo", liame_tema: "escuro", liame_escala: "125" };
    expect(lerAparencia((k) => g[k] ?? null)).toEqual({ paleta: "roxo", modo: "escuro", escala: "125" });
  });
  it("automático segue o sistema; padrão não põe atributo", () => {
    expect(atributos({ paleta: "verde", modo: "auto", escala: "100" }, true)).toEqual({ tema: "escuro", modo: "auto", paleta: undefined, escala: undefined });
    expect(atributos({ paleta: "azul", modo: "auto", escala: "90" }, false)).toEqual({ tema: undefined, modo: "auto", paleta: "azul", escala: "90" });
    expect(atributos({ paleta: "verde", modo: "claro", escala: "100" }, true)).toEqual({ tema: undefined, modo: undefined, paleta: undefined, escala: undefined });
  });
});
