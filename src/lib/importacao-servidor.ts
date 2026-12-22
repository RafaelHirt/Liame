import "server-only";
import { createHash } from "node:crypto";
import { clienteAdministrativo } from "@/lib/supabase/admin";
import { analisarPdf } from "@/lib/verificacao-pdf";
import { tipoPelosBytes } from "../../supabase/functions/_shared/importacao";
import { armazenamento, removerConfirmado } from "../../supabase/functions/_shared/limpeza";

// Fase 2.5i · operações da importação que só o servidor do Liame faz, com a chave de serviço
// (auditoria do PR #13). Nada de conteúdo do documento em log, resposta ou registro: só o tipo do
// sinal encontrado, o hash e a contagem de páginas.
//
// B2: verificação independente do navegador, sobre os bytes que ficaram no armazenamento, antes de
// qualquer envio à IA. B1: o original só é aberto aqui, depois de registrar_acesso_arquivo
// autorizar e gravar o acesso com a sessão de quem pede.

export type FalhaVerificacao = "verificacao_indisponivel" | "importacao_arquivo_alterado" | "importacao_dados_pessoais" | "falha";

type ArquivoRegistrado = { id: string; caminho: string; tipo: string; bytes: number; sha256: string };

/**
 * Verifica cada arquivo da importação a partir do armazenamento: tamanho, tipo pelos bytes,
 * SHA-256, páginas, presença de texto e sinais de dados pessoais. Com sinal, o banco descarta a
 * importação e o arquivo sai do armazenamento na hora. Devolve a primeira falha, ou null.
 */
export async function verificarArquivos(arquivos: ArquivoRegistrado[]): Promise<FalhaVerificacao | null> {
  const admin = clienteAdministrativo();
  if (!admin) return "verificacao_indisponivel";
  for (const a of arquivos) {
    const { data, error } = await admin.storage.from("importacao").download(a.caminho);
    if (error || !data) return "importacao_arquivo_alterado";
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (bytes.byteLength !== a.bytes || tipoPelosBytes(bytes) !== a.tipo) return "importacao_arquivo_alterado";
    const sha = createHash("sha256").update(bytes).digest("hex");
    let paginas = 1;
    let semTexto = true;
    let sinal: string | null = null;
    if (a.tipo === "application/pdf") {
      try {
        // Página a página (B1 da reauditoria): uma página digitalizada marca o arquivo inteiro.
        const lido = await analisarPdf(bytes);
        paginas = lido.paginas;
        semTexto = lido.semTexto;
        sinal = lido.sinal;
      } catch {
        return "importacao_arquivo_alterado"; // PDF que não abre não segue para a IA
      }
    }
    const { error: e } = await admin.rpc("registrar_verificacao", {
      p_arquivo: a.id,
      p_sha256: sha,
      p_paginas: paginas,
      p_sem_texto: semTexto,
      p_sinal: sinal,
    });
    if (e) return "falha";
    if (sinal) {
      // O original recusado sai do armazenamento já. Só é marcado como removido com ausência
      // comprovada (I2 da conferência final, mesma garantia da limpeza diária); senão continua
      // pendente, e a limpeza diária o pega (descartada com sinal).
      const saiu = await removerConfirmado(armazenamento(admin.storage.from("importacao")), [a.caminho]);
      if (Array.isArray(saiu) && saiu.includes(a.caminho)) await admin.rpc("arquivos_removidos", { p_ids: [a.id] });
      return "importacao_dados_pessoais";
    }
  }
  return null;
}

/** Bytes do original, só depois de o banco autorizar e registrar o acesso (B1). */
export async function baixarOriginal(caminho: string): Promise<Blob | null> {
  const admin = clienteAdministrativo();
  if (!admin) return null;
  const { data, error } = await admin.storage.from("importacao").download(caminho);
  return error || !data ? null : data;
}
