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

  it("texto base de 15 px na escala 100% (em rem, para a escala da Aparência valer)", () => {
    expect(css).toMatch(/body\s*{[^}]*font-size:\s*0\.9375rem/);
  });
});

// Paletas da Aparência (Figma etapa 2): cada uma sobrescreve só algumas cores; o resto vem do
// claro (ou do escuro). Os pares que usam a cor de destaque precisam de AA em todas.
const bloco = (seletor: string) => {
  const i = css.indexOf(`${seletor} {`);
  if (i < 0) throw new Error(`bloco ${seletor} ausente`);
  return css.slice(i, css.indexOf("}", i));
};
const comBase = (base: (n: string) => string, extra: string) => (nome: string) => {
  const m = extra.match(new RegExp(`--color-${nome}:\\s*(#[0-9a-f]{6})`, "i"));
  return m ? m[1]! : base(nome);
};
describe.each(["branco", "cinza", "azul", "rosa", "roxo"])("paleta %s: contraste WCAG AA", (paleta) => {
  const claro = comBase(cor, bloco(`html[data-paleta="${paleta}"]`));
  const noEscuro = comBase(corEm(escuro), bloco(`html[data-tema="escuro"][data-paleta="${paleta}"]`));
  it.each([
    ["marca", "cartao"],
    ["marca", "papel"],
    ["marca-escura", "marca-suave"],
    ["marca-escura", "cartao"],
    ["sobre-forte", "marca"],
    ["sobre-forte", "marca-escura"],
    ["tinta", "papel"],
    ["apagado", "papel"],
    ["apagado", "linha-2"],
  ])("%s sobre %s, no claro e no escuro", (frente, fundo) => {
    expect(contraste(claro(frente), claro(fundo))).toBeGreaterThanOrEqual(4.5);
    expect(contraste(noEscuro(frente), noEscuro(fundo))).toBeGreaterThanOrEqual(4.5);
  });
  it("lateral escura o bastante para o texto branco do menu", () => {
    expect(contraste("#ffffff", claro("lateral"))).toBeGreaterThanOrEqual(7);
    expect(contraste("#ffffff", noEscuro("lateral"))).toBeGreaterThanOrEqual(7);
  });
});
