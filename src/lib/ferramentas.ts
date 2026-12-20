import "server-only";
import { criarClienteServidor } from "@/lib/supabase/server";

// Fase 2.2 · Ferramentas da área. Tudo sai por funções do banco que recebem o perfil em uso e
// conferem a visibilidade a cada consulta (as tabelas não têm leitura direta).

export type CorMarcador = "vermelho" | "laranja" | "amarelo" | "verde" | "azul" | "roxo" | "cinza";
export const CORES_MARCADOR: CorMarcador[] = ["vermelho", "laranja", "amarelo", "verde", "azul", "roxo", "cinza"];

export type TipoModelo = "despacho" | "oficio_resposta";
export type Modelo = {
  id: string;
  tipo: TipoModelo;
  nome: string;
  institucional: boolean;
  ativo: boolean;
  versao: number;
  versao_id: string;
  texto: string;
  atualizado_em: string;
  pode_gerir: boolean;
};
export type VersaoModelo = { versao: number; nome: string; texto: string; criado_nome: string; criado_em: string };

export type Marcador = { id: string; nome: string; cor: CorMarcador; ativo: boolean; em_uso: number };
export type Marcacao = { processo_id: string; marcador_id: string; nome: string; cor: CorMarcador; texto: string | null; marcado_em: string };
export type EventoMarcador = {
  evento: "marcado" | "texto_alterado" | "desmarcado" | "marcador_desativado";
  nome: string;
  cor: CorMarcador;
  texto: string | null;
  usuario_nome: string;
  em: string;
};

export type Anotacao = {
  id: string;
  processo_id: string;
  texto: string;
  prioridade: boolean;
  versao: number;
  criado_nome: string;
  criado_em: string;
  atualizado_nome: string;
  atualizado_em: string;
};

/** Sem acesso ao outro processo (com_acesso = false), o banco devolve só o NUP: os demais campos vêm nulos. */
export type Relacionado = {
  id: string | null;
  outro_id: string | null;
  nup: string;
  com_acesso: boolean;
  assunto: string | null;
  concluido_em: string | null;
  prazo: string | null;
  criado_em: string | null;
  area_caminho: string | null;
};

export type GrupoAcompanhamento = { id: string; nome: string; ativo: boolean };
export type Acompanhamento = {
  processo_id: string;
  nup: string;
  assunto: string;
  prazo: string;
  concluido_em: string | null;
  grupo_id: string | null;
  grupo_nome: string | null;
  grupo_ativo: boolean | null;
  observacao: string | null;
  criado_em: string;
  abertas: string[];
  retornos: number;
};

async function chamar<T>(perfilId: string, funcao: string, args: Record<string, unknown>, erro: string): Promise<T[]> {
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase.rpc(funcao, { p_perfil: perfilId, ...args });
  if (error) throw new Error(erro);
  return (data ?? []) as T[];
}

/** Modelos para usar numa minuta (ativos, institucionais e da área) ou, com `gestao`, os que o perfil gere. */
export function listarModelos(perfilId: string, o: { tipo?: TipoModelo; gestao?: boolean } = {}) {
  return chamar<Modelo>(perfilId, "modelos", { p_tipo: o.tipo ?? null, p_gestao: o.gestao ?? false }, "Não foi possível carregar os modelos.");
}

export function versoesDoModelo(perfilId: string, modeloId: string) {
  return chamar<VersaoModelo>(perfilId, "versoes_do_modelo", { p_modelo: modeloId }, "Não foi possível carregar as versões do modelo.");
}

export function listarMarcadores(perfilId: string, todos = false) {
  return chamar<Marcador>(perfilId, "marcadores", { p_todos: todos }, "Não foi possível carregar os marcadores.");
}

/** Até 200 processos por chamada (a página na tela): o banco recusa listas maiores. */
export const LIMITE_PROCESSOS = 200;

/** Marcações da área nos processos informados (a página que está na tela, ou um processo). */
export async function listarMarcacoes(perfilId: string, processoIds: string[]): Promise<Marcacao[]> {
  if (!processoIds.length) return [];
  // O banco devolve uma linha por processo (marcadores agrupados): nunca passa de 200 linhas.
  const linhas = await chamar<{ processo_id: string; marcadores: Omit<Marcacao, "processo_id">[] }>(
    perfilId,
    "marcacoes",
    { p_processos: processoIds },
    "Não foi possível carregar os marcadores.",
  );
  return linhas.flatMap((l) => l.marcadores.map((m) => ({ ...m, processo_id: l.processo_id })));
}

export function historicoMarcadores(perfilId: string, processoId: string) {
  return chamar<EventoMarcador>(perfilId, "historico_marcadores", { p_processo: processoId }, "Não foi possível carregar o histórico dos marcadores.");
}

/** Anotações da área nos processos informados (a página que está na tela, ou um processo). */
export async function listarAnotacoes(perfilId: string, processoIds: string[]) {
  if (!processoIds.length) return [];
  return chamar<Anotacao>(perfilId, "anotacoes", { p_processos: processoIds }, "Não foi possível carregar a anotação.");
}

/** Processos abertos na área com anotação prioritária (contado no banco, para o alerta do Controle). */
export async function contarAnotacoesPrioritarias(perfilId: string): Promise<number> {
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase.rpc("contar_anotacoes_prioritarias", { p_perfil: perfilId });
  if (error) throw new Error("Não foi possível carregar as anotações.");
  return (data as number | null) ?? 0;
}

export function listarRelacionados(perfilId: string, processoId: string) {
  return chamar<Relacionado>(perfilId, "relacionados", { p_processo: processoId }, "Não foi possível carregar os processos relacionados.");
}

export function listarGrupos(perfilId: string) {
  return chamar<GrupoAcompanhamento>(perfilId, "grupos_acompanhamento", {}, "Não foi possível carregar os grupos.");
}

/** Acompanhamento especial de um processo (zero ou uma linha). */
export function acompanhamentoDoProcesso(perfilId: string, processoId: string) {
  return chamar<Acompanhamento>(perfilId, "acompanhamentos", { p_processo: processoId }, "Não foi possível carregar o acompanhamento especial.");
}

export const POR_PAGINA_ACOMPANHAMENTO = 50;

/**
 * Acompanhamento especial da área, paginado e contado no banco (sem o limite de 1.000 linhas da
 * API). Ordem estável: grupo (sem grupo primeiro), prazo, NUP.
 */
export async function listarAcompanhamentos(
  perfilId: string,
  pagina: number,
): Promise<{ itens: Acompanhamento[]; total: number; pagina: number }> {
  const supabase = await criarClienteServidor(perfilId);
  const consulta = (n: number) => {
    const inicio = (n - 1) * POR_PAGINA_ACOMPANHAMENTO;
    return supabase
      .rpc("acompanhamentos", { p_perfil: perfilId }, { count: "exact" })
      .order("grupo_nome", { nullsFirst: true })
      .order("prazo", { nullsFirst: false })
      .order("nup")
      .order("processo_id")
      .range(inicio, inicio + POR_PAGINA_ACOMPANHAMENTO - 1);
  };
  let n = Math.max(pagina, 1);
  let r = await consulta(n);
  if (r.error?.code === "PGRST103") {
    // Página além do fim (a lista encolheu): volta para a última.
    const contagem = await supabase.rpc("acompanhamentos", { p_perfil: perfilId }, { count: "exact", head: true });
    if (contagem.error) throw new Error("Não foi possível carregar o acompanhamento especial.");
    n = Math.max(1, Math.ceil((contagem.count ?? 0) / POR_PAGINA_ACOMPANHAMENTO));
    r = await consulta(n);
  }
  if (r.error) throw new Error("Não foi possível carregar o acompanhamento especial.");
  return { itens: (r.data ?? []) as Acompanhamento[], total: r.count ?? 0, pagina: n };
}
