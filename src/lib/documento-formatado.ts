import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import type { JSONContent } from "@tiptap/core";
import { OrderedList } from "@tiptap/extension-list";
import TextAlign from "@tiptap/extension-text-align";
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
// listas numeradas (1., 1.1., a), I), marcadores, subitens, tabelas e alinhamento de parágrafo.
// Sem links, imagens ou HTML.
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
  TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
];

export type ConteudoDocumento = JSONContent;

// Mesma regra de privado.no_valido no banco (auditoria do PR #33, I3): tipos, chaves, atributos e
// filhos conferidos nó a nó. Qualquer estrutura estranha dá "inválido" (nunca erro na tela).
const INLINE = ["text", "hardBreak"];
const BLOCOS = ["paragraph", "heading", "bulletList", "orderedList", "table", "horizontalRule"];
const FILHOS: Record<string, string[]> = {
  "": ["doc"],
  doc: BLOCOS,
  paragraph: INLINE,
  heading: INLINE,
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: BLOCOS,
  table: ["tableRow"],
  tableRow: ["tableCell", "tableHeader"],
  tableCell: BLOCOS,
  tableHeader: BLOCOS,
};
const CHAVES = new Set(["type", "content", "marks", "attrs", "text"]);
const MARCAS = new Set(["bold", "italic", "underline"]);
const FORMATOS = new Set(["1", "a", "A", "i", "I"]);
const ALINHAMENTOS = new Set(["left", "center", "right", "justify"]);
const alinhamentoValido = (a: Record<string, unknown>) => !("textAlign" in a) || a.textAlign === null || (typeof a.textAlign === "string" && ALINHAMENTOS.has(a.textAlign));
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const inteiro = (v: unknown, re: RegExp) => typeof v === "number" && Number.isInteger(v) && re.test(String(v));

const COM_FILHOS = new Set(["doc", "bulletList", "orderedList", "listItem", "table", "tableRow", "tableCell", "tableHeader"]);

function noValido(n: unknown, pai: string, profundidade: number): boolean {
  if (profundidade > 40 || !objeto(n) || typeof n.type !== "string") return false;
  const tipo = n.type;
  if (Object.keys(n).some((k) => !CHAVES.has(k))) return false;
  if (!(FILHOS[pai] ?? []).includes(tipo)) return false;
  // Marcas simples no texto e na quebra de linha (o editor marca a quebra quando a seleção passa por ela).
  if ("marks" in n) {
    if ((tipo !== "text" && tipo !== "hardBreak") || !Array.isArray(n.marks)) return false;
    if (!n.marks.every((m) => objeto(m) && typeof m.type === "string" && MARCAS.has(m.type) && Object.keys(m).every((k) => k === "type"))) return false;
  }
  if (tipo === "text") return typeof n.text === "string" && n.text !== "" && !("content" in n) && !("attrs" in n);
  if ("text" in n) return false;
  // Propriedade presente com valor nulo é recusada, como no banco (S1 da reauditoria).
  const attrs = "attrs" in n ? n.attrs : {};
  if (!objeto(attrs)) return false;
  const chaves = Object.keys(attrs);
  if (tipo === "heading") {
    if (chaves.some((k) => k !== "level" && k !== "textAlign") || (attrs.level !== 2 && attrs.level !== 3) || !alinhamentoValido(attrs)) return false;
  } else if (tipo === "paragraph") {
    if (chaves.some((k) => k !== "textAlign") || !alinhamentoValido(attrs)) return false;
  } else if (tipo === "orderedList") {
    if (chaves.some((k) => k !== "start" && k !== "type")) return false;
    if (attrs.start != null && !(inteiro(attrs.start, /^[0-9]{1,6}$/) && (attrs.start as number) >= 1)) return false;
    if (attrs.type != null && !(typeof attrs.type === "string" && FORMATOS.has(attrs.type))) return false;
  } else if (tipo === "tableCell" || tipo === "tableHeader") {
    if (chaves.some((k) => !["colspan", "rowspan", "colwidth", "align"].includes(k))) return false;
    if (attrs.align != null && !["left", "center", "right"].includes(attrs.align as string)) return false;
    for (const k of ["colspan", "rowspan"]) if (k in attrs && !inteiro(attrs[k], /^[1-9][0-9]?$/)) return false;
    if (attrs.colwidth != null && !(Array.isArray(attrs.colwidth) && attrs.colwidth.every((w) => inteiro(w, /^[0-9]{1,4}$/)))) return false;
  } else if (chaves.length) {
    return false;
  }
  const filhos = "content" in n ? n.content : [];
  if (!Array.isArray(filhos)) return false;
  if ((tipo === "hardBreak" || tipo === "horizontalRule") && filhos.length) return false;
  if (COM_FILHOS.has(tipo) && !filhos.length) return false;
  if (tipo === "listItem" && !(objeto(filhos[0]) && filhos[0].type === "paragraph")) return false;
  return filhos.every((f) => noValido(f, tipo, profundidade + 1));
}

/**
 * Tamanho do conteúdo como o banco mede (octet_length(conteudo::text)): o Postgres escreve o JSON
 * com um espaço depois de cada ":" e de cada ",". Medir igual evita aceitar aqui o que o banco recusa.
 */
export function tamanhoNoBanco(c: unknown): number {
  let separadores = 0;
  const contar = (v: unknown) => {
    if (Array.isArray(v)) {
      separadores += Math.max(0, v.length - 1);
      v.forEach(contar);
    } else if (objeto(v)) {
      const valores = Object.values(v).filter((x) => x !== undefined);
      separadores += valores.length + Math.max(0, valores.length - 1);
      valores.forEach(contar);
    }
  };
  contar(c);
  return new TextEncoder().encode(JSON.stringify(c)).length + separadores;
}

/** Mesma regra do banco: só a estrutura que o editor do Liame produz. Nunca lança erro. */
export function conteudoValido(c: unknown): c is ConteudoDocumento {
  try {
    if (tamanhoNoBanco(c) > 1_000_000) return false;
    return noValido(c, "", 0);
  } catch {
    return false;
  }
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

// Espaços nas pontas: a mesma lista de privado.aparar (espaço, tab, \n, \r, \f, \v).
const aparar = (t: string) => t.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");

/**
 * Texto simples a partir do JSON. O banco deriva o mesmo texto (privado.texto_do_conteudo) e é o
 * dele que fica gravado; aqui serve para a tela mostrar o tamanho e o texto antes de salvar.
 */
export function textoDe(c: ConteudoDocumento): string {
  const linhas: string[] = [];
  const inline = (n: JSONContent): string =>
    n.type === "text" ? (n.text ?? "") : n.type === "hardBreak" ? "\n" : (n.content ?? []).map(inline).join("");
  // numeracao: número do item pai quando a lista numerada (1.) está dentro de outra (1.1., 1.1.1.).
  const bloco = (n: JSONContent, prefixo = "", numeracao = "") => {
    switch (n.type) {
      case "paragraph":
      case "heading":
        linhas.push(prefixo + inline(n));
        break;
      case "bulletList":
      case "orderedList":
        (n.content ?? []).forEach((item, i) => {
          const tipo = String(n.attrs?.type ?? "1");
          const decimal = n.type === "orderedList" && tipo === "1";
          const numero = decimal ? `${numeracao}${Number(n.attrs?.start ?? 1) + i}.` : "";
          const marca = n.type === "bulletList" ? "•" : decimal ? numero : marcador(tipo, Number(n.attrs?.start ?? 1) + i);
          (item.content ?? []).forEach((filho, j) => bloco(filho, j === 0 ? `${prefixo}${marca} ` : `${prefixo}   `, numero));
        });
        break;
      case "table":
        (n.content ?? []).forEach((linha) => {
          const celulas = (linha.content ?? []).map((cel) => aparar((cel.content ?? []).map(inline).join(" ")));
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
  return aparar(linhas.join("\n").replace(/\n{3,}/g, "\n\n"));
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

/** Tamanho máximo do texto de um documento (o mesmo do banco). */
export const MAXIMO_TEXTO = 100000;

/**
 * Troca as linhas do topo (cabeçalho do ofício: "Área destinatária:", "Processo no órgão:") na
 * formatação, sem mexer no resto (auditoria do PR #33, I2). As linhas do topo são reconhecidas pelo
 * texto que mostram, com ou sem negrito, itálico ou sublinhado. Linha que não mudou fica como estava
 * (com a formatação dela); linha trocada mantém as marcas da linha que substitui, quando elas são as
 * mesmas no texto todo. O parágrafo vazio que separa o topo do corpo também fica.
 * Devolve null se o topo não for só parágrafos de texto (aí não dá para trocar com segurança).
 */
export function trocarTopo(c: ConteudoDocumento, rotulos: string[], novas: string[]): ConteudoDocumento | null {
  // Cada "linha" é um trecho de texto: um parágrafo inteiro (Enter) ou um pedaço entre quebras de
  // linha (Shift+Enter). As linhas do topo são reconhecidas pelo texto, com ou sem marcas (I2 e I1 da
  // reauditoria); a forma de escrever da pessoa é mantida.
  type Linha = { nos: JSONContent[]; quebra?: JSONContent };
  const blocos = c.content ?? [];
  const linhasDe = (n: JSONContent): Linha[] | null => {
    if (n.type !== "paragraph") return null;
    const ls: Linha[] = [{ nos: [] }];
    for (const f of n.content ?? []) {
      if (f.type === "text") ls[ls.length - 1]!.nos.push(f);
      else if (f.type === "hardBreak") {
        ls[ls.length - 1]!.quebra = f;
        ls.push({ nos: [] });
      } else return null;
    }
    return ls;
  };
  const textoLinha = (l: Linha) => l.nos.map((t) => t.text ?? "").join("");
  const paragrafo = (ls: Linha[]): JSONContent => {
    const content = ls.flatMap((l, k) => (k < ls.length - 1 ? [...l.nos, l.quebra ?? { type: "hardBreak" }] : l.nos));
    return content.length ? { type: "paragraph", content } : { type: "paragraph" };
  };
  // Linhas do topo e o formato original: quantas linhas havia em cada parágrafo (Enter separa
  // parágrafos, Shift+Enter separa linhas dentro de um). O formato é mantido na troca.
  const antigas: Linha[] = [];
  const grupos: number[] = [];
  let resto: Linha[] | null = null;
  let i = 0;
  while (i < blocos.length) {
    const ls = linhasDe(blocos[i]!);
    if (!ls) break;
    let k = 0;
    while (k < ls.length && rotulos.some((r) => textoLinha(ls[k]!).startsWith(r))) k++;
    if (k === 0) break;
    antigas.push(...ls.slice(0, k));
    grupos.push(k);
    i++;
    if (k < ls.length) {
      resto = ls.slice(k);
      break;
    }
  }
  const proximo = !resto && i > 0 && blocos[i] ? linhasDe(blocos[i]!) : null;
  const separador = proximo && proximo.length === 1 && textoLinha(proximo[0]!) === "" ? blocos[i]! : null;
  if (separador) i++;
  // Sem topo antes: o topo novo ganha a linha em branco; com topo, a separação original fica
  // (linha em branco, nenhuma, ou o resto do mesmo parágrafo) — I1 da conferência.
  const comSeparador = separador ?? (antigas.length || resto ? null : { type: "paragraph" });
  const marcasDe = (l: Linha | undefined) => {
    const ts = l?.nos ?? [];
    const m = JSON.stringify(ts[0]?.marks ?? []);
    return ts.length && ts.every((t) => JSON.stringify(t.marks ?? []) === m) ? ts[0]!.marks : undefined;
  };
  const usadas = new Set<number>();
  const linha = (t: string, pos: number): Linha => {
    const igual = antigas.findIndex((l, k) => !usadas.has(k) && textoLinha(l) === t);
    const quebra = antigas[pos]?.quebra;
    if (igual >= 0) {
      usadas.add(igual);
      return { nos: antigas[igual]!.nos, quebra: quebra ?? antigas[igual]!.quebra };
    }
    const marcas = marcasDe(antigas[pos]);
    return { nos: t ? [{ type: "text", text: t, ...(marcas?.length ? { marks: marcas } : {}) }] : [], quebra };
  };
  const linhas = novas.map(linha);
  // Distribui as linhas novas nos parágrafos originais, na ordem; linhas a mais vão no último.
  const tamanhos = grupos.length ? [...grupos] : [1];
  const partes: Linha[][] = [];
  let pos = 0;
  tamanhos.forEach((n, g) => {
    const ate = g === tamanhos.length - 1 ? linhas.length : Math.min(linhas.length, pos + n);
    if (grupos.length === 0) {
      for (let k = pos; k < ate; k++) partes.push([linhas[k]!]);
    } else if (ate > pos) partes.push(linhas.slice(pos, ate));
    pos = Math.max(pos, ate);
  });
  if (resto) {
    if (partes.length) partes[partes.length - 1] = [...partes[partes.length - 1]!, ...resto];
    else partes.push(resto);
  }
  const topo: JSONContent[] = partes.map(paragrafo);
  if (linhas.length && comSeparador) topo.push(comSeparador);
  const content = [...topo, ...blocos.slice(i)];
  return { ...c, content: content.length ? content : [{ type: "paragraph" }] };
}

/**
 * Códigos de tentativas de salvar cujo resultado é incerto (o banco pode ter gravado). Sucesso
 * limpa a lista; recusa definitiva a mantém; resultado incerto acrescenta a tentativa (até 100).
 */
export function pendentesDepois(pendentes: string[], operacao: string, r: { ok: boolean; incerto?: boolean }): string[] {
  if (r.ok) return [];
  return r.incerto ? [...pendentes, operacao].slice(-100) : pendentes;
}

