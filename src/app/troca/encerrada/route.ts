import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { criarClienteServidor } from "@/lib/supabase/server";
import { COOKIE_TESTE } from "@/lib/troca-servidor";

/**
 * Sessão recusada pelo banco (teste que terminou ou foi trocado, conta de teste aberta com senha,
 * ou sessão comum que já saiu do Auth): sai só
 * desta sessão, o que a apaga no Auth (I3 da auditoria do PR #21), e leva ao login com o aviso.
 */
export async function GET(request: Request) {
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("minha_sessao_teste");
  const teste = error?.hint === "sessao_teste_encerrada";
  if (teste || error?.hint === "sessao_encerrada") await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  const loja = await cookies();
  loja.delete(COOKIE_TESTE);
  loja.delete(COOKIE_ENTIDADE);
  return NextResponse.redirect(new URL(teste ? "/login?erro=teste-encerrado" : "/login", request.url));
}
