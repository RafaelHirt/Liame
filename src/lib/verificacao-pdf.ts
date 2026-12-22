import { sinaisDeDadosPessoais } from "../../supabase/functions/_shared/importacao";

// Análise de um PDF no servidor do Liame (B1 e I1 da reauditoria do PR #13), sem depender de chave
// nem de rede, para ser testada com PDFs fictícios de verdade pelo mesmo extrator.
//
// Página a página: uma página com menos de TEXTO_MINIMO_POR_PAGINA caracteres (sem espaços) é tida
// como digitalizada (imagem, sem texto verificável). Basta UMA página assim para o arquivo contar
// como "sem texto": páginas com bastante texto não compensam uma página digitalizada.

export const TEXTO_MINIMO_POR_PAGINA = 20;

export type AnalisePdf = { paginas: number; paginasSemTexto: number; semTexto: boolean; sinal: string | null };

export async function analisarPdf(bytes: Uint8Array): Promise<AnalisePdf> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes.slice(0));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const paginas = Math.max(1, totalPages);
  const textos = Array.from({ length: paginas }, (_, i) => text[i] ?? "");
  const paginasSemTexto = textos.filter((t) => t.replace(/\s+/g, "").length < TEXTO_MINIMO_POR_PAGINA).length;
  return { paginas, paginasSemTexto, semTexto: paginasSemTexto > 0, sinal: sinaisDeDadosPessoais(textos.join("\n")) };
}
