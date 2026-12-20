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

export type Relacionado = {
  id: string;
  outro_id: string;
  nup: string;
  com_acesso: boolean;
  assunto: string | null;
  concluido_em: string | null;
  prazo: string | null;
  criado_em: string;
  area_caminho: string;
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

export function listarMarcacoes(perfilId: string, processoId: string | null = null) {
  return chamar<Marcacao>(perfilId, "marcacoes", { p_processo: processoId }, "Não foi possível carregar os marcadores.");
}

export function historicoMarcadores(perfilId: string, processoId: string) {
  return chamar<EventoMarcador>(perfilId, "historico_marcadores", { p_processo: processoId }, "Não foi possível carregar o histórico dos marcadores.");
}

export function listarAnotacoes(perfilId: string, processoId: string | null = null) {
  return chamar<Anotacao>(perfilId, "anotacoes", { p_processo: processoId }, "Não foi possível carregar a anotação.");
}

export function listarRelacionados(perfilId: string, processoId: string) {
  return chamar<Relacionado>(perfilId, "relacionados", { p_processo: processoId }, "Não foi possível carregar os processos relacionados.");
}

export function listarGrupos(perfilId: string) {
  return chamar<GrupoAcompanhamento>(perfilId, "grupos_acompanhamento", {}, "Não foi possível carregar os grupos.");
}

export function listarAcompanhamentos(perfilId: string, processoId: string | null = null) {
  return chamar<Acompanhamento>(perfilId, "acompanhamentos", { p_processo: processoId }, "Não foi possível carregar o acompanhamento especial.");
}
