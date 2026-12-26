import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Contraste mínimo WCAG AA (4,5:1) para texto normal, sobre as cores do tema em globals.css.
const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");
// Modo escuro (Pacote Cliente, 1.9): o bloco html[data-tema="escuro"] fora da impressão.
const inicioEscuro = css.indexOf('html[data-tema="escuro"] {');
const escuro = css.slice(inicioEscuro, css.indexOf("}", inicioEscuro));
const corEm = (fonte: string) => (nome: string) => {
  const m = fonte.match(new RegExp(`--color-${nome}:\\s*(#[0-9a-f]{6})`, "i"));
  if (!m) throw new Error(`cor ${nome} ausente`);
  return m[1];
};
const cor = corEm(css);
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
    // Texto sobre fundo forte (botões, dicas, avisos): auditoria do PR #28, I5.
    ["sobre-forte", "marca"],
    ["sobre-forte", "marca-escura"],
    ["sobre-forte", "tinta"],
    ["sobre-forte", "perigo"],
    ["sobre-forte", "alerta"],
    ["sobre-forte", "info"],
  ])("%s sobre %s ≥ 4,5:1, no claro e no escuro", (frente, fundo) => {
    expect(contraste(cor(frente), cor(fundo))).toBeGreaterThanOrEqual(4.5);
    const noEscuro = corEm(escuro);
    expect(contraste(noEscuro(frente), noEscuro(fundo))).toBeGreaterThanOrEqual(4.5);
  });

  it("texto base de 15 px", () => {
    expect(css).toMatch(/body\s*{[^}]*font-size:\s*15px/);
  });
});
