import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { criarClienteServidor } from "@/lib/supabase/server";

export type FatorTotp = { id: string; nome: string; verificado: boolean; criadoEm: string };

export type SessaoLiame = { userId: string; email: string | null; nome: string; fatores: FatorTotp[] };

/** Fatores TOTP da conta (verificados e pendentes). Cada consulta vai ao Supabase Auth. */
export async function fatoresTotp(): Promise<FatorTotp[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw new Error("Não foi possível consultar o segundo fator.");
  return (data?.all ?? [])
    .filter((f) => f.factor_type === "totp")
    .map((f) => ({ id: f.id, nome: f.friendly_name ?? "Autenticador", verificado: f.status === "verified", criadoEm: f.created_at }))
    // Ordem estável (o Auth não garante): o principal, cadastrado primeiro, vem marcado na verificação.
    .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm) || a.id.localeCompare(b.id));
}

/** Fatores exigidos por conta da equipe: um autenticador basta (decisão do Rafael). Um segundo,
 *  de reserva, é opcional e fica em "Meu segundo fator". */
export const FATORES_EXIGIDOS = 1;

/**
 * Sessão do Ambiente Liame (Fase 2.5a, I1): só a equipe, com o segundo fator (aal2) e um
 * autenticador cadastrado. Quem não é da equipe vê "sem acesso"; quem ainda não passou pelo segundo
 * fator (ou não cadastrou nenhum) vai para a tela do segundo fator. O banco confere de novo a
 * cada consulta (privado.e_equipe_liame), então desativar um integrante vale na requisição seguinte.
 */
export const obterSessaoLiame = cache(async (): Promise<SessaoLiame> => {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login?volta=/liame");

  const { data: situacao, error } = await supabase.rpc("minha_equipe_liame");
  // Sessão revogada (saiu em outra aba, teste encerrado): login, não tela de erro (I3 da reauditoria).
  if (error?.hint === "sessao_encerrada" || error?.hint === "sessao_teste_encerrada") redirect("/troca/encerrada");
  if (error) throw new Error("Não foi possível conferir o acesso ao Ambiente Liame.");
  if (situacao === "nao") redirect("/liame/sem-acesso");
  if (situacao !== "ok") redirect("/liame/segundo-fator");

  const fatores = await fatoresTotp();
  if (fatores.filter((f) => f.verificado).length < FATORES_EXIGIDOS) redirect("/liame/segundo-fator");

  const email = typeof claims.email === "string" ? claims.email : null;
  return { userId: claims.sub, email, nome: email?.split("@")[0] ?? "Equipe Liame", fatores };
});
