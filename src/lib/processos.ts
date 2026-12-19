import "server-only";
import type { AcaoAndamento } from "@/lib/andamento";
import type { PrazoTipo } from "@/lib/prazo";
import { criarClienteServidor } from "@/lib/supabase/server";

export type ProcessoResumo = {
  id: string;
  nup: string;
  tipo: string;
  assunto: string;
  objeto: string | null;
  numero_documento: string | null;
  orgao_id: string;
  orgao_sigla: string;
  unidade_id: string;
  unidade_sigla: string;
  recebido_em: string;
  prazo: string;
  prazo_tipo: PrazoTipo;
  prazo_dias: number | null;
  risco: string | null;
  concluido_em: string | null;
  providencias: string[];
  conhecimento: string[];
  areas_abertas: string[];
  ultima_movimentacao: string | null;
};

export type DocumentoItem = {
  id: string;
  tipo: "oficio_recebido" | "despacho" | "oficio_resposta";
  titulo: string;
  autor_caminho: string;
  autor_nome: string | null;
  criado_em: string;
};

export type AndamentoItem = {
  id: string;
  ator: "usuario" | "ia" | "monitor";
  ator_rotulo: string;
  usuario_nome: string | null;
  acao: AcaoAndamento;
  detalhe: Record<string, unknown>;
  criado_em: string;
};

export type LinhaArea = { area_id: string; papel: "providencias" | "conhecimento"; aberta: boolean };

export const ROTULO_DOCUMENTO: Record<DocumentoItem["tipo"], string> = {
  oficio_recebido: "Documento recebido",
  despacho: "Despacho",
  oficio_resposta: "Ofício de resposta",
};

const CAMPOS =
  "id, nup, tipo, assunto, objeto, numero_documento, orgao_id, orgao_sigla, unidade_id, unidade_sigla, recebido_em, prazo, prazo_tipo, prazo_dias, risco, concluido_em, providencias, conhecimento, areas_abertas, ultima_movimentacao";

/** Processos que o usuário pode ver na entidade (o RLS decide), do prazo mais próximo ao mais distante. */
export async function listarProcessos(entidadeId: string): Promise<ProcessoResumo[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from("vw_processo")
    .select(CAMPOS)
    .eq("entidade_id", entidadeId)
    .order("prazo")
    .order("nup");
  if (error) throw new Error("Não foi possível carregar os processos.");
  return (data ?? []) as ProcessoResumo[];
}

/** Processo com documentos, andamento e áreas. Null se não existe ou o usuário não pode ver. */
export async function carregarProcesso(id: string) {
  const supabase = await criarClienteServidor();
  const [proc, docs, andamento, linhas] = await Promise.all([
    supabase.from("vw_processo").select(CAMPOS).eq("id", id).maybeSingle(),
    supabase
      .from("documento")
      .select("id, tipo, titulo, autor_caminho, autor_nome, criado_em")
      .eq("processo_id", id)
      .order("criado_em"),
    supabase
      .from("andamento")
      .select("id, ator, ator_rotulo, usuario_nome, acao, detalhe, criado_em")
      .eq("processo_id", id)
      .order("criado_em", { ascending: false }),
    supabase.from("processo_area").select("area_id, papel, aberta").eq("processo_id", id),
  ]);
  if (proc.error || docs.error || andamento.error || linhas.error) throw new Error("Não foi possível carregar o processo.");
  if (!proc.data) return null;
  return {
    processo: proc.data as ProcessoResumo,
    documentos: (docs.data ?? []) as DocumentoItem[],
    andamento: (andamento.data ?? []) as AndamentoItem[],
    linhas: (linhas.data ?? []) as LinhaArea[],
  };
}

/** Texto de um documento do processo. Registra o acesso (LGPD) antes de devolver o conteúdo. */
export async function abrirDocumento(processoId: string, documentoId: string): Promise<string | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from("documento")
    .select("texto")
    .eq("id", documentoId)
    .eq("processo_id", processoId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível abrir o documento.");
  if (!data) return null;
  const registro = await supabase.rpc("registrar_acesso_documento", { p_documento: documentoId });
  if (registro.error) throw new Error("Não foi possível registrar o acesso ao documento.");
  return data.texto as string;
}
