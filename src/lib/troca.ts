/** Troca de usuário na homologação (plano v4): tipos e textos usados pelas telas. */

export type ContaDeTeste = { user_id: string; nome: string | null; entidade: string; caixas: string[]; atual: boolean };
export type SessaoDeTeste = { entidade: string; vence_em: string; equipe: string; email_equipe: string };
export type ContaDaEntidade = { user_id: string; nome: string; email: string; marcada: boolean; outra_entidade: boolean };

/** "termina às 18:42 · faltam 7 h 12 min" (horário de Brasília). */
export function textoFim(venceEm: string, agora = Date.now()): string {
  const fim = new Date(venceEm);
  const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(fim);
  const minutos = Math.max(0, Math.round((fim.getTime() - agora) / 60_000));
  const resto = minutos >= 60 ? `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, "0")} min` : `${minutos} min`;
  return `termina às ${hora} · faltam ${resto}`;
}

/** Busca por nome, sigla da entidade ou caminho da caixa (sem acento, sem maiúsculas). */
export function filtrarContas(contas: ContaDeTeste[], termo: string): ContaDeTeste[] {
  const norm = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const q = norm(termo.trim());
  if (!q) return contas;
  return contas.filter((c) => norm([c.nome ?? "", c.entidade, ...c.caixas].join(" ")).includes(q));
}

export const MENSAGEM_TROCA: Record<string, string> = {
  sem_sessao: "Sua sessão não vale mais. Entre de novo com a conta da equipe.",
  sessao_teste_encerrada: "O teste terminou. Entre de novo com a conta da equipe.",
  conta_indisponivel: "Essa conta de teste não está disponível agora.",
  sem_permissao: "Sem permissão para trocar de usuário.",
  troca_desligada: "A troca de usuário não está ligada neste ambiente.",
  ambiente: "A troca de usuário só funciona na homologação.",
};
export const mensagemTroca = (erro?: string) => MENSAGEM_TROCA[erro ?? ""] ?? "Não foi possível trocar de usuário. Tente de novo.";

/**
 * Saída de uma sessão (B1 e I1 das auditorias do PR #21). `estado`: o que a Edge Function respondeu
 * ao encerrar (null quando não foi chamada ou falhou); `saiu`: a saída local apagou a sessão no Auth
 * (e o banco a recusa, regra d). Só conta como revogado o encerramento que de fato recusa o token
 * ("nao_e_teste" não revoga nada). Com nenhuma revogação confirmada, a tela avisa e não sai.
 */
/** Mesmo conjunto de ESTADOS_QUE_REVOGAM em supabase/functions/_shared/troca.ts (teste de unidade confere). */
export const ESTADOS_QUE_REVOGAM = ["encerrada", "ja_encerrada", "nao_atual", "sem_sessao"] as const;

export function resultadoSaida(estado: string | null, saiu: boolean): boolean {
  return saiu || (estado !== null && (ESTADOS_QUE_REVOGAM as readonly string[]).includes(estado));
}
