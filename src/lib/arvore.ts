import type { DocumentoItem } from "@/lib/processos";

// Árvore do processo no estilo do SEI, invertida (pacote D do plano de melhorias): o último
// documento em cima e a raiz (número do processo) embaixo. Pastas por mês de inclusão (pedido do
// Rafael no pacote UX, no lugar das pastas de 20 em romanos); o número de ordem de cada documento
// (1, 2, 3…) segue a ordem de inclusão e não muda ao inverter. Regra pura, testada em arvore.test.ts.

export type ItemArvore<T> = { doc: T; numero: number };
export type PastaArvore<T> = {
  /** Mês no formato AAAA-MM (fuso de Brasília). */
  chave: string;
  /** "Dezembro de 2026". */
  rotulo: string;
  itens: ItemArvore<T>[];
  aberta: boolean;
};

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/** Mês do documento no fuso de Brasília (o dia 1º às 01h UTC ainda é o mês anterior). */
export function mesDoDocumento(iso: string): string {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).formatToParts(new Date(iso));
  const ano = partes.find((p) => p.type === "year")!.value;
  const mes = partes.find((p) => p.type === "month")!.value;
  return `${ano}-${mes}`;
}

export function rotuloMes(chave: string): string {
  const [ano, mes] = chave.split("-");
  return `${MESES[Number(mes) - 1] ?? mes} de ${ano}`;
}

/**
 * Monta a árvore a partir dos documentos na ordem de inclusão (o mais antigo primeiro).
 * Devolve os meses do mais recente para o mais antigo e, dentro de cada um, os documentos do
 * último para o primeiro. Tudo num mês só: sem pastas (`semPastas`). Fica aberto o mês mais
 * recente e o do documento selecionado.
 */
export function montarArvore<T extends { id: string; criado_em: string }>(documentos: T[], selecionado?: string | null) {
  const pastas: PastaArvore<T>[] = [];
  documentos.forEach((doc, i) => {
    const chave = mesDoDocumento(doc.criado_em);
    let pasta = pastas.at(-1);
    if (!pasta || pasta.chave !== chave) {
      pasta = { chave, rotulo: rotuloMes(chave), itens: [], aberta: false };
      pastas.push(pasta);
    }
    pasta.itens.push({ doc, numero: i + 1 });
  });
  for (const p of pastas) p.itens.reverse();
  pastas.reverse();
  for (const p of pastas) p.aberta = p === pastas[0] || p.itens.some((x) => x.doc.id === selecionado);
  return { pastas, semPastas: pastas.length <= 1, total: documentos.length };
}

// Nome na árvore, como no SEI ("Despacho …", "Ofício …"): o título quando já começa pelo tipo.
// Comparação só visual (S2 da auditoria do PR #24): sem diferença de maiúsculas, acentos e espaços.
const TIPO_CURTO: Record<DocumentoItem["tipo"], string> = { oficio_recebido: "Ofício", despacho: "Despacho", oficio_resposta: "Ofício", oficio: "Ofício" };
// Tipo por extenso para leitor de tela (S1): "Ofício" sozinho não diz se foi recebido ou enviado.
export const TIPO_COMPLETO: Record<DocumentoItem["tipo"], string> = {
  oficio_recebido: "Ofício recebido",
  despacho: "Despacho",
  oficio_resposta: "Ofício de resposta",
  oficio: "Ofício",
};
const normal = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").trim().toLocaleLowerCase("pt-BR");
export function nomeNaArvore(doc: Pick<DocumentoItem, "tipo" | "titulo">): string {
  const tipo = TIPO_CURTO[doc.tipo];
  const titulo = (doc.titulo ?? "").trim();
  if (!titulo) return tipo;
  return normal(titulo).startsWith(normal(tipo)) ? titulo : `${tipo} · ${titulo}`;
}
