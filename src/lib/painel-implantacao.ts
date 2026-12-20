import type { SituacaoEntidade } from "@/lib/sessao";

export type ItemPainel = { etapa: string; rotulo: string; ok: boolean; obrigatoria: boolean; detalhe: string | null };

export const ROTULO_SITUACAO: Record<SituacaoEntidade, string> = {
  implantacao: "Em implantação",
  ativa: "Ativa",
  suspensa: "Suspensa",
};
export const TOM_SITUACAO = { implantacao: "alerta", ativa: "marca", suspensa: "perigo" } as const;

/** Percentual do painel: itens obrigatórios cumpridos sobre o total de obrigatórios. */
export function progressoPainel(painel: ItemPainel[]): { feitos: number; total: number; percentual: number; faltam: string[] } {
  const obrigatorios = painel.filter((i) => i.obrigatoria);
  const feitos = obrigatorios.filter((i) => i.ok).length;
  const total = obrigatorios.length;
  return {
    feitos,
    total,
    percentual: total ? Math.round((feitos / total) * 100) : 0,
    faltam: obrigatorios.filter((i) => !i.ok).map((i) => i.rotulo),
  };
}

/** A única pendência obrigatória é o administrador (fim esperado da 2.5a: convites vêm na 2.5b). */
export function soFaltaAdministrador(painel: ItemPainel[]): boolean {
  const faltam = painel.filter((i) => i.obrigatoria && !i.ok).map((i) => i.etapa);
  return faltam.length === 1 && faltam[0] === "administrador";
}
