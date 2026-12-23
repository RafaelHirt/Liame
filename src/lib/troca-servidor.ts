import "server-only";
import { cookies } from "next/headers";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { criarClienteServidor } from "@/lib/supabase/server";
import type { SessaoDeTeste } from "@/lib/troca";

/** Sessão de teste em curso (null fora dela). `recusada`: era sessão de teste e já não vale. */
export async function estadoTeste(): Promise<{ teste: SessaoDeTeste | null; recusada: boolean }> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("minha_sessao_teste");
  return { teste: (data as SessaoDeTeste | null) ?? null, recusada: error?.hint === "sessao_teste_encerrada" };
}

/**
 * Encerra a sessão de teste (só as sessões dela: outra pessoa da equipe na mesma conta segue) e
 * sai só desta sessão, nunca de todas as sessões da conta. Devolve o e-mail da equipe.
 */
export async function encerrarTeste(motivo: "voltou" | "saiu"): Promise<string | null> {
  const supabase = await criarClienteServidor();
  const { teste } = await estadoTeste();
  if (teste) await supabase.functions.invoke("trocar-usuario", { body: { acao: "encerrar", motivo } });
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(COOKIE_ENTIDADE);
  return teste?.email_equipe ?? null;
}

