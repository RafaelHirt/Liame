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

/**
 * I2 da auditoria do PR #21: só o servidor do Liame recebe tokens. Ele manda o segredo
 * TROCA_TOKEN_SERVIDOR (só no servidor Next.js e nos segredos da função; nunca no navegador). Sem
 * segredo configurado, recusa (falha fechada). Comparação em tempo constante.
 */
export function servidorAutorizado(recebido: string | null, esperado: string | undefined): boolean {
  if (!esperado || esperado.length < 32 || !recebido) return false;
  const a = new TextEncoder().encode(recebido);
  const b = new TextEncoder().encode(esperado);
  let dif = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) dif |= (a[i] ?? 0) ^ b[i]!;
  return dif === 0;
}

export type QuemPede = { user_id: string; sessao: string; aal: string };
export type SessaoNova = { access_token: string; refresh_token: string; sessao: string };
export type Erro = { ok: false; erro: string };
export type EstadoEncerrar = "encerrada" | "ja_encerrada" | "nao_atual" | "nao_e_teste" | "sem_sessao";

export type DepsTroca = {
  /** Quem pede, pelo token dele (a API já validou o token e aplicou a checagem central). */
  quemPede(): Promise<QuemPede | null>;
  /**
   * Para encerrar: identifica pelo Auth (não pela API de dados, que já recusa uma sessão de teste
   * vencida). null = a sessão não existe mais no Auth; erro de rede/serviço lança.
   */
  identificar(): Promise<QuemPede | null>;
  /** Confere a troca antes de criar a sessão nova (recusa sem deixar sessão órfã). */
  conferir(q: QuemPede, conta: string): Promise<Erro | { ok: true }>;
  /** Cria a sessão da conta no servidor, em memória (link de uso único trocado por tokens). */
  criarSessao(conta: string): Promise<SessaoNova | null>;
  /** Grava vínculo, conta atual e registro numa transação. */
  registrar(q: QuemPede, conta: string, nova: string): Promise<Erro | { ok: true; vence_em: string; anterior: string }>;
  /**
   * I1: revoga no Auth a sessão recém-criada (sem vínculo) e confere. true = ela não existe mais.
   */
  descartar(nova: SessaoNova, conta: string): Promise<boolean>;
  /** Encerra a sessão de teste (idempotente). Lança em qualquer falha. */
  encerrar(q: QuemPede, motivo: "voltou" | "saiu"): Promise<{ estado: Exclude<EstadoEncerrar, "sem_sessao">; sessoes: string[] }>;
  /** Apaga no Supabase só as sessões informadas (nunca o encerramento global do usuário). */
  apagar(sessoes: string[]): Promise<void>;
};

export type ResultadoEntrar = { ok: true; access_token: string; refresh_token: string; vence_em: string } | Erro;

/**
 * Os tokens só saem depois do registro. Se o registro falha, a sessão criada é revogada e a
 * ausência conferida (I1); se não der para confirmar, a resposta é falha genérica.
 */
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
    const ausente = await deps.descartar(nova, conta).catch(() => false);
    return ausente ? registro : { ok: false, erro: "falha" };
  }
  // A sessão anterior o banco já recusa desde a transação; apagar é só limpeza.
  await deps.apagar([registro.anterior]).catch(() => undefined);
  return { ok: true, access_token: nova.access_token, refresh_token: nova.refresh_token, vence_em: registro.vence_em };
}

export type ResultadoEncerrar = { ok: true; estado: EstadoEncerrar } | Erro;

/**
 * I1 da reauditoria: estados em que o token desta sessão já não vale pelo encerramento em si (o
 * banco recusa). "nao_e_teste" não revoga nada: aí só a saída local garante.
 */
export const ESTADOS_QUE_REVOGAM: readonly EstadoEncerrar[] = ["encerrada", "ja_encerrada", "nao_atual", "sem_sessao"];

/**
 * Voltar para mim / sair (B1 da auditoria): nunca devolve sucesso sem o encerramento gravado. A
 * limpeza das sessões no Auth é complementar: o banco já recusa a sessão de teste encerrada.
 */
export async function encerrar(deps: DepsTroca, motivo: "voltou" | "saiu"): Promise<ResultadoEncerrar> {
  let q: QuemPede | null;
  let r: Awaited<ReturnType<DepsTroca["encerrar"]>>;
  try {
    q = await deps.identificar();
    if (!q) return { ok: true, estado: "sem_sessao" };
    r = await deps.encerrar(q, motivo);
  } catch {
    return { ok: false, erro: "falha" };
  }
  if (r.sessoes.length > 0) await deps.apagar(r.sessoes).catch(() => undefined);
  return { ok: true, estado: r.estado };
}

const UUID_SESSAO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lê a resposta de /auth/v1/user (I1 e I2 das auditorias). null só quando o Auth diz explicitamente
 * que a sessão não existe (session_not_found); qualquer outra recusa ou resposta inconsistente
 * (id ausente, id diferente do sub do token, session_id inválido) lança: é falha, não "sem sessão".
 */
export function lerSessaoDoAuth(
  ok: boolean,
  corpo: { id?: string; error_code?: string } | null,
  claims: { sub?: unknown; session_id?: unknown; aal?: unknown },
): QuemPede | null {
  if (!ok) {
    if (corpo?.error_code === "session_not_found") return null;
    throw new Error("auth");
  }
  const sessao = String(claims.session_id ?? "");
  if (!corpo?.id || corpo.id !== claims.sub || !UUID_SESSAO.test(sessao)) throw new Error("auth_inconsistente");
  return { user_id: corpo.id, sessao, aal: String(claims.aal ?? "") };
}
