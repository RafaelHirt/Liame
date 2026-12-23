import type { Perfil, Sessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * Perfil com que a pessoa abre a Entrada (perfil em uso, B2 da auditoria do PR #20): o do endereço
 * (`?como=`), respeitado mesmo quando não confere (o banco recusa e a tela explica); sem escolha, o
 * primeiro perfil da pessoa que confere (os com área primeiro). `ligada` falso: simulação desligada.
 */
export async function perfilDaEntrada(s: Sessao, como: string | null | undefined): Promise<{ ligada: boolean; perfil: Perfil | null }> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.rpc("entrada_perfis", { p_entidade: s.entidade.id });
  const perfis = data as string[] | null;
  if (perfis === null) return { ligada: false, perfil: null };
  // ?como= que não é perfil da pessoa: nenhum perfil (a tela recusa), nunca outro escolhido por nós.
  if (como) return { ligada: true, perfil: s.perfisNaEntidade.find((p) => p.id === como) ?? null };
  const perfil = s.perfisNaEntidade.find((p) => p.id === perfis[0]) ?? null;
  return { ligada: true, perfil };
}

export function comoDe(v: string | string[] | undefined): string | null {
  return (Array.isArray(v) ? v[0] : v) ?? null;
}
