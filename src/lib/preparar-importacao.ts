"use client";

// Importação com IA (2.5i), parte do navegador, comum à implantação e ao organograma do ente (I3 do
// PR #35): confere cada arquivo antes do envio (tipo, tamanho, páginas, dados pessoais; páginas com
// dados pessoais saem num PDF novo) e envia direto ao armazenamento privado, no caminho que o banco
// definiu. O servidor do Liame confere de novo os bytes armazenados antes de qualquer leitura.

import { adicionarArquivo } from "@/app/liame/(painel)/entidades/[id]/importacao-acoes";
import { retirarPaginasComDados } from "@/lib/retirar-paginas";
import { clienteNavegador } from "@/lib/supabase/navegador";
import { LIMITE_ARQUIVO, LIMITE_PAGINAS, type Papel } from "../../supabase/functions/_shared/importacao";

export type ItemImportacao = { arquivo: File; papel: Papel };
export type Preparado = { item: ItemImportacao; dados: Uint8Array; hash: string; paginas?: { originais: number; retiradas: number[] } };

async function sha256(dados: Uint8Array) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", dados as Uint8Array<ArrayBuffer>));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Confere os arquivos no navegador. Devolve o primeiro problema, em texto para a pessoa. */
export async function prepararArquivos(itens: ItemImportacao[]): Promise<{ erro: string } | { preparados: Preparado[] }> {
  const preparados: Preparado[] = [];
  for (const item of itens) {
    let dados: Uint8Array = new Uint8Array(await item.arquivo.arrayBuffer());
    let paginas: { originais: number; retiradas: number[] } | undefined;
    if (item.arquivo.type === "application/pdf") {
      // Páginas com dados pessoais (ex.: protocolo de assinaturas com CPF) saem aqui, antes do
      // envio, num PDF novo e conferido; o resto do documento segue. A conferência mostra quais
      // páginas saíram.
      let r: Awaited<ReturnType<typeof retirarPaginasComDados>>;
      try {
        r = await retirarPaginasComDados(dados);
      } catch {
        return { erro: `${item.arquivo.name}: não consegui abrir este PDF (protegido por senha ou corrompido).` };
      }
      if (!r.ok && r.motivo === "retirada_incompleta") {
        const n = r.paginas;
        const quais = n.length === 1 ? `a página ${n[0]}` : `as páginas ${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`;
        return {
          erro: `${item.arquivo.name}: ${quais} ${n.length === 1 ? "tem" : "têm"} dados pessoais e não consegui ${n.length === 1 ? "retirá-la" : "retirá-las"} com segurança. Envie o arquivo sem ${n.length === 1 ? "essa página" : "essas páginas"}.`,
        };
      }
      if (!r.ok) {
        return {
          erro: r.pagina
            ? `${item.arquivo.name}: a página ${r.pagina} parece ter ${r.sinal} de pessoa identificada. Envie o arquivo sem essa página.`
            : `${item.arquivo.name} parece ter dados pessoais (${r.sinal}). Envie a versão institucional, sem dados de pessoas.`,
        };
      }
      if (r.paginas > LIMITE_PAGINAS) {
        return { erro: `${item.arquivo.name}: ${r.paginas} páginas. Envie só as páginas do organograma ou do plano de cargos (até ${LIMITE_PAGINAS}).` };
      }
      dados = r.bytes;
      if (r.retiradas.length) paginas = { originais: r.paginasOriginais, retiradas: r.retiradas.map((x) => x.pagina) };
    }
    if (dados.byteLength > LIMITE_ARQUIVO) return { erro: `${item.arquivo.name}: cada arquivo pode ter até 20 MB.` };
    preparados.push({ item, dados, hash: await sha256(dados), paginas });
  }
  return { preparados };
}

/** Registra cada arquivo no banco (que define o caminho) e envia ao armazenamento privado. */
export async function enviarPreparados(importacaoId: string, preparados: Preparado[]): Promise<string | null> {
  const supabase = clienteNavegador();
  for (const p of preparados) {
    const reg = await adicionarArquivo({
      importacao_id: importacaoId,
      papel: p.item.papel,
      nome: p.item.arquivo.name,
      tipo: p.item.arquivo.type,
      bytes: p.dados.byteLength,
      paginas_originais: p.paginas?.originais,
      paginas_retiradas: p.paginas?.retiradas,
      sha256: p.hash,
    });
    if (!reg.ok || !reg.caminho) return reg.ok ? "Não foi possível registrar o arquivo." : reg.mensagem;
    const { error } = await supabase.storage.from("importacao").upload(reg.caminho, p.dados, { contentType: p.item.arquivo.type, upsert: false });
    if (error) return "O envio do arquivo falhou. Confira a conexão e tente de novo.";
  }
  return null;
}
