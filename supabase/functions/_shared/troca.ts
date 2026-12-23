// Troca de usuário na homologação (plano v4): a ordem das etapas, sem Deno nem Supabase, para os
// testes de unidade (src/lib/troca-usuario.test.ts). A Edge Function trocar-usuario liga as
// dependências de verdade.

/** Único projeto hospedado em que a troca pode rodar: a homologação. */
export const PROJETO_HOMOLOGACAO = "lzofmkqwiyklhdmqjbmv";

/**
 * I3: a função só opera na homologação ou na pilha local (que nunca é produção), mesmo que a chave
 * troca_de_usuario esteja ligada por engano em outro projeto.
 */
export function projetoPermitido(urlSupabase: string): boolean {
  let host = "";
  try {
    host = new URL(urlSupabase).hostname;
  } catch {
    return false;
  }
  return host === `${PROJETO_HOMOLOGACAO}.supabase.co` || ["kong", "localhost", "127.0.0.1"].includes(host);
}

export type QuemPede = { user_id: string; sessao: string; aal: string };
export type SessaoNova = { access_token: string; refresh_token: string; sessao: string };
export type Erro = { ok: false; erro: string };

export type DepsTroca = {
  /** Quem pede, pelo token dele (a API já validou o token e aplicou a checagem central). */
  quemPede(): Promise<QuemPede | null>;
  /** Confere a troca antes de criar a sessão nova (recusa sem deixar sessão órfã). */
  conferir(q: QuemPede, conta: string): Promise<Erro | { ok: true }>;
  /** Cria a sessão da conta no servidor, em memória (link de uso único trocado por tokens). */
  criarSessao(conta: string): Promise<SessaoNova | null>;
  /** Grava vínculo, conta atual e registro numa transação. */
  registrar(q: QuemPede, conta: string, nova: string): Promise<Erro | { ok: true; vence_em: string; anterior: string }>;
  /** Encerra a sessão de teste da sessão atual e devolve as sessões dela para a limpeza. */
  encerrar(q: QuemPede, motivo: "voltou" | "saiu"): Promise<string[]>;
  /** Apaga no Supabase só as sessões informadas (nunca o encerramento global do usuário). */
  apagar(sessoes: string[]): Promise<void>;
};

export type ResultadoEntrar = { ok: true; access_token: string; refresh_token: string; vence_em: string } | Erro;

/** B1: os tokens só saem depois do registro; se o registro falha, a sessão criada é apagada. */
export async function entrar(deps: DepsTroca, conta: string): Promise<ResultadoEntrar> {
  const q = await deps.quemPede();
  if (!q) return { ok: false, erro: "sem_sessao" };
  const conferido = await deps.conferir(q, conta);
  if (!conferido.ok) return conferido;
  const nova = await deps.criarSessao(conta);
  if (!nova) return { ok: false, erro: "falha" };
  let registro: Awaited<ReturnType<DepsTroca["registrar"]>>;
  try {
    registro = await deps.registrar(q, conta, nova.sessao);
  } catch {
    registro = { ok: false, erro: "falha" };
  }
  if (!registro.ok) {
    await deps.apagar([nova.sessao]).catch(() => undefined);
    return registro;
  }
  // A sessão anterior o banco já recusa desde a transação; apagar é só limpeza.
  await deps.apagar([registro.anterior]).catch(() => undefined);
  return { ok: true, access_token: nova.access_token, refresh_token: nova.refresh_token, vence_em: registro.vence_em };
}

/** Voltar para mim / sair: encerra e limpa só as sessões daquela sessão de teste. */
export async function encerrar(deps: DepsTroca, motivo: "voltou" | "saiu"): Promise<{ ok: true }> {
  const q = await deps.quemPede();
  if (!q) return { ok: true };
  const sessoes = await deps.encerrar(q, motivo);
  if (sessoes.length > 0) await deps.apagar(sessoes).catch(() => undefined);
  return { ok: true };
}
