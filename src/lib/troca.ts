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
 * Saída de uma sessão (B1 da auditoria do PR #21). `encerrado`: resultado do encerramento da sessão
 * de teste (null quando não era sessão de teste); `saiu`: a saída local apagou a sessão no Auth.
 * Basta uma das duas para o token deixar de valer; com as duas falhando, a tela avisa e não sai.
 */
export function resultadoSaida(encerrado: boolean | null, saiu: boolean): boolean {
  return saiu || encerrado === true;
}
