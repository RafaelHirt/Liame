/**
 * Painel das caixas sem usuários habilitados (seção 6 do PLANO-caixa-sem-ninguem), como
 * public.painel_caixas devolve. Os retratos (sigla, nome e caminho) são do momento da consulta.
 * Filtro por unidade e paginação são feitos no banco (50 por página), com totais do conjunto.
 */
export type RetratoArea = { id: string; sigla: string; nome: string; caminho: string };
export type CaixaVazia = {
  area: RetratoArea;
  unidade_id: string | null;
  providencias: number;
  ciencia: number;
  vencidos: number;
  aguardando_retorno: number;
  para_devolver: number;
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
export type Pagina<T> = { itens: T[]; total: number; pagina: number; por_pagina: number };
export type ResumoUnidade = { id: string; sigla: string; total: number; prontos: number };
export type PainelCaixas = {
  caixas: CaixaVazia[];
  resumo_unidades: ResumoUnidade[];
  substituicoes: Pagina<Substituicao>;
  nao_entregues: Pagina<NaoEntregue>;
};

export const NOME_PAINEL = "Caixas sem usuários habilitados";
export const SELO_SEM_USUARIOS = "Sem usuários habilitados";

const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/** Caixa vazia sem nada pendente não precisa de ação: vai para o fim da lista. */
export function pendenciasDaCaixa(c: CaixaVazia): number {
  return c.providencias + c.ciencia + c.aguardando_retorno + c.para_devolver;
}

/** "1 providência · 8 para ciência" (S1): o que exige ação separado do que é só para conhecimento. */
export function textoAbertos(c: Pick<CaixaVazia, "providencias" | "ciencia">): string | null {
  const partes = [
    c.providencias > 0 ? plural(c.providencias, "providência", "providências") : null,
    c.ciencia > 0 ? `${c.ciencia} para ciência` : null,
  ].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

/** "1–50 de 1.105" para a navegação de uma lista paginada; nulo quando cabe numa página. */
export function faixaDaPagina(p: Pick<Pagina<unknown>, "total" | "pagina" | "por_pagina">): string | null {
  if (p.total <= p.por_pagina) return null;
  const de = (p.pagina - 1) * p.por_pagina + 1;
  const ate = Math.min(p.pagina * p.por_pagina, p.total);
  const n = (x: number) => x.toLocaleString("pt-BR");
  return `${n(de)}–${n(ate)} de ${n(p.total)}`;
}

/** Página pedida na URL: inteiro positivo, senão 1. */
export function paginaDaBusca(valor: string | string[] | undefined): number {
  const n = typeof valor === "string" ? Number.parseInt(valor, 10) : Number.NaN;
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 100_000) : 1;
}

/** Endereço do painel com o filtro e as páginas das duas listas. */
export function linkPainel(q: { unidade?: string | null; sub?: number; nao?: number }): string {
  const p = new URLSearchParams();
  if (q.unidade) p.set("unidade", q.unidade);
  if (q.sub && q.sub > 1) p.set("sub", String(q.sub));
  if (q.nao && q.nao > 1) p.set("nao", String(q.nao));
  const s = p.toString();
  return s ? `/caixas?${s}` : "/caixas";
}
