import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import type { JSONContent } from "@tiptap/core";
import { OrderedList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";

// O atributo "type" de <ol> não diferencia "a" de "A" no CSS: o formato vai também em
// data-formato, que diferencia, e é por ele que a folha mostra a), A), I –, i –.
const ListaNumerada = OrderedList.extend({
  addAttributes() {
    const pai = this.parent?.() ?? {};
    return {
      ...pai,
      type: {
        ...(pai as Record<string, object>).type,
        renderHTML: (a: { type?: string | null }) => (a.type ? { type: a.type, "data-formato": a.type } : {}),
      },
    };
  },
});

// Editor de documentos (Figma etapa 2). A formatação gravada é o JSON do editor, com só estes
// tipos (o banco confere a mesma lista em privado.conteudo_valido): parágrafos, seções (títulos),
// listas numeradas (1., a), I), marcadores, subitens e tabelas. Sem links, imagens ou HTML.
export const EXTENSOES = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    blockquote: false,
    code: false,
    codeBlock: false,
    link: false,
    strike: false,
    trailingNode: false,
    orderedList: false,
  }),
  ListaNumerada,
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
];

export type ConteudoDocumento = JSONContent;

const TIPOS = new Set([
  "doc", "paragraph", "text", "heading", "hardBreak", "horizontalRule",
  "bulletList", "orderedList", "listItem", "table", "tableRow", "tableCell", "tableHeader",
]);
const MARCAS = new Set(["bold", "italic", "underline"]);
const FORMATOS = new Set(["1", "a", "A", "i", "I"]);

/** Mesma regra do banco: só os tipos que o editor produz. */
export function conteudoValido(c: unknown): c is ConteudoDocumento {
  if (!c || typeof c !== "object" || (c as JSONContent).type !== "doc") return false;
  if (JSON.stringify(c).length > 1_000_000) return false;
  const ok = (n: JSONContent): boolean =>
    TIPOS.has(n.type ?? "") &&
    (n.marks ?? []).every((m) => MARCAS.has(m.type)) &&
    (n.type !== "orderedList" || n.attrs?.type == null || FORMATOS.has(String(n.attrs.type))) &&
    (n.content ?? []).every(ok);
  return ok(c as JSONContent);
}

/** Seções (títulos) do documento, para o sumário. */
export function secoes(c: ConteudoDocumento | null | undefined): { nivel: number; texto: string; indice: number }[] {
  const r: { nivel: number; texto: string; indice: number }[] = [];
  (c?.content ?? []).forEach((n, indice) => {
    if (n.type === "heading") {
      const texto = (n.content ?? []).map((t) => t.text ?? "").join("").trim();
      if (texto) r.push({ nivel: Number(n.attrs?.level ?? 2), texto, indice });
    }
  });
  return r;
}

/** Texto simples a partir do JSON (para busca e documentos sem formatação). */
export function textoDe(c: ConteudoDocumento): string {
  const linhas: string[] = [];
  const inline = (n: JSONContent): string =>
    n.type === "text" ? (n.text ?? "") : n.type === "hardBreak" ? "\n" : (n.content ?? []).map(inline).join("");
  const bloco = (n: JSONContent, prefixo = "") => {
    switch (n.type) {
      case "paragraph":
      case "heading":
        linhas.push(prefixo + inline(n));
        break;
      case "bulletList":
      case "orderedList":
        (n.content ?? []).forEach((item, i) => {
          const marca = n.type === "bulletList" ? "•" : marcador(String(n.attrs?.type ?? "1"), Number(n.attrs?.start ?? 1) + i);
          (item.content ?? []).forEach((filho, j) => bloco(filho, j === 0 ? `${prefixo}${marca} ` : `${prefixo}   `));
        });
        break;
      case "table":
        (n.content ?? []).forEach((linha) => {
          const celulas = (linha.content ?? []).map((cel) => (cel.content ?? []).map(inline).join(" ").trim());
          if (celulas.some(Boolean)) linhas.push(prefixo + celulas.join(" | "));
        });
        break;
      case "horizontalRule":
        linhas.push("—");
        break;
      default:
        (n.content ?? []).forEach((f) => bloco(f, prefixo));
    }
  };
  (c.content ?? []).forEach((n) => bloco(n));
  return linhas.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function marcador(tipo: string, n: number): string {
  if (tipo === "a") return `${String.fromCharCode(96 + ((n - 1) % 26) + 1)})`;
  if (tipo === "A") return `${String.fromCharCode(64 + ((n - 1) % 26) + 1)})`;
  if (tipo === "i" || tipo === "I") {
    const r = romano(n);
    return `${tipo === "i" ? r.toLowerCase() : r} -`;
  }
  return `${n}.`;
}
function romano(n: number): string {
  const t: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let r = "";
  for (const [v, s] of t) while (n >= v) { r += s; n -= v; }
  return r;
}

/** Documento só com texto vira parágrafos (para abrir no editor uma minuta antiga). */
export function conteudoDeTexto(texto: string): ConteudoDocumento {
  const paragrafos = texto.replace(/\r\n/g, "\n").split(/\n/);
  return {
    type: "doc",
    content: paragrafos.map((p) => (p ? { type: "paragraph", content: [{ type: "text", text: p }] } : { type: "paragraph" })),
  };
}
