import "server-only";
import type { criarClienteServidor } from "@/lib/supabase/server";

type Cliente = Awaited<ReturnType<typeof criarClienteServidor>>;

/**
 * Leva ao registro administrativo os cadastros e remoções de fator que o Supabase Auth fez
 * (public.sincronizar_fatores_mfa: lê o próprio Auth, grava só a diferença, nunca o segredo).
 * Devolve false se a gravação falhou: a operação no Auth já valeu, e a próxima visita à tela do
 * segundo fator (ou a "Meu segundo fator") tenta de novo, sem duplicar.
 */
export async function sincronizarRegistroMfa(supabase: Cliente): Promise<boolean> {
  const { data, error } = await supabase.rpc("sincronizar_fatores_mfa");
  return !error && (data as { ok?: boolean } | null)?.ok === true;
}

export const AVISO_REGISTRO_MFA_PENDENTE =
  "A troca do autenticador valeu, mas o registro administrativo não foi gravado agora. Ele é gravado automaticamente na próxima visita a esta tela; se o aviso continuar, avise o Rafael.";
