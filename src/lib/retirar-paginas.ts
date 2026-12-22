import { sinaisDeDadosPessoais } from "../../supabase/functions/_shared/importacao";

// Fase 2.5i · páginas com dados pessoais saem do PDF NO NAVEGADOR, antes do envio (pedido do
// Rafael na homologação: o organograma da OSSHMTJ traz, na última página, o protocolo de
// assinaturas com nome, CPF e e-mail; o documento era recusado inteiro). Cada página é conferida
// sozinha; as que têm sinal saem, e o resto segue. O original com os dados nunca sai da máquina de
// quem envia. Depois, o conjunto que sobrou é conferido de novo (sinais que só aparecem somando
// páginas, como 5+ e-mails); com sinal, o arquivo é recusado como antes. Sem nenhuma página
// limpa, também. O servidor do Liame confere de novo os bytes armazenados.

export type PaginaRetirada = { pagina: number; sinal: string };
export type ResultadoRetirada =
  | { ok: true; bytes: Uint8Array; paginas: number; retiradas: PaginaRetirada[] }
  | { ok: false; sinal: string };

export async function retirarPaginasComDados(original: Uint8Array): Promise<ResultadoRetirada> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(original.slice(0));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const textos = Array.from({ length: totalPages }, (_, i) => text[i] ?? "");
  const retiradas: PaginaRetirada[] = [];
  textos.forEach((t, i) => {
    const sinal = sinaisDeDadosPessoais(t);
    if (sinal) retiradas.push({ pagina: i + 1, sinal });
  });
  const restantes = textos.filter((_, i) => !retiradas.some((r) => r.pagina === i + 1));
  if (restantes.length === 0) return { ok: false, sinal: retiradas[0]?.sinal ?? "CPF" };
  const sinalDoConjunto = sinaisDeDadosPessoais(restantes.join("\n"));
  if (sinalDoConjunto) return { ok: false, sinal: sinalDoConjunto };
  if (retiradas.length === 0) return { ok: true, bytes: original, paginas: totalPages, retiradas };

  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(original, { ignoreEncryption: false });
  for (const r of [...retiradas].reverse()) doc.removePage(r.pagina - 1);
  return { ok: true, bytes: await doc.save(), paginas: restantes.length, retiradas };
}

/** "Organograma.pdf" + páginas 6 e 7 → "Organograma (sem pág. 6, 7).pdf" (fica visível na conferência). */
export function nomeSemPaginas(nome: string, retiradas: PaginaRetirada[]): string {
  if (!retiradas.length) return nome;
  const base = nome.replace(/\.pdf$/i, "");
  return `${base} (sem pág. ${retiradas.map((r) => r.pagina).join(", ")}).pdf`.slice(-200);
}
