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

/**
 * Logo depois de o próprio titular cadastrar ou remover um fator nesta aplicação, acrescenta ao
 * registro a confirmação de que foi ele (public.confirmar_autoria_mfa, sessão no segundo fator).
 * O Auth grava o evento sem dizer quem pediu; sem esta confirmação ele fica "autor não comprovado",
 * o que continua verdadeiro. Por isso uma falha aqui não interrompe nada.
 */
export async function confirmarAutoriaMfa(
  supabase: Cliente,
  fatorId: string,
  operacao: "mfa.fator_cadastrado" | "mfa.fator_removido",
): Promise<void> {
  // Uma operação, um evento: confirmar o cadastro nunca confirma a remoção do mesmo fator.
  await supabase.rpc("confirmar_autoria_mfa", { p_fator: fatorId, p_operacao: operacao });
}

export const AVISO_REGISTRO_MFA_PENDENTE =
  "A troca do autenticador valeu, mas o registro administrativo não foi gravado agora. Ele é gravado automaticamente na próxima visita a esta tela; se o aviso continuar, avise o Rafael.";
