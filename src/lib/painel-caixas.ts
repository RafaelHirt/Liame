/**
 * Painel das caixas sem ninguém (seção 6 do PLANO-caixa-sem-ninguem), como public.painel_caixas
 * devolve. Os retratos (sigla, nome e caminho) são do momento da consulta.
 */
export type RetratoArea = { id: string; sigla: string; nome: string; caminho: string };
export type CaixaVazia = {
  area: RetratoArea;
  unidade_id: string | null;
  abertos: number;
  aguardando_retorno: number;
  para_devolver: number;
  vencidos: number;
};
export type Substituicao = {
  processo_id: string;
  nup: string;
  assunto: string;
  unidade: { id: string; sigla: string };
  caixa: RetratoArea;
  no_lugar_de: RetratoArea | null;
  iria_agora: RetratoArea | null;
  vencido: boolean;
};
export type NaoEntregue = {
  processo_id: string;
  nup: string;
  assunto: string;
  origem: string;
  em: string;
  pretendidas: { sigla?: string; caminho?: string }[] | null;
};
export type PainelCaixas = { caixas: CaixaVazia[]; substituicoes: Substituicao[]; nao_entregues: NaoEntregue[] };

/** Caixa vazia sem nada pendente não precisa de ação: vai para o fim da lista. */
export function pendenciasDaCaixa(c: CaixaVazia): number {
  return c.abertos + c.aguardando_retorno + c.para_devolver;
}

/**
 * Lista filtrada do atalho do painel (I1 da conferência em 7b80083): só os processos recebidos em
 * substituição a uma unidade, e só os que já podem ir para a caixa de origem (ou a diretoria). Os
 * processos próprios da caixa máxima nunca entram (não têm "no lugar de").
 */
export function substituicoesDaUnidade(lista: Substituicao[], unidadeId: string | null): Substituicao[] {
  return lista.filter((s) => !!s.no_lugar_de && (!unidadeId || s.unidade.id === unidadeId));
}

/** Unidades com processos recebidos em substituição, com quantos já podem voltar. */
export function resumoPorUnidade(lista: Substituicao[]): { id: string; sigla: string; total: number; prontos: number }[] {
  const m = new Map<string, { id: string; sigla: string; total: number; prontos: number }>();
  for (const s of lista) {
    const x = m.get(s.unidade.id) ?? { id: s.unidade.id, sigla: s.unidade.sigla, total: 0, prontos: 0 };
    x.total += 1;
    if (s.iria_agora) x.prontos += 1;
    m.set(s.unidade.id, x);
  }
  return [...m.values()].sort((a, b) => a.sigla.localeCompare(b.sigla));
}
