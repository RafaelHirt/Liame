import { describe, expect, it } from "vitest";
import { conteudoDeTexto, conteudoValido, secoes, textoDe } from "./documento-formatado";

const doc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Análise" }] },
    { type: "paragraph", content: [{ type: "text", text: "Texto ", marks: [{ type: "bold" }] }, { type: "text", text: "fictício" }] },
    {
      type: "orderedList",
      attrs: { type: "1", start: 1 },
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Primeiro" }] }] },
        {
          type: "listItem",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Segundo" }] },
            {
              type: "orderedList",
              attrs: { type: "a", start: 1 },
              content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "alínea" }] }] }],
            },
          ],
        },
      ],
    },
    {
      type: "table",
      content: [
        { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Item" }] }] }] },
        { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph" }] }] },
      ],
    },
  ],
};

describe("documento formatado", () => {
  it("aceita só os tipos do editor", () => {
    expect(conteudoValido(doc)).toBe(true);
    expect(conteudoValido({ type: "doc", content: [{ type: "image", attrs: { src: "x" } }] })).toBe(false);
    expect(conteudoValido({ type: "doc", content: [{ type: "text", text: "x", marks: [{ type: "link" }] }] })).toBe(false);
    expect(conteudoValido({ type: "doc", content: [{ type: "orderedList", attrs: { type: "x" } }] })).toBe(false);
    expect(conteudoValido({ type: "paragraph" })).toBe(false);
    expect(conteudoValido(null)).toBe(false);
  });

  it("gera o texto simples com numeração, alíneas e tabela (sem linhas vazias)", () => {
    expect(textoDe(doc as never)).toBe("Análise\nTexto fictício\n1. Primeiro\n2. Segundo\n   a) alínea\nItem");
  });

  it("monta o sumário pelas seções", () => {
    expect(secoes(doc as never)).toEqual([{ nivel: 2, texto: "Análise", indice: 0 }]);
  });

  it("texto antigo vira parágrafos", () => {
    const c = conteudoDeTexto("a\r\n\r\nb");
    expect(c.content).toHaveLength(3);
    expect(textoDe(c)).toBe("a\n\nb");
  });
});
