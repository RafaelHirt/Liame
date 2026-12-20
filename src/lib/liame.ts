import "server-only";
import { todasAsLinhas } from "@/lib/paginacao";
import type { AreaOrg } from "@/lib/organograma";
import type { ItemPainel } from "@/lib/painel-implantacao";
import type { SituacaoEntidade } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const POR_PAGINA_LIAME = 20;

export type Indicadores = { total: number; implantacao: number; ativas: number; suspensas: number; pedidos_pendentes: number };
export type EntidadeResumo = {
  id: string;
  sigla: string;
  nome: string;
  situacao: SituacaoEntidade;
  criado_em: string;
  unidades: number;
  areas: number;
  administradores: number;
  pendentes: number;
};
export type Especialidade = { id: string; codigo: string; nome: string; descricao: string | null; ativa: boolean };
export type UnidadeLiame = { id: string; sigla: string; nome: string; ativa: boolean };
export type Administrador = { perfil_id: string; nome: string; ativo: boolean };

export async function carregarIndicadores(): Promise<Indicadores> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("indicadores_liame").single();
  if (error) throw new Error("Não foi possível carregar os indicadores.");
  return data as Indicadores;
}

/** Entidades da página pedida, com busca e filtro no banco (nunca a lista inteira). */
export async function listarEntidades(filtro: { busca?: string; situacao?: SituacaoEntidade | null; pagina: number; porPagina?: number }) {
  const porPagina = filtro.porPagina ?? POR_PAGINA_LIAME;
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("entidades_liame", {
    p_busca: filtro.busca?.trim() || null,
    p_situacao: filtro.situacao ?? null,
    p_limite: porPagina,
    p_deslocamento: (filtro.pagina - 1) * porPagina,
  });
  if (error) throw new Error("Não foi possível carregar as entidades.");
  const linhas = (data ?? []) as (EntidadeResumo & { total: number })[];
  return { itens: linhas as EntidadeResumo[], total: Number(linhas[0]?.total ?? 0), porPagina };
}

export async function listarEspecialidades(): Promise<Especialidade[]> {
  const supabase = await criarClienteServidor();
  return todasAsLinhas<Especialidade>((de, ate) =>
    supabase.from("especialidade").select("id, codigo, nome, descricao, ativa").order("nome").order("id").range(de, ate),
  );
}

/**
 * Tudo o que a tela da entidade precisa. As áreas vêm por unidade (a escolhida e as corporativas),
 * para o organograma grande não carregar inteiro de uma vez (S3).
 */
export async function carregarEntidade(id: string, unidadeEscolhida: string | null) {
  const supabase = await criarClienteServidor();
  const [entidade, painel, listaUnidades, especialidades, admins, pessoas] = await Promise.all([
    supabase.from("entidade").select("id, sigla, nome, situacao, criado_em").eq("id", id).maybeSingle(),
    supabase.rpc("painel_implantacao", { p_entidade: id }),
    todasAsLinhas<UnidadeLiame>((de, ate) =>
      supabase.from("unidade").select("id, sigla, nome, ativa").eq("entidade_id", id).order("sigla").order("id").range(de, ate),
    ),
    listarEspecialidades(),
    supabase.rpc("administradores_da_entidade", { p_entidade: id }),
    todasAsLinhas<{ area_id: string; pessoas: number }>((de, ate) =>
      supabase.rpc("pessoas_por_area", { p_entidade: id }).order("area_id").range(de, ate),
    ),
  ]);
  if (entidade.error || painel.error || admins.error) {
    throw new Error("Não foi possível carregar a entidade.");
  }
  if (!entidade.data) return null;
  const unidade = listaUnidades.find((u) => u.id === unidadeEscolhida) ?? listaUnidades.find((u) => u.ativa) ?? listaUnidades[0] ?? null;

  // Áreas da unidade em exibição e as corporativas (carregadas por unidade), inteiras mesmo além de 1.000.
  const areas = await todasAsLinhas<AreaOrg>((de, ate) => {
    const q = supabase
      .from("area")
      .select("id, unidade_id, sigla, nome, e_diretoria, ativa, ligada_a_id, especialidade_id")
      .eq("entidade_id", id);
    return (unidade ? q.or(`unidade_id.is.null,unidade_id.eq.${unidade.id}`) : q.is("unidade_id", null)).order("sigla").order("id").range(de, ate);
  });

  return {
    entidade: entidade.data as { id: string; sigla: string; nome: string; situacao: SituacaoEntidade; criado_em: string },
    painel: (painel.data ?? []) as ItemPainel[],
    unidades: listaUnidades,
    unidade,
    areas,
    especialidades,
    administradores: (admins.data ?? []) as Administrador[],
    pessoas: new Map(pessoas.map((p) => [p.area_id, p.pessoas])),
  };
}
