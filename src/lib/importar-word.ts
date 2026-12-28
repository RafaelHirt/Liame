import { generateJSON } from "@tiptap/react";
import { type ConteudoDocumento, conteudoDeTexto, conteudoValido, EXTENSOES } from "@/lib/documento-formatado";

/** Tamanho máximo do arquivo do Word aceito (lido só no navegador). */
export const MAXIMO_WORD = 10 * 1024 * 1024;

/**
 * Lê um .docx no navegador (nada sai do computador) e devolve o conteúdo no formato do editor.
 * Só fica o que o editor aceita (parágrafos, seções, listas, negrito, itálico, sublinhado,
 * tabelas); imagens, links e estilos do Word saem. Se algo não passar, fica o texto simples.
 */
export async function importarWord(arquivo: File): Promise<{ ok: true; conteudo: ConteudoDocumento } | { ok: false; mensagem: string }> {
  if (!/\.docx$/i.test(arquivo.name)) return { ok: false, mensagem: "Escolha um arquivo do Word (.docx)." };
  if (arquivo.size > MAXIMO_WORD) return { ok: false, mensagem: "Arquivo grande demais (até 10 MB)." };
  try {
    const mammoth = (await import("mammoth/mammoth.browser")).default;
    const buffer = await arquivo.arrayBuffer();
    const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buffer }, { ignoreEmptyParagraphs: true });
    const semImagens = html.replace(/<img\b[^>]*>/gi, "");
    const json = generateJSON(semImagens, EXTENSOES) as ConteudoDocumento;
    if (conteudoValido(json)) return { ok: true, conteudo: json };
    const texto = new DOMParser().parseFromString(semImagens, "text/html").body.innerText ?? "";
    return { ok: true, conteudo: conteudoDeTexto(texto) };
  } catch {
    return { ok: false, mensagem: "Não foi possível ler o arquivo. Confira se é um .docx e tente de novo." };
  }
}
