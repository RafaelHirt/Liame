import { describe, expect, it } from "vitest";
import casos from "../../tests/fixtures/documento-formatado-casos.json";
import { mudarCampo, ROTULOS_TOPO, separarCabecalho } from "./cabecalho-oficio";
import { conteudoDeTexto, conteudoValido, secoes, textoDe, trocarTopo } from "./documento-formatado";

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

describe("auditoria do PR #33", () => {
  it("estrutura estranha é inválida sem lançar erro; lista com numeração padrão é válida (I1, I3)", () => {
    expect(conteudoValido({ type: "doc", content: { type: "paragraph" } })).toBe(false);
    expect(conteudoValido({ type: "doc", content: [{ type: "paragraph", content: [{ type: "paragraph" }] }] })).toBe(false);
    expect(conteudoValido({ type: "doc", content: [{ type: "paragraph", attrs: { style: "x" } }] })).toBe(false);
    expect(conteudoValido(null)).toBe(false);
    expect(conteudoValido("doc")).toBe(false);
    const lista = { type: "doc", content: [{ type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "um" }] }] }] }] };
    expect(conteudoValido(lista)).toBe(true);
    expect(textoDe(lista)).toBe("1. um");
  });

  it("trocar o cabeçalho mantém o resto da formatação (I2)", () => {
    const p = (t: string) => ({ type: "paragraph", content: [{ type: "text", text: t }] });
    const tabela = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p("Enviado")] }] }] };
    const c = { type: "doc", content: [p("Área destinatária: X — Y"), p("Processo no órgão: incluir no processo nº 42"), { type: "paragraph" }, { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Corpo" }] }, tabela] };
    const t = trocarTopo(c, ["Área destinatária:", "Processo no órgão:"], ["Área destinatária: X — Y", "Processo no órgão: incluir no processo nº 43"])!;
    expect(textoDe(t)).toBe("Área destinatária: X — Y\nProcesso no órgão: incluir no processo nº 43\n\nCorpo\nEnviado");
    expect(t.content!.slice(3)).toEqual(c.content.slice(3));
    // Sem cabeçalho: tira o topo e o parágrafo vazio.
    expect(textoDe(trocarTopo(c, ["Área destinatária:", "Processo no órgão:"], [])!)).toBe("Corpo\nEnviado");
  });
});

describe("reauditoria do PR #33", () => {
  it("os casos compartilhados com o banco dão o mesmo resultado (I1, I3)", () => {
    for (const v of casos.validos) expect(conteudoValido(v.doc), v.nome).toBe(true);
    for (const x of casos.invalidos) expect(conteudoValido(x.doc), x.nome).toBe(false);
  });

  it("cabeçalho em negrito: só a linha do campo muda; as outras e a tabela ficam com a formatação (I2)", () => {
    const b = [{ type: "bold" }];
    const tabela = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Deferido" }] }] }] }] };
    const area = { type: "paragraph", content: [{ type: "text", text: "Área destinatária: SES — JUR", marks: b }] };
    const proc = (n: string) => ({ type: "paragraph", content: [{ type: "text", text: "Processo no órgão: ", marks: b }, { type: "text", text: `incluir no processo nº ${n}` }] });
    const c = { type: "doc", content: [area, proc("42"), { type: "paragraph" }, tabela] };
    const t = trocarTopo(c, ["Área destinatária:", "Processo no órgão:"], ["Área destinatária: SES — JUR", "Processo no órgão: incluir no processo nº 43"])!;
    expect(textoDe(t)).toBe("Área destinatária: SES — JUR\nProcesso no órgão: incluir no processo nº 43\n\nDeferido");
    expect(t.content![0]).toEqual(area);
    expect(t.content![3]).toEqual(tabela);
    expect(t.content).toHaveLength(4);
    // Linha toda em negrito trocada continua em negrito.
    const t2 = trocarTopo(c, ["Área destinatária:", "Processo no órgão:"], ["Área destinatária: SES — COFIN", "Processo no órgão: incluir no processo nº 42"])!;
    expect(t2.content![0]).toEqual({ type: "paragraph", content: [{ type: "text", text: "Área destinatária: SES — COFIN", marks: b }] });
    expect(t2.content![1]).toEqual(proc("42"));
  });

  it("cabeçalho escrito com Shift+Enter: só a linha do campo muda; marcas, quebras e o corpo ficam (I1 da reauditoria)", () => {
    const b = [{ type: "bold" }];
    const tabela = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Deferido" }] }] }] }] };
    const rot = ["Área destinatária:", "Processo no órgão:"];
    const topo = (n: string) => ({
      type: "paragraph",
      content: [
        { type: "text", text: "Área destinatária: SES — JUR", marks: b },
        { type: "hardBreak", marks: b },
        { type: "text", text: `Processo no órgão: incluir no processo nº ${n}`, marks: b },
      ],
    });
    const c = { type: "doc", content: [topo("42"), { type: "paragraph" }, tabela] };
    expect(textoDe(c)).toBe("Área destinatária: SES — JUR\nProcesso no órgão: incluir no processo nº 42\n\nDeferido");
    const t = trocarTopo(c, rot, ["Área destinatária: SES — JUR", "Processo no órgão: incluir no processo nº 43"])!;
    expect(t).toEqual({ type: "doc", content: [topo("43"), { type: "paragraph" }, tabela] });
    expect(conteudoValido(t)).toBe(true);
    // Cabeçalho e corpo no mesmo parágrafo (só Shift+Enter): o corpo continua igual depois do cabeçalho.
    const junto = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Área destinatária: SES — JUR" },
            { type: "hardBreak" },
            { type: "text", text: "Processo no órgão: incluir no processo nº 42" },
            { type: "hardBreak" },
            { type: "hardBreak" },
            { type: "text", text: "Corpo em itálico", marks: [{ type: "italic" }] },
          ],
        },
        tabela,
      ],
    };
    const t2 = trocarTopo(junto, rot, ["Área destinatária: SES — JUR", "Processo no órgão: incluir no processo nº 44"])!;
    expect(textoDe(t2)).toBe("Área destinatária: SES — JUR\nProcesso no órgão: incluir no processo nº 44\n\nCorpo em itálico\nDeferido");
    expect(t2.content![0]!.content![5]).toEqual({ type: "text", text: "Corpo em itálico", marks: [{ type: "italic" }] });
    expect(t2.content![1]).toEqual(tabela);
    expect(conteudoValido(t2)).toBe(true);
  });

  it("texto e formatação trocam o topo do mesmo jeito: corpo colado (uma quebra) e mistura de Enter e Shift+Enter (I1 da conferência)", () => {
    const it_ = [{ type: "italic" }];
    const proc = (n: string) => ({ type: "text", text: `Processo no órgão: incluir no processo nº ${n}` });
    const campos = { area: "JUR", destino: "existente" as const, numero: "43" };
    const anterior = { ...campos, numero: "42" };
    const troca = (c: { type: string; content: unknown[] }) => {
      const antes = textoDe(c as never);
      const depois = mudarCampo(antes, "SES", "processo", campos, anterior);
      const t = trocarTopo(c as never, ROTULOS_TOPO, separarCabecalho(depois).linhas)!;
      expect(textoDe(t)).toBe(depois);
      expect(conteudoValido(t)).toBe(true);
      return { t, depois };
    };
    // Cabeçalho e corpo no mesmo parágrafo, com UMA quebra: o corpo continua colado.
    const colado = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Área destinatária: SES — JUR" }, { type: "hardBreak" }, proc("42"), { type: "hardBreak" }, { type: "text", text: "Corpo em itálico", marks: it_ }],
        },
      ],
    };
    const a = troca(colado);
    expect(a.depois).toBe("Área destinatária: SES — JUR\nProcesso no órgão: incluir no processo nº 43\nCorpo em itálico");
    expect(a.t).toEqual({ ...colado, content: [{ ...colado.content[0], content: [colado.content[0]!.content[0], { type: "hardBreak" }, proc("43"), { type: "hardBreak" }, colado.content[0]!.content[4]] }] });
    // Corpo em outro parágrafo, sem linha em branco (Enter direto): continua sem linha em branco.
    const semBranco = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Área destinatária: SES — JUR" }] }, { type: "paragraph", content: [proc("42")] }, { type: "paragraph", content: [{ type: "text", text: "Corpo" }] }] };
    expect(troca(semBranco).t.content).toHaveLength(3);
    // Mistura: área com Enter, processo e outra linha de topo com Shift+Enter: os parágrafos ficam como estavam.
    const mistura = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Área destinatária: SES — JUR" }] },
        { type: "paragraph", content: [proc("42"), { type: "hardBreak" }, { type: "text", text: "Processo no órgão: ver também o nº 7" }] },
        { type: "paragraph" },
        { type: "paragraph", content: [{ type: "text", text: "Corpo" }] },
      ],
    };
    const m = troca(mistura);
    expect(m.t.content![0]).toEqual(mistura.content[0]);
    expect(m.t.content![1]).toEqual({ type: "paragraph", content: [proc("43"), { type: "hardBreak" }, { type: "text", text: "Processo no órgão: ver também o nº 7" }] });
    expect(m.t.content!.slice(2)).toEqual(mistura.content.slice(2));
  });
});


describe("documentos do mega pacote: numeração 1.1. e alinhamento", () => {
  const item = (texto: string, ...filhos: object[]) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: texto }] }, ...filhos] });
  const lista = (...itens: object[]) => ({ type: "orderedList", attrs: { start: 1, type: null }, content: itens });

  it("lista numerada dentro de item numerado continua o número, igual ao banco", () => {
    const c = {
      type: "doc",
      content: [lista(item("Objeto", lista(item("Escopo", lista(item("Detalhe"))), item("Prazo"))), item("Valores", { type: "orderedList", attrs: { type: "a" }, content: [item("Custeio")] }))],
    };
    expect(conteudoValido(c)).toBe(true);
    expect(textoDe(c)).toBe(["1. Objeto", "   1.1. Escopo", "      1.1.1. Detalhe", "   1.2. Prazo", "2. Valores", "   a) Custeio"].join("\n"));
  });

  it("alinhamento: só os valores conhecidos, em parágrafo e seção", () => {
    const com = (attrs: object) => ({ type: "doc", content: [{ type: "paragraph", attrs, content: [{ type: "text", text: "x" }] }] });
    expect(conteudoValido(com({ textAlign: "center" }))).toBe(true);
    expect(conteudoValido(com({ textAlign: null }))).toBe(true);
    expect(conteudoValido(com({ textAlign: "meio" }))).toBe(false);
    expect(conteudoValido(com({ cor: "red" }))).toBe(false);
    expect(conteudoValido({ type: "doc", content: [{ type: "heading", attrs: { level: 2, textAlign: "right" }, content: [{ type: "text", text: "x" }] }] })).toBe(true);
  });
});
