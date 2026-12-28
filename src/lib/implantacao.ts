import "server-only";
import { vencidaNoServidor } from "./acompanhar-leituras";
import { prazoDe } from "./importacao";
import type { SituacaoConvite, SituacaoPessoa } from "@/lib/funil";
import { todasAsLinhas } from "@/lib/paginacao";
import type { ItemPainel } from "@/lib/painel-implantacao";
import type { SituacaoEntidade } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

// Dados do funil de implantação (Fase 2.5b1). Tudo pelo RLS e por funções que conferem a equipe
// (privado.pode_configurar). CPF só mascarado; o link do convite nunca é lido (só o SHA-256 existe).

export type EntidadeFunil = {
  id: string;
  sigla: string;
  nome: string;
  cnpj: string | null;
  portal_transparencia: string | null;
  situacao: SituacaoEntidade;
  implantacao_etapa: number;
  criado_em: string;
  /** Caixa máxima do Corporativo (nula = Diretoria Executiva). */
  caixa_maxima_id: string | null;
  /** Caixa do protocolo central: nasce com a entidade ("Protocolo"); vazia, sobe para a Diretoria Executiva. */
  caixa_protocolo_id: string | null;
};
/** `vencida`: decidido no servidor ao carregar (leitura pendente com o prazo já vencido). */
export type ImportacaoFunil = { id: string; unidade_id: string | null; criar_unidade: boolean; situacao: string; criado_em: string; prazo: string | null; vencida: boolean };
/** caixa_maxima_id: caixa máxima da unidade (nula = Diretoria Executiva). */
/** caixa_protocolo_id: o Protocolo que nasce com a unidade (fica no topo, ao lado da Diretoria). */
export type UnidadeFunil = { id: string; sigla: string; nome: string; ativa: boolean; caixa_maxima_id: string | null; caixa_protocolo_id: string | null };
/** Pessoas por caixa, contadas pelo banco (public.recebimento_das_caixas; na implantação, simulado). */
export type ContagemCaixa = { cadastradas: number; habilitadas: number };
export type AreaFunil = {
  id: string;
  unidade_id: string | null;
  sigla: string;
  nome: string;
  e_diretoria: boolean;
  e_diretoria_executiva: boolean;
  ativa: boolean;
  ligada_a_id: string | null;
  especialidade_id: string | null;
};
export type CargoPadrao = { id: string; nome: string };
export type CargoFunil = { id: string; unidade_id: string | null; corporativo: boolean; nome: string; cargo_padrao_id: string | null; ativo: boolean };
/** Conta de teste com perfil numa caixa (não é pessoa do funil: só aparece com o selo "teste"). */
export type ContaTesteNaCaixa = { area_id: string; user_id: string; nome: string };

export type PessoaFunil = {
  id: string;
  nome: string;
  email: string | null;
  cpf_mascarado: string | null;
  cargo_id: string | null;
  area_id: string | null;
  administrador: boolean;
  situacao: SituacaoPessoa;
};
export type ConviteFunil = {
  id: string;
  pessoa_id: string;
  situacao: SituacaoConvite;
  expira_em: string;
  aceito_em: string | null;
  confirmado_em: string | null;
  criado_em: string;
};
export type Tema = { id: string; codigo: string; nome: string };
export type TemaConfig = { unidade_id: string | null; especialidade_id: string; area_id: string };
export type DestinoSugerido = {
  unidade_id: string | null;
  especialidade_id: string;
  area_id: string | null;
  motivo: string;
  /** Caixa que recebe de fato (caixa sem ninguém sobe pelo organograma); na implantação, simulada após a ativação. */
  efetiva_id: string | null;
  motivo_efetivo: string;
};
export type Resumo = {
  unidades: number;
  caixas: number;
  cargos: number;
  pessoas: number;
  prontas: number;
  incompletas: number;
  convidadas: number;
  ativas: number;
  caixas_sem_ninguem: number;
  temas_configurados: number;
};

export async function carregarImplantacao(id: string) {
  const supabase = await criarClienteServidor();
  const inicioDaCarga = Date.now();
  const [entidade, painel, resumo, unidades, areas, padroes, cargos, pessoas, convites, temas, destinos, acompanham, importacoes, entradaLigada, contasTeste] =
    await Promise.all([
      supabase.from("entidade").select("id, sigla, nome, cnpj, portal_transparencia, situacao, implantacao_etapa, criado_em, caixa_maxima_id, caixa_protocolo_id").eq("id", id).maybeSingle(),
      supabase.rpc("painel_implantacao", { p_entidade: id }),
      supabase.rpc("resumo_implantacao", { p_entidade: id }).maybeSingle(),
      todasAsLinhas<UnidadeFunil>((de, ate) =>
        supabase.from("unidade").select("id, sigla, nome, ativa, caixa_maxima_id, caixa_protocolo_id").eq("entidade_id", id).order("sigla").order("id").range(de, ate),
      ),
      todasAsLinhas<AreaFunil>((de, ate) =>
        supabase
          .from("area")
          .select("id, unidade_id, sigla, nome, e_diretoria, e_diretoria_executiva, ativa, ligada_a_id, especialidade_id")
          .eq("entidade_id", id)
          .order("sigla")
          .order("id")
          .range(de, ate),
      ),
      supabase.from("cargo_padrao").select("id, nome").eq("ativo", true).order("ordem").order("nome"),
      todasAsLinhas<CargoFunil>((de, ate) =>
        supabase.from("cargo").select("id, unidade_id, corporativo, nome, cargo_padrao_id, ativo").eq("entidade_id", id).order("nome").order("id").range(de, ate),
      ),
      todasAsLinhas<PessoaFunil>((de, ate) =>
        supabase
          .from("pessoa")
          .select("id, nome, email, cpf_mascarado, cargo_id, area_id, administrador, situacao")
          .eq("entidade_id", id)
          .order("nome")
          .order("id")
          .range(de, ate),
      ),
      todasAsLinhas<ConviteFunil>((de, ate) =>
        supabase
          .from("convite")
          .select("id, pessoa_id, situacao, expira_em, aceito_em, confirmado_em, criado_em")
          .eq("entidade_id", id)
          .order("criado_em", { ascending: false })
          .order("id")
          .range(de, ate),
      ),
      todasAsLinhas<Tema & { ativa: boolean }>((de, ate) =>
        supabase.from("especialidade").select("id, codigo, nome, ativa").order("nome").order("id").range(de, ate),
      ),
      todasAsLinhas<TemaConfig>((de, ate) =>
        supabase.from("tema_destino").select("unidade_id, especialidade_id, area_id").eq("entidade_id", id).order("id").range(de, ate),
      ),
      todasAsLinhas<TemaConfig>((de, ate) =>
        supabase.from("tema_acompanhamento").select("unidade_id, especialidade_id, area_id").eq("entidade_id", id).order("id").range(de, ate),
      ),
      // 2.5i: importações em andamento (as aplicadas e descartadas ficam no registro).
      supabase
        .from("importacao")
        .select("id, unidade_id, criar_unidade, situacao, criado_em, tentativa:importacao_tentativa!importacao_tentativa_atual(prazo)")
        .eq("entidade_id", id)
        .in("situacao", ["enviando", "enviado", "lendo", "proposta", "erro"])
        .order("criado_em", { ascending: false })
        .limit(20),
      // Entrada simulada: o seletor da caixa do protocolo só aparece com ela ligada (I2 do PR #20).
      supabase.rpc("entrada_simulada_ligada").then(({ data }) => data === true),
      // Contas de teste marcadas para a entidade, na caixa em que estão (só exibição, selo "teste").
      // Paginada (S1 da auditoria do PR #34); se falhar, fica nula e a tela avisa, sem travar (S2).
      todasAsLinhas<ContaTesteNaCaixa>((de, ate) =>
        supabase.rpc("contas_de_teste_nas_caixas", { p_entidade: id }).order("area_id").order("user_id").range(de, ate),
      ).catch(() => null),
    ]).catch(() => {
      throw new Error("Não foi possível carregar a implantação.");
    });
  if (entidade.error || painel.error || resumo.error || padroes.error || importacoes.error) {
    throw new Error("Não foi possível carregar a implantação.");
  }
  if (!entidade.data) return null;

  // Convite mais recente de cada pessoa (a lista vem do mais novo para o mais antigo).
  const ultimoConvite: Record<string, ConviteFunil> = {};
  for (const c of convites) if (!ultimoConvite[c.pessoa_id]) ultimoConvite[c.pessoa_id] = c;

  return {
    entidade: entidade.data as EntidadeFunil,
    painel: (painel.data ?? []) as ItemPainel[],
    resumo: (resumo.data ?? null) as Resumo | null,
    unidades,
    areas,
    padroes: (padroes.data ?? []) as CargoPadrao[],
    cargos,
    pessoas,
    convites: ultimoConvite,
    temas: temas.filter((t) => t.ativa).map(({ id: tid, codigo, nome }) => ({ id: tid, codigo, nome })),
    // Todos os códigos (inclusive de temas desativados): o código do tema novo nasce livre.
    codigosTemas: temas.map((t) => t.codigo),
    destinos,
    acompanham,
    // Preenchido pela página só para a unidade em tela (I3 da auditoria do PR #11).
    sugeridos: [] as DestinoSugerido[],
    // Preenchido pela página nas etapas que mostram quem recebe (I7 da auditoria do PR #17).
    contagem: {} as Record<string, ContagemCaixa>,
    entradaLigada,
    contasTeste,
    importacoes: (importacoes.data ?? []).map(({ tentativa, ...i }) => {
      const prazo = prazoDe(tentativa);
      return { ...i, prazo, vencida: vencidaNoServidor(i.situacao as string, prazo, inicioDaCarga) };
    }) as ImportacaoFunil[],
  };
}

/**
 * Para onde vai cada tema numa unidade (nula = Corporativo), pela regra única do banco. Uma unidade
 * por vez (I3 da auditoria do PR #11): unidades × temas pode passar do limite de linhas da API.
 */
export async function rotasDaUnidade(entidade: string, unidade: string | null): Promise<DestinoSugerido[]> {
  const supabase = await criarClienteServidor();
  return todasAsLinhas<DestinoSugerido>((de, ate) =>
    supabase.rpc("destinos_sugeridos", { p_entidade: entidade, p_unidade: unidade }).order("especialidade_id").range(de, ate),
  );
}

export type DadosImplantacao = NonNullable<Awaited<ReturnType<typeof carregarImplantacao>>>;

