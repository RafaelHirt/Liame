import "server-only";
import type { AcaoAndamento } from "@/lib/andamento";
import type { PrazoTipo } from "@/lib/prazo";
import { type FiltroCaixa, POR_PAGINA, somarDias, termoBusca } from "@/lib/caixa";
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

/**
 * Uma página da caixa. Filtros, busca e ordenação rodam no banco (o RLS decide o que é visível),
 * então nenhum processo some por causa do limite de linhas da API.
 */
export async function listarProcessos(
  entidadeId: string,
  o: { filtro: FiltroCaixa; q: string; areaId: string | null; hoje: string; pagina: number },
): Promise<{ itens: ProcessoResumo[]; total: number; pagina: number }> {
  const supabase = await criarClienteServidor();
  const termo = termoBusca(o.q);
  const filtrada = (head: boolean) => {
    let c = supabase.from("vw_processo").select(CAMPOS, { count: "exact", head }).eq("entidade_id", entidadeId);
    if (o.filtro === "abertos" || o.filtro === "minha" || o.filtro === "risco") c = c.is("concluido_em", null);
    if (o.filtro === "respondidos") c = c.not("concluido_em", "is", null);
    if (o.filtro === "minha") c = o.areaId ? c.contains("areas_abertas", [o.areaId]) : c.eq("id", "00000000-0000-0000-0000-000000000000");
    if (o.filtro === "risco") c = c.lte("prazo", somarDias(o.hoje, 3));
    if (termo) {
      const v = `"*${termo}*"`;
      c = c.or(`nup.ilike.${v},numero_documento.ilike.${v},assunto.ilike.${v},orgao_sigla.ilike.${v}`);
    }
    return c;
  };
  const pagina = async (n: number) => {
    const inicio = (n - 1) * POR_PAGINA;
    return filtrada(false)
      .order("concluido_em", { ascending: false, nullsFirst: true })
      .order("prazo")
      .order("nup")
      .range(inicio, inicio + POR_PAGINA - 1);
  };
  let n = Math.max(o.pagina, 1);
  let r = await pagina(n);
  // Página além da última (endereço antigo, lista que diminuiu): o PostgREST responde 416
  // (PGRST103). Volta para a última página que existe.
  if (r.error?.code === "PGRST103") {
    const contagem = await filtrada(true);
    if (contagem.error) throw new Error("Não foi possível carregar os processos.");
    n = Math.max(1, Math.ceil((contagem.count ?? 0) / POR_PAGINA));
    r = await pagina(n);
  }
  if (r.error) throw new Error("Não foi possível carregar os processos.");
  return { itens: (r.data ?? []) as ProcessoResumo[], total: r.count ?? 0, pagina: n };
}

/** Contagens do alerta de prazo, feitas no banco sobre todos os processos abertos visíveis. */
export async function contarAlertas(entidadeId: string, hoje: string): Promise<{ vencidos: number; emRisco: number }> {
  const supabase = await criarClienteServidor();
  const abertos = () =>
    supabase.from("vw_processo").select("id", { count: "exact", head: true }).eq("entidade_id", entidadeId).is("concluido_em", null);
  const [v, r] = await Promise.all([
    abertos().lte("prazo", hoje),
    abertos().gt("prazo", hoje).lte("prazo", somarDias(hoje, 3)),
  ]);
  if (v.error || r.error) throw new Error("Não foi possível carregar os alertas de prazo.");
  return { vencidos: v.count ?? 0, emRisco: r.count ?? 0 };
}

/**
 * Processo com documentos, andamento e áreas. Null se não existe, se o usuário não pode ver ou
 * se é de outra entidade que não a da sessão (endereço aberto direto com outra entidade em uso).
 */
export async function carregarProcesso(id: string, entidadeId: string) {
  const supabase = await criarClienteServidor();
  const [proc, docs, andamento, linhas] = await Promise.all([
    supabase.from("vw_processo").select(CAMPOS).eq("id", id).eq("entidade_id", entidadeId).maybeSingle(),
    supabase
      .from("documento")
      .select("id, tipo, titulo, autor_caminho, autor_nome, criado_em")
      .eq("processo_id", id)
      .order("criado_em")
      .order("ordem"),
    supabase
      .from("andamento")
      .select("id, ator, ator_rotulo, usuario_nome, acao, detalhe, criado_em")
      .eq("processo_id", id)
      .order("criado_em", { ascending: false })
      .order("ordem", { ascending: false }),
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

/**
 * Texto de um documento do processo. O banco só entrega o conteúdo por `ler_documento`, que
 * registra o acesso (LGPD) na mesma transação. Null se o documento não existe ou não é visível.
 */
export async function abrirDocumento(processoId: string, documentoId: string): Promise<string | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("ler_documento", { p_processo: processoId, p_documento: documentoId });
  if (error?.hint === "sem_permissao") return null;
  if (error) throw new Error("Não foi possível abrir o documento.");
  return data as string;
}
