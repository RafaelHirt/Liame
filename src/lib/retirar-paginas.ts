import { sinaisDeDadosPessoais } from "../../supabase/functions/_shared/importacao";
import type { PDFContext, PDFDict as TPDFDict, PDFRawStream as TPDFRawStream } from "pdf-lib";

// Fase 2.5i · páginas com dados pessoais saem do PDF NO NAVEGADOR, antes do envio (pedido do
// Rafael na homologação: o organograma da OSSHMTJ traz, na última página, o protocolo de
// assinaturas com nome, CPF e e-mail). O original com os dados nunca sai da máquina.
//
// Como o PDF novo é montado (B1 das auditorias do PR #14):
//   1. documento NOVO só com as páginas aprovadas; cada uma fica só com o essencial (tamanho,
//      rotação, conteúdo, recursos), sem anotações, links, metadados ou miniaturas;
//   2. os recursos são podados de forma RECURSIVA: o conteúdo de cada página é lido por um
//      analisador de verdade (strings, hexadecimal, nomes com "#xx", imagens embutidas) e, de cada
//      recurso (fontes, imagens, formulários, padrões, estados gráficos), fica só o que o operador
//      usa. Formulários, padrões, máscaras e fontes Type3 têm os próprios recursos podados do
//      mesmo jeito. Assim nada que só a página retirada desenhava continua alcançável;
//   3. o arquivo final é conferido antes do envio, e o envio para se qualquer conferência falhar:
//      a) estrutura: refazendo a poda no arquivo novo nada sai, e não sobra formulário, imagem ou
//         padrão que nenhuma página desenhe;
//      b) texto: nenhum CPF, e-mail, telefone ou palavra exclusiva das páginas retiradas nos bytes,
//         nos fluxos descomprimidos, nas strings (literais e hexadecimais, latin1 e UTF-16);
//      c) aparência: cada página mantida gera a MESMA lista de operações de desenho do pdf.js que
//         a página original e o mesmo texto (I1 da reauditoria: imagem perdida = página em branco);
//      d) a extração de texto não acha sinal de dados pessoais.
//
// I2 da primeira auditoria: retirada automática só para sinais de alta confiança (CPF, protocolo
// de assinaturas, e-mails, telefones, matrículas). "Remuneração individual" é heurística: a página
// não é omitida em silêncio nem enviada; o arquivo volta com o número da página.

export type PaginaRetirada = { pagina: number; sinal: string };
export type ResultadoRetirada =
  | { ok: true; bytes: Uint8Array; paginas: number; paginasOriginais: number; retiradas: PaginaRetirada[] }
  | { ok: false; motivo: "sinal"; sinal: string; pagina?: number }
  | { ok: false; motivo: "retirada_incompleta"; paginas: number[] };

const RETIRADA_AUTOMATICA = new Set(["CPF", "assinaturas", "e-mails", "telefones", "matrículas"]);
const CHAVES_DA_PAGINA = new Set(["Type", "Parent", "MediaBox", "CropBox", "BleedBox", "TrimBox", "ArtBox", "Rotate", "UserUnit", "Resources", "Contents", "Group"]);
const TIPOS_DE_RECURSO = ["Font", "XObject", "ExtGState", "Pattern", "Shading", "ColorSpace", "Properties"] as const;
type TipoRecurso = (typeof TIPOS_DE_RECURSO)[number];
const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
// B1 da reauditoria em dd701f6: metadados presos a recursos mantidos (XMP de formulário ou imagem,
// dados privados de aplicativo, arquivos associados, ligações com a estrutura do documento) podem
// carregar dados pessoais e não mudam o desenho: saem de todos os objetos antes da montagem.
const CHAVES_DE_METADADOS = new Set(["Metadata", "PieceInfo", "LastModified", "AF", "OPI", "StructParent", "StructParents"]);

export async function retirarPaginasComDados(original: Uint8Array): Promise<ResultadoRetirada> {
  const textos = await textosPorPagina(original);
  const retiradas: PaginaRetirada[] = [];
  for (const [i, t] of textos.entries()) {
    const sinal = sinaisDeDadosPessoais(t);
    if (!sinal) continue;
    if (!RETIRADA_AUTOMATICA.has(sinal)) return { ok: false, motivo: "sinal", sinal, pagina: i + 1 };
    retiradas.push({ pagina: i + 1, sinal });
  }
  const manter = textos.map((_, i) => i).filter((i) => !retiradas.some((r) => r.pagina === i + 1));
  if (manter.length === 0) return { ok: false, motivo: "sinal", sinal: retiradas[0]?.sinal ?? "CPF" };
  const sinalDoConjunto = sinaisDeDadosPessoais(manter.map((i) => textos[i]).join("\n"));
  if (sinalDoConjunto) return { ok: false, motivo: "sinal", sinal: sinalDoConjunto };
  if (retiradas.length === 0) return { ok: true, bytes: original, paginas: textos.length, paginasOriginais: textos.length, retiradas };

  try {
    const bytes = await montarSo(original, manter);
    const exclusivos = textoExclusivo(
      retiradas.map((r) => textos[r.pagina - 1]!),
      manter.map((i) => textos[i]!),
    );
    const conferido =
      (await estruturaEnxuta(bytes, manter.length)) &&
      (await semTextoExclusivo(bytes, exclusivos)) &&
      (await mesmaAparencia(original, bytes, manter, manter.map((i) => textos[i]!)));
    if (!conferido) return { ok: false, motivo: "retirada_incompleta", paginas: retiradas.map((r) => r.pagina) };
    return { ok: true, bytes, paginas: manter.length, paginasOriginais: textos.length, retiradas };
  } catch {
    return { ok: false, motivo: "retirada_incompleta", paginas: retiradas.map((r) => r.pagina) };
  }
}

async function textosPorPagina(bytes: Uint8Array): Promise<string[]> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes.slice(0));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return Array.from({ length: totalPages }, (_, i) => text[i] ?? "");
}

// ------------------------------------------------------------------------------------------------
// Analisador de fluxo de conteúdo (ISO 32000, 7.8): o que cada operador usa dos recursos e as
// strings desenhadas. Strings literais (com escapes e parênteses aninhados), hexadecimais, nomes
// com "#xx", arrays, dicionários e imagens embutidas (BI … ID … EI, cujos bytes são pulados).

type Ficha =
  | { t: "nome"; v: string }
  | { t: "num" }
  | { t: "str"; v: Uint8Array }
  | { t: "arr"; v: Ficha[] }
  | { t: "dic"; v: Ficha[] }
  | { t: "abre"; v: "[" | "<<" };
export type UsoDoConteudo = { usos: Record<TipoRecurso, Set<string>>; strings: Uint8Array[] };

const BRANCO = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
const ehHex = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);

export function analisarConteudo(b: Uint8Array): UsoDoConteudo {
  const usos = Object.fromEntries(TIPOS_DE_RECURSO.map((t) => [t, new Set<string>()])) as UsoDoConteudo["usos"];
  const strings: Uint8Array[] = [];
  let pilha: Ficha[] = [];
  const nomeEm = (f: Ficha | undefined) => (f?.t === "nome" ? f.v : null);
  const usa = (tipo: TipoRecurso, f: Ficha | undefined) => {
    const n = nomeEm(f);
    if (n) usos[tipo].add(n);
  };
  const fechar = (abre: "[" | "<<") => {
    const k = pilha.map((f) => f.t === "abre" && f.v === abre).lastIndexOf(true);
    if (k < 0) throw new Error("conteudo_invalido");
    const itens = pilha.slice(k + 1);
    pilha = pilha.slice(0, k);
    pilha.push(abre === "[" ? { t: "arr", v: itens } : { t: "dic", v: itens });
  };
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i]!;
    if (BRANCO.has(c)) {
      i++;
    } else if (c === 0x25) {
      while (i < n && b[i] !== 10 && b[i] !== 13) i++;
    } else if (c === 0x28) {
      const out: number[] = [];
      let prof = 1;
      i++;
      while (i < n && prof > 0) {
        const d = b[i]!;
        if (d === 0x5c) {
          const e = b[i + 1];
          i += 2;
          if (e === undefined) break;
          const mapa: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12, 40: 40, 41: 41, 92: 92 };
          if (e in mapa) out.push(mapa[e]!);
          else if (e >= 48 && e <= 55) {
            let o = e - 48;
            for (let k = 0; k < 2 && b[i]! >= 48 && b[i]! <= 55; k++) o = o * 8 + (b[i++]! - 48);
            out.push(o & 255);
          } else if (e === 13) {
            if (b[i] === 10) i++;
          } else if (e !== 10) out.push(e);
          continue;
        }
        if (d === 0x28) prof++;
        if (d === 0x29 && --prof === 0) {
          i++;
          break;
        }
        out.push(d);
        i++;
      }
      const s = Uint8Array.from(out);
      strings.push(s);
      pilha.push({ t: "str", v: s });
    } else if (c === 0x3c && b[i + 1] === 0x3c) {
      pilha.push({ t: "abre", v: "<<" });
      i += 2;
    } else if (c === 0x3e && b[i + 1] === 0x3e) {
      fechar("<<");
      i += 2;
    } else if (c === 0x3c) {
      let h = "";
      i++;
      while (i < n && b[i] !== 0x3e) {
        if (ehHex(b[i]!)) h += String.fromCharCode(b[i]!);
        i++;
      }
      i++;
      if (h.length % 2) h += "0";
      const s = Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
      strings.push(s);
      pilha.push({ t: "str", v: s });
    } else if (c === 0x5b) {
      pilha.push({ t: "abre", v: "[" });
      i++;
    } else if (c === 0x5d) {
      fechar("[");
      i++;
    } else if (c === 0x7b || c === 0x7d || c === 0x29 || c === 0x3e) {
      i++;
    } else if (c === 0x2f) {
      i++;
      const bytes: number[] = [];
      while (i < n && !BRANCO.has(b[i]!) && !DELIM.has(b[i]!)) {
        if (b[i] === 0x23 && ehHex(b[i + 1] ?? 0) && ehHex(b[i + 2] ?? 0)) {
          bytes.push(parseInt(String.fromCharCode(b[i + 1]!, b[i + 2]!), 16));
          i += 3;
        } else bytes.push(b[i++]!);
      }
      pilha.push({ t: "nome", v: latin1(Uint8Array.from(bytes)) });
    } else {
      const ini = i;
      while (i < n && !BRANCO.has(b[i]!) && !DELIM.has(b[i]!)) i++;
      const tok = latin1(b.subarray(ini, i));
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) {
        pilha.push({ t: "num" });
        continue;
      }
      const ult = pilha[pilha.length - 1];
      switch (tok) {
        case "Do":
          usa("XObject", ult);
          break;
        case "Tf":
          usa("Font", pilha[0]);
          break;
        case "gs":
          usa("ExtGState", ult);
          break;
        case "sh":
          usa("Shading", ult);
          break;
        case "cs":
        case "CS":
          usa("ColorSpace", ult);
          break;
        case "scn":
        case "SCN":
          usa("Pattern", ult);
          break;
        case "BDC":
        case "DP":
          usa("Properties", pilha[1]);
          break;
        case "ID": {
          // Imagem embutida: o espaço de cor pode ser um recurso; os bytes da imagem são pulados.
          for (let k = 0; k + 1 < pilha.length; k++) {
            const chave = nomeEm(pilha[k]);
            if (chave === "CS" || chave === "ColorSpace") usa("ColorSpace", pilha[k + 1]);
          }
          i++;
          let fim = -1;
          for (let k = i; k + 1 < n; k++) {
            if (b[k] === 0x45 && b[k + 1] === 0x49 && (k === 0 || BRANCO.has(b[k - 1]!)) && (k + 2 >= n || BRANCO.has(b[k + 2]!))) {
              fim = k;
              break;
            }
          }
          if (fim < 0) throw new Error("imagem_embutida_sem_fim");
          i = fim + 2;
          break;
        }
      }
      if (tok !== "BI") pilha = [];
    }
  }
  return { usos, strings };
}

// ------------------------------------------------------------------------------------------------
// Poda recursiva dos recursos.

type PdfLib = typeof import("pdf-lib");

/**
 * Poda os recursos de `conteudo` (página, formulário, padrão, máscara, fonte Type3): devolve um
 * dicionário novo só com o que os operadores usam e poda, recursivamente, quem tem recursos
 * próprios. Formulário sem recursos próprios usa os do pai: os nomes dele entram no pai.
 * `alcancados` recebe todo objeto de desenho que continua no arquivo; `removeu` diz se algo saiu.
 */
function podar(
  lib: PdfLib,
  ctx: PDFContext,
  recursos: TPDFDict | undefined,
  conteudo: Uint8Array,
  estado: { visitados: Set<unknown>; alcancados: Set<unknown>; removeu: boolean },
): TPDFDict {
  const { PDFDict, PDFName, PDFRawStream } = lib;
  const uso = analisarConteudo(conteudo);
  const novo = ctx.obj({});
  const feitos = new Set<string>();
  const fila: [TipoRecurso, string][] = TIPOS_DE_RECURSO.flatMap((t) => [...uso.usos[t]].map((nome) => [t, nome] as [TipoRecurso, string]));
  const herdarDe = (fluxo: Uint8Array) => {
    const u = analisarConteudo(fluxo).usos;
    for (const t of TIPOS_DE_RECURSO) for (const nome of u[t]) fila.push([t, nome]);
  };
  /** Fluxo com recursos próprios: poda dentro dele; sem recursos: os nomes dele entram aqui. */
  const descer = (fluxo: TPDFRawStream, conteudoDele?: Uint8Array) => {
    estado.alcancados.add(fluxo);
    const dados = conteudoDele ?? decodificar(lib, fluxo);
    const res = fluxo.dict.lookup(PDFName.of("Resources"));
    if (!(res instanceof PDFDict)) return herdarDe(dados);
    if (estado.visitados.has(fluxo)) return;
    estado.visitados.add(fluxo);
    fluxo.dict.set(PDFName.of("Resources"), podar(lib, ctx, res, dados, estado));
  };
  const imagem = (obj: unknown) => {
    if (!(obj instanceof PDFRawStream)) return;
    estado.alcancados.add(obj);
    for (const k of ["SMask", "Mask"]) {
      const m = obj.dict.lookup(PDFName.of(k));
      if (m instanceof PDFRawStream) estado.alcancados.add(m);
    }
  };
  const estadoGrafico = (obj: unknown) => {
    if (!(obj instanceof PDFDict)) return;
    const mascara = obj.lookup(PDFName.of("SMask"));
    if (mascara instanceof PDFDict) {
      const g = mascara.lookup(PDFName.of("G"));
      if (g instanceof PDFRawStream) descer(g);
    }
  };

  while (fila.length) {
    const [tipo, nome] = fila.shift()!;
    if (feitos.has(`${tipo}\0${nome}`)) continue;
    feitos.add(`${tipo}\0${nome}`);
    const dic = recursos?.lookup(PDFName.of(tipo));
    if (!(dic instanceof PDFDict)) continue;
    const achado = dic.entries().find(([k]) => k.decodeText() === nome);
    if (!achado) continue;
    const [chave, valor] = achado;
    let destino = novo.lookup(PDFName.of(tipo));
    if (!(destino instanceof PDFDict)) {
      destino = ctx.obj({});
      novo.set(PDFName.of(tipo), destino);
    }
    (destino as TPDFDict).set(chave, valor);
    const obj = ctx.lookup(valor);
    if (tipo === "XObject" && obj instanceof PDFRawStream) {
      if (obj.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Form")) descer(obj);
      else imagem(obj);
    } else if (tipo === "Pattern") {
      if (obj instanceof PDFRawStream) descer(obj);
      else if (obj instanceof PDFDict) estadoGrafico(obj.lookup(PDFName.of("ExtGState")));
    } else if (tipo === "ExtGState") {
      estadoGrafico(obj);
    } else if (tipo === "Font" && obj instanceof PDFDict && obj.lookup(PDFName.of("Subtype")) === PDFName.of("Type3")) {
      // Fonte Type3: cada glifo é um fluxo de conteúdo; os recursos dela são podados pelo uso de todos.
      const glifos = obj.lookup(PDFName.of("CharProcs"));
      const partes: Uint8Array[] = [];
      if (glifos instanceof PDFDict) for (const [, ref] of glifos.entries()) {
        const g = ctx.lookup(ref);
        if (g instanceof PDFRawStream) partes.push(decodificar(lib, g), Uint8Array.of(10));
      }
      const todos = concatenar(partes);
      const res = obj.lookup(PDFName.of("Resources"));
      if (res instanceof PDFDict) {
        if (!estado.visitados.has(obj)) {
          estado.visitados.add(obj);
          obj.set(PDFName.of("Resources"), podar(lib, ctx, res, todos, estado));
        }
      } else herdarDe(todos);
    }
  }
  // Algo deixou de entrar? (na conferência, o arquivo novo não pode ter nada sobrando)
  if (recursos) {
    for (const tipo of TIPOS_DE_RECURSO) {
      const antes = recursos.lookup(PDFName.of(tipo));
      const depois = novo.lookup(PDFName.of(tipo));
      const qtd = (d: unknown) => (d instanceof PDFDict ? d.keys().length : 0);
      if (qtd(antes) > qtd(depois)) estado.removeu = true;
    }
    for (const k of recursos.keys()) if (!TIPOS_DE_RECURSO.includes(k.decodeText() as TipoRecurso) && k.decodeText() !== "ProcSet") estado.removeu = true;
  }
  return novo;
}

function decodificar(lib: PdfLib, fluxo: TPDFRawStream): Uint8Array {
  return lib.decodePDFRawStream(fluxo).decode();
}

function concatenar(partes: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let k = 0;
  for (const p of partes) {
    out.set(p, k);
    k += p.length;
  }
  return out;
}

/** Conteúdo da página (um fluxo ou vários, unidos com quebra de linha). */
function conteudoDaPagina(lib: PdfLib, ctx: PDFContext, node: TPDFDict): Uint8Array {
  const { PDFArray, PDFName, PDFRawStream } = lib;
  const c = node.lookup(PDFName.of("Contents"));
  const fluxos = c instanceof PDFArray ? c.asArray().map((r) => ctx.lookup(r)) : c ? [c] : [];
  const partes: Uint8Array[] = [];
  for (const s of fluxos) {
    if (!(s instanceof PDFRawStream)) throw new Error("conteudo_desconhecido");
    partes.push(decodificar(lib, s), Uint8Array.of(10));
  }
  return concatenar(partes);
}

/** Documento novo só com as páginas `manter` (índices a partir de 0), enxutas e com recursos podados. */
async function montarSo(original: Uint8Array, manter: number[]): Promise<Uint8Array> {
  const lib = await import("pdf-lib");
  const { PDFDocument, PDFName } = lib;
  const fonte = await PDFDocument.load(original, { updateMetadata: false });
  tirarMetadados(lib, fonte.context);
  const estado = { visitados: new Set<unknown>(), alcancados: new Set<unknown>(), removeu: false };
  for (const i of manter) {
    const node = fonte.getPage(i).node;
    const conteudo = conteudoDaPagina(lib, fonte.context, node);
    node.set(PDFName.of("Resources"), podar(lib, fonte.context, node.Resources(), conteudo, estado));
    for (const chave of node.keys()) if (!CHAVES_DA_PAGINA.has(chave.decodeText())) node.delete(chave);
  }
  const novo = await PDFDocument.create({ updateMetadata: false });
  for (const p of await novo.copyPages(fonte, manter)) novo.addPage(p);
  return novo.save({ useObjectStreams: false });
}

/** Tira as chaves de metadados de todo dicionário (também os embutidos em outros e os de fluxos). */
function tirarMetadados(lib: PdfLib, ctx: PDFContext): void {
  for (const [, obj] of ctx.enumerateIndirectObjects()) percorrerDicionarios(lib, obj, (d) => {
    for (const k of d.keys()) if (CHAVES_DE_METADADOS.has(k.decodeText())) d.delete(k);
  });
}

function percorrerDicionarios(lib: PdfLib, obj: unknown, fazer: (d: TPDFDict) => void): void {
  const { PDFDict, PDFArray, PDFRawStream } = lib;
  const d = obj instanceof PDFRawStream ? obj.dict : obj;
  if (d instanceof PDFDict) {
    fazer(d);
    for (const [, v] of d.entries()) if (v instanceof PDFDict || v instanceof PDFArray) percorrerDicionarios(lib, v, fazer);
  } else if (d instanceof PDFArray) for (const v of d.asArray()) if (v instanceof PDFDict || v instanceof PDFArray) percorrerDicionarios(lib, v, fazer);
}

// ------------------------------------------------------------------------------------------------
// Conferências do arquivo novo.

/** a) Refazer a poda no arquivo novo não tira nada, e nenhum formulário, imagem ou padrão sobra sem uso. */
async function estruturaEnxuta(bytes: Uint8Array, paginas: number): Promise<boolean> {
  const lib = await import("pdf-lib");
  const { PDFDocument, PDFRawStream, PDFName } = lib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.getPageCount() !== paginas) return false;
  const estado = { visitados: new Set<unknown>(), alcancados: new Set<unknown>(), removeu: false };
  for (const p of doc.getPages()) podar(lib, doc.context, p.node.Resources(), conteudoDaPagina(lib, doc.context, p.node), estado);
  if (estado.removeu) return false;
  let comMetadados = false;
  for (const [, obj] of doc.context.enumerateIndirectObjects())
    percorrerDicionarios(lib, obj, (d) => {
      if (d.keys().some((k) => CHAVES_DE_METADADOS.has(k.decodeText()))) comMetadados = true;
      const tipo = d.lookup(PDFName.of("Type"));
      if (tipo === PDFName.of("Metadata") || tipo === PDFName.of("EmbeddedFile") || tipo === PDFName.of("Filespec")) comMetadados = true;
    });
  if (comMetadados) return false;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const sub = obj.dict.lookup(PDFName.of("Subtype"));
    const ehDesenho = sub === PDFName.of("Form") || sub === PDFName.of("Image") || obj.dict.lookup(PDFName.of("PatternType")) !== undefined;
    if (ehDesenho && !estado.alcancados.has(obj)) return false;
  }
  return true;
}

/** CPFs, e-mails, telefones e palavras (6+ letras) das páginas retiradas que não aparecem nas mantidas. */
function textoExclusivo(retirados: string[], mantidos: string[]): string[] {
  const resto = mantidos.join("\n").toLowerCase();
  const fichas = new Set<string>();
  for (const t of retirados) {
    for (const m of t.matchAll(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\(?\d{2}\)?\s?9?\d{4}-?\d{4}/g)) {
      fichas.add(m[0]);
      // CPF e telefone também só com os dígitos (outra formatação no arquivo).
      if (/\d/.test(m[0]) && !m[0].includes("@")) fichas.add(m[0].replace(/\D/g, ""));
    }
    for (const m of t.matchAll(/[A-Za-zÀ-ÿ]{6,}/g)) fichas.add(m[0]);
  }
  const digitos = resto.replace(/\D/g, "");
  // Mesma regra da conferência (aparece): palavra só conta como presente nas mantidas se estiver
  // inteira. "Valente" dentro de "equivalente" não tira o sobrenome da lista (I1 do PR #15).
  return [...fichas].filter((f) => !aparece(resto, f.toLowerCase()) && !(/^\d+$/.test(f) && digitos.includes(f)));
}

/** b) Nada exclusivo das páginas retiradas em nenhuma representação: bytes, fluxos, strings (hex, UTF-16). */
async function semTextoExclusivo(bytes: Uint8Array, exclusivos: string[]): Promise<boolean> {
  if (!exclusivos.length) return true;
  const lib = await import("pdf-lib");
  const { PDFDocument, PDFRawStream, PDFDict, PDFArray, PDFString, PDFHexString } = lib;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const partes = [latin1(bytes)];
  const utf16 = (s: Uint8Array) => {
    let t = "";
    for (let k = s[0] === 0xfe && s[1] === 0xff ? 2 : 0; k + 1 < s.length; k += 2) t += String.fromCharCode((s[k]! << 8) | s[k + 1]!);
    return t;
  };
  const strings = (s: Uint8Array) => partes.push(latin1(s), utf16(s));
  const visitar = (o: unknown) => {
    if (o instanceof PDFString || o instanceof PDFHexString) partes.push(o.decodeText(), latin1(o.asBytes()));
    else if (o instanceof PDFArray) o.asArray().forEach(visitar);
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) visitar(v);
  };
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      visitar(obj.dict);
      let dados: Uint8Array;
      try {
        dados = decodificar(lib, obj);
      } catch {
        continue; // imagem (DCT/JPX): os bytes crus já entram na conferência
      }
      partes.push(latin1(dados), ...utf16TodasAsFormas(dados));
      try {
        analisarConteudo(dados).strings.forEach(strings);
      } catch {
        // não é fluxo de conteúdo (fonte, perfil de cor): o texto decodificado já entrou acima
      }
    } else visitar(obj);
  }
  const tudo = partes.join("\n").toLowerCase();
  return !exclusivos.some((f) => aparece(tudo, f.toLowerCase()));
}

/**
 * CPF, e-mail, telefone e dígitos: em qualquer posição. Palavras: só inteiras. Sem isso, "Document"
 * da página retirada batia em "documentation" da licença embutida numa fonte da página mantida, e um
 * arquivo correto era recusado (organograma do CRER na homologação).
 */
function aparece(tudo: string, f: string): boolean {
  if (!/^[a-zà-ÿ]+$/.test(f)) return tudo.includes(f);
  for (let k = tudo.indexOf(f); k >= 0; k = tudo.indexOf(f, k + 1)) {
    if (!/[a-zà-ÿ]/.test(tudo[k - 1] ?? "") && !/[a-zà-ÿ]/.test(tudo[k + f.length] ?? "")) return true;
  }
  return false;
}

/** O fluxo lido como UTF-16 nas duas ordens de bytes e nos dois alinhamentos (XMP, textos soltos). */
function utf16TodasAsFormas(b: Uint8Array): string[] {
  const out: string[] = [];
  for (const rotulo of ["utf-16be", "utf-16le"]) for (const ini of [0, 1]) out.push(new TextDecoder(rotulo).decode(b.subarray(ini, ini + ((b.length - ini) & ~1))));
  return out;
}

/** c) e d) Cada página mantida desenha exatamente o que desenhava e tem o mesmo texto, sem sinal. */
async function mesmaAparencia(original: Uint8Array, bytes: Uint8Array, manter: number[], textosMantidos: string[]): Promise<boolean> {
  const { getDocumentProxy } = await import("unpdf");
  const [a, b] = await Promise.all([getDocumentProxy(original.slice(0)), getDocumentProxy(bytes.slice(0))]);
  if (b.numPages !== manter.length) return false;
  for (const [k, i] of manter.entries()) {
    const [pa, pb] = await Promise.all([a.getPage(i + 1), b.getPage(k + 1)]);
    const [oa, ob] = await Promise.all([pa.getOperatorList(), pb.getOperatorList()]);
    if (oa.fnArray.length !== ob.fnArray.length || oa.fnArray.some((f, n) => f !== ob.fnArray[n])) return false;
  }
  const textos = await textosPorPagina(bytes);
  return textos.length === manter.length && textos.every((t, k) => t === textosMantidos[k]) && !sinaisDeDadosPessoais(textos.join("\n"));
}
