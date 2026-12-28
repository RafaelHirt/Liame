/** O mínimo dos clientes do Supabase que a saída da sessão de assinatura usa (facilita o teste). */
type ClienteAuth = { auth: { signOut: (o: { scope: "local" }) => Promise<{ error: unknown }> } };
type ClienteBanco = { rpc: (fn: "encerrar_sessao_assinatura") => PromiseLike<{ data: unknown; error: unknown }> };

/**
 * Encerra a sessão temporária da assinatura (I2 da auditoria do PR #35): primeiro pelo Auth; se falhar
 * (erro devolvido ou exceção), pede ao banco para apagar essa sessão. Nunca registra senha, token ou
 * o erro recebido (que pode trazer dados da sessão).
 */
export async function encerrarSessaoDeAssinatura(auth: ClienteAuth, assinante: ClienteBanco): Promise<boolean> {
  try {
    const { error } = await auth.auth.signOut({ scope: "local" });
    if (!error) return true;
  } catch {
    // segue para a recuperação
  }
  try {
    // Só conta como encerrada se o banco confirmar (true); false sem erro não é sucesso.
    const { data, error } = await assinante.rpc("encerrar_sessao_assinatura");
    if (!error && data === true) return true;
  } catch {
    // registra abaixo, sem dados sensíveis
  }
  console.error("Assinatura: não foi possível encerrar a sessão temporária; ela expira sozinha.");
  return false;
}
