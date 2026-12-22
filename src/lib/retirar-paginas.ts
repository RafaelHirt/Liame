import { sinaisDeDadosPessoais } from "../../supabase/functions/_shared/importacao";

// Fase 2.5i · páginas com dados pessoais saem do PDF NO NAVEGADOR, antes do envio (pedido do
// Rafael na homologação: o organograma da OSSHMTJ traz, na última página, o protocolo de
// assinaturas com nome, CPF e e-mail). O original com os dados nunca sai da máquina.
//
// B1 da auditoria do PR #14: apagar a página (removePage) deixava o conteúdo dela dentro do
// arquivo. Agora o PDF enviado é um documento NOVO, montado só com as páginas aprovadas:
//   1. cada página aprovada fica só com o essencial (tamanho, rotação, conteúdo, recursos): sem
//      anotações, links, metadados ou miniaturas, que podem apontar para outras páginas;
//   2. dos recursos (fontes, imagens, formulários) ficam só os que o conteúdo da página usa, para
//      um dicionário compartilhado não levar junto o que só a página retirada desenhava;
//   3. o arquivo final é conferido antes do envio: nenhum texto exclusivo das páginas retiradas
//      (CPF, e-mail, telefone, palavras) pode aparecer nos bytes nem nos fluxos descomprimidos, o
//      número de páginas tem de bater e a extração de texto não pode achar sinal. Se não der para
//      garantir, o envio é interrompido com mensagem clara.
//
// I2 da mesma auditoria: retirada automática só para sinais de alta confiança (CPF, protocolo de
// assinaturas, e-mails, telefones, matrículas). "Remuneração individual" é heurística: a página
// não é omitida em silêncio nem enviada; o arquivo volta com o número da página.

export type PaginaRetirada = { pagina: number; sinal: string };
export type ResultadoRetirada =
  | { ok: true; bytes: Uint8Array; paginas: number; paginasOriginais: number; retiradas: PaginaRetirada[] }
  | { ok: false; motivo: "sinal"; sinal: string; pagina?: number }
  | { ok: false; motivo: "retirada_incompleta" };

const RETIRADA_AUTOMATICA = new Set(["CPF", "assinaturas", "e-mails", "telefones", "matrículas"]);
const CHAVES_DA_PAGINA = new Set(["Type", "Parent", "MediaBox", "CropBox", "BleedBox", "TrimBox", "ArtBox", "Rotate", "UserUnit", "Resources", "Contents"]);
const TIPOS_DE_RECURSO = ["Font", "XObject", "ExtGState", "Pattern", "Shading", "ColorSpace", "Properties"];
const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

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

  let bytes: Uint8Array;
  try {
    bytes = await montarSo(original, manter);
    const exclusivos = textoExclusivo(
      retiradas.map((r) => textos[r.pagina - 1]!),
      manter.map((i) => textos[i]!),
    );
    if (!(await conferirResultado(bytes, manter.length, exclusivos))) return { ok: false, motivo: "retirada_incompleta" };
  } catch {
    return { ok: false, motivo: "retirada_incompleta" };
  }
  return { ok: true, bytes, paginas: manter.length, paginasOriginais: textos.length, retiradas };
}

async function textosPorPagina(bytes: Uint8Array): Promise<string[]> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes.slice(0));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return Array.from({ length: totalPages }, (_, i) => text[i] ?? "");
}

/** Documento novo só com as páginas `manter` (índices a partir de 0), enxutas. */
async function montarSo(original: Uint8Array, manter: number[]): Promise<Uint8Array> {
  const { PDFDocument, PDFDict, PDFName, PDFArray, PDFRawStream, decodePDFRawStream } = await import("pdf-lib");
  const fonte = await PDFDocument.load(original, { updateMetadata: false });
  for (const i of manter) {
    const node = fonte.getPage(i).node;
    const c = node.lookup(PDFName.of("Contents"));
    const fluxos = c instanceof PDFArray ? c.asArray().map((r) => fonte.context.lookup(r)) : [c];
    const conteudo = fluxos.map((s) => (s instanceof PDFRawStream ? latin1(decodePDFRawStream(s).decode()) : "")).join("\n");
    const usados = new Set([...conteudo.matchAll(/\/([^\s/[\]()<>{}%]+)/g)].map((m) => m[1]!));
    // Recursos herdados entram explicitamente; de cada tipo, só os nomes que o conteúdo usa.
    const herdados = node.Resources();
    const novos = fonte.context.obj({});
    for (const tipo of TIPOS_DE_RECURSO) {
      const dic = herdados?.lookup(PDFName.of(tipo));
      if (!(dic instanceof PDFDict)) continue;
      const enxuto = fonte.context.obj({});
      for (const [nome, valor] of dic.entries()) if (usados.has(nome.decodeText())) enxuto.set(nome, valor);
      if (enxuto.keys().length) novos.set(PDFName.of(tipo), enxuto);
    }
    node.set(PDFName.of("Resources"), novos);
    for (const chave of node.keys()) if (!CHAVES_DA_PAGINA.has(chave.decodeText())) node.delete(chave);
  }
  const novo = await PDFDocument.create({ updateMetadata: false });
  for (const p of await novo.copyPages(fonte, manter)) novo.addPage(p);
  return novo.save({ useObjectStreams: false });
}

/** CPFs, e-mails, telefones e palavras (6+ letras) das páginas retiradas que não aparecem nas mantidas. */
function textoExclusivo(retirados: string[], mantidos: string[]): string[] {
  const resto = mantidos.join("\n").toLowerCase();
  const fichas = new Set<string>();
  for (const t of retirados) {
    for (const m of t.matchAll(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\(?\d{2}\)?\s?9?\d{4}-?\d{4}/g)) fichas.add(m[0]);
    for (const m of t.matchAll(/[A-Za-zÀ-ÿ]{6,}/g)) fichas.add(m[0]);
  }
  return [...fichas].filter((f) => !resto.includes(f.toLowerCase()));
}

/** Confere o arquivo novo: páginas, nada exclusivo das retiradas nos bytes e texto extraído sem sinal. */
async function conferirResultado(bytes: Uint8Array, paginas: number, exclusivos: string[]): Promise<boolean> {
  const { PDFDocument, PDFRawStream, decodePDFRawStream } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.getPageCount() !== paginas) return false;
  const partes = [latin1(bytes)];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    try {
      partes.push(latin1(decodePDFRawStream(obj).decode()));
    } catch {
      // imagem (DCT/JPX) ou filtro sem decodificador: os bytes crus já entram na conferência
    }
  }
  const tudo = partes.join("\n").toLowerCase();
  if (exclusivos.some((f) => tudo.includes(f.toLowerCase()))) return false;
  const textos = await textosPorPagina(bytes);
  return textos.length === paginas && !sinaisDeDadosPessoais(textos.join("\n"));
}
