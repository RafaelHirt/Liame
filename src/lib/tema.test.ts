import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Contraste mínimo WCAG AA (4,5:1) para texto normal, sobre as cores do tema em globals.css.
const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");
const cor = (nome: string) => {
  const m = css.match(new RegExp(`--color-${nome}:\\s*(#[0-9a-f]{6})`, "i"));
  if (!m) throw new Error(`cor ${nome} ausente`);
  return m[1];
};
const luminancia = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe("tema: contraste WCAG AA", () => {
  it.each([
    ["tinta", "papel"],
    ["tinta", "cartao"],
    ["tinta-2", "papel"],
    ["apagado", "papel"],
    ["apagado", "cartao"],
    ["apagado", "linha-2"],
    ["marca", "cartao"],
    ["marca", "papel"],
    ["marca-escura", "marca-suave"],
    ["alerta", "alerta-suave"],
    ["alerta", "cartao"],
    ["perigo", "perigo-suave"],
    ["perigo", "cartao"],
    ["info", "info-suave"],
    ["info", "cartao"],
    ["cartao", "marca"],
  ])("%s sobre %s ≥ 4,5:1", (frente, fundo) => {
    expect(contraste(cor(frente), cor(fundo))).toBeGreaterThanOrEqual(4.5);
  });

  it("texto base de 15 px", () => {
    expect(css).toMatch(/body\s*{[^}]*font-size:\s*15px/);
  });
});
