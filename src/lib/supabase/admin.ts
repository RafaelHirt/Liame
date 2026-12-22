import "server-only";
import { createClient } from "@supabase/supabase-js";
import { envPublico } from "@/lib/env";

/**
 * Cliente com a chave secreta do Supabase (D2). Usos: criar a conta de Auth de quem aceita um
 * convite de teste na homologação (e-mail já confirmado pelo próprio link de uso único) e, na 2.5i,
 * verificar os arquivos importados e entregar o original depois do registro de acesso
 * (src/lib/importacao-servidor.ts). A chave
 * fica só no servidor (sem NEXT_PUBLIC), nunca vai para o navegador, log ou registro. Sem a chave,
 * a criação de conta pelo convite fica indisponível e o aceite segue só com conta já existente.
 */
export function clienteAdministrativo() {
  const chave = process.env.SUPABASE_SECRET_KEY;
  if (!chave) return null;
  const { NEXT_PUBLIC_SUPABASE_URL } = envPublico();
  return createClient(NEXT_PUBLIC_SUPABASE_URL, chave, { auth: { persistSession: false, autoRefreshToken: false } });
}
