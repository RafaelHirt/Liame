import "server-only";
import { redirect } from "next/navigation";
import type { Papel } from "@/lib/formato";
import { criarClienteServidor } from "@/lib/supabase/server";

export type Perfil = {
  id: string;
  papel: Papel;
  nome_exibicao: string;
  entidade_id: string;
  unidade_id: string | null;
  area_id: string | null;
  orgao_id: string | null;
};

export type Entidade = { id: string; sigla: string; nome: string };

export type Sessao = {
  userId: string;
  email: string | null;
  perfis: Perfil[];
  entidade: Entidade;
  /** Perfis do usuário na entidade em uso. */
  perfisNaEntidade: Perfil[];
  eAdmin: boolean;
  nome: string;
};

/**
 * Sessão do usuário logado, com perfis e entidade em uso. Redireciona para o login se não houver.
 * Fase 1: usa a primeira entidade (ordem alfabética); a troca de entidade vem depois.
 */
export async function obterSessao(): Promise<Sessao> {
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");

  const [{ data: perfis, error: erroPerfis }, { data: entidades, error: erroEntidades }] =
    await Promise.all([
      supabase
        .from("perfil")
        .select("id, papel, nome_exibicao, entidade_id, unidade_id, area_id, orgao_id")
        .eq("user_id", claims.sub)
        .eq("ativo", true),
      supabase.from("entidade").select("id, sigla, nome").order("sigla"),
    ]);
  if (erroPerfis || erroEntidades) throw new Error("Não foi possível carregar seu perfil.");

  const lista = (perfis ?? []) as Perfil[];
  const entidade = ((entidades ?? []) as Entidade[])[0];
  if (!entidade || lista.length === 0) redirect("/login?erro=sem-perfil");

  const perfisNaEntidade = lista.filter((p) => p.entidade_id === entidade.id);
  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    perfis: lista,
    entidade,
    perfisNaEntidade,
    eAdmin: perfisNaEntidade.some((p) => p.papel === "admin_entidade"),
    nome: perfisNaEntidade[0]?.nome_exibicao ?? lista[0]!.nome_exibicao,
  };
}
