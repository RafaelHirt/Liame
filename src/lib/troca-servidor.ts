import "server-only";
import { cookies } from "next/headers";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { criarClienteServidor } from "@/lib/supabase/server";
import { resultadoSaida, type SessaoDeTeste } from "@/lib/troca";

/**
 * Indica à faixa que este navegador está numa sessão de teste (I5 da auditoria do PR #21): se a
 * consulta da faixa falhar, ela continua aparecendo. Só exibição; a autorização é do banco.
 */
export const COOKIE_TESTE = "liame_teste";
/** E-mail da equipe para preencher o login de "Voltar para mim" (I4: fora da URL). */
export const COOKIE_VOLTA = "liame_volta_email";

type Cliente = Awaited<ReturnType<typeof criarClienteServidor>>;
type RespostaTroca = { ok: boolean; erro?: string; estado?: string; access_token?: string; refresh_token?: string };

/** Chama a Edge Function trocar-usuario com o segredo do servidor (I2). Nunca lança. */
export async function chamarTroca(supabase: Cliente, corpo: Record<string, string>): Promise<RespostaTroca | null> {
  try {
    const { data, error } = await supabase.functions.invoke<RespostaTroca>("trocar-usuario", {
      body: corpo,
      headers: { "x-liame-servidor": process.env.TROCA_TOKEN_SERVIDOR ?? "" },
    });
    if (!error) return data;
    if ("context" in error && error.context instanceof Response) {
      return (await error.context.json().catch(() => null)) as RespostaTroca | null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sessão de teste em curso. `recusada`: era sessão de teste e já não vale. `erro`: a consulta
 * falhou e não dá para saber (B2: na dúvida, tratar como possível sessão de teste).
 */
export async function estadoTeste(supabase?: Cliente): Promise<{ teste: SessaoDeTeste | null; recusada: boolean; erro: boolean }> {
  const s = supabase ?? (await criarClienteServidor());
  try {
    const { data, error } = await s.rpc("minha_sessao_teste");
    const recusada = error?.hint === "sessao_teste_encerrada" || error?.hint === "sessao_encerrada";
    return { teste: (data as SessaoDeTeste | null) ?? null, recusada, erro: Boolean(error) && !recusada };
  } catch {
    return { teste: null, recusada: false, erro: true };
  }
}

/**
 * Sair só desta sessão (B1 e B2 da auditoria do PR #21). Nunca o encerramento global: outra pessoa
 * da equipe pode estar na mesma conta fictícia. Se pode ser sessão de teste, encerra pela Edge
 * Function; depois sai localmente, o que apaga esta sessão no Auth (o banco passa a recusá-la na
 * hora, mesmo que o encerramento tenha falhado). Só devolve ok se ao menos uma das duas revogações
 * deu certo. Devolve o e-mail da equipe (para "Voltar para mim").
 */
export async function sairDestaSessao(motivo: "voltou" | "saiu"): Promise<{ ok: boolean; email: string | null }> {
  const supabase = await criarClienteServidor();
  const loja = await cookies();
  const { teste, recusada, erro } = await estadoTeste(supabase);
  const talvezTeste = Boolean(teste) || recusada || erro || loja.has(COOKIE_TESTE);
  const r = talvezTeste ? await chamarTroca(supabase, { acao: "encerrar", motivo }) : null;
  const estado = r?.ok && typeof r.estado === "string" ? r.estado : null;
  let saiu = false;
  try {
    saiu = !(await supabase.auth.signOut({ scope: "local" })).error;
  } catch {
    saiu = false;
  }
  if (!resultadoSaida(estado, saiu)) return { ok: false, email: null };
  loja.delete(COOKIE_ENTIDADE);
  loja.delete(COOKIE_TESTE);
  return { ok: true, email: teste?.email_equipe ?? null };
}
