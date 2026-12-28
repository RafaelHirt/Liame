import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_ENTIDADE, escolherEntidade } from "@/lib/escolha-entidade";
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

export type SituacaoEntidade = "implantacao" | "ativa" | "suspensa";
export type Entidade = { id: string; sigla: string; nome: string; situacao: SituacaoEntidade };

export type Sessao = {
  userId: string;
  email: string | null;
  perfis: Perfil[];
  entidade: Entidade;
  /** Entidades em que a pessoa tem perfil e que o banco deixa ler (para trocar de entidade). */
  entidades: Entidade[];
  /** Perfis do usuário na entidade em uso. */
  perfisNaEntidade: Perfil[];
  eAdmin: boolean;
  nome: string;
};

/**
 * Sessão do usuário logado, com perfis e entidade em uso. Redireciona para o login se não houver.
 * Entidade em uso: a escolhida pela pessoa (menu no nome), senão a primeira ativa, senão a
 * primeira (escolherEntidade).
 * Fase 2.5a: só valem os perfis de entidades que o banco deixa ler (a regra central esconde as
 * suspensas e, para quem não é da administração, as em implantação). Conta da equipe Liame não
 * tem perfil: vai para o /liame, com sessão própria.
 */
export async function obterSessao(opcoes: { uso?: "operacao" | "estrutura" } = {}): Promise<Sessao> {
  const s = await sessaoDaRequisicao();
  // Em implantação, só a estrutura (a administração configura; nada operacional até a ativação).
  if (s.entidade.situacao !== "ativa" && (opcoes.uso ?? "operacao") === "operacao") redirect("/estrutura");
  return s;
}

/**
 * A sessão é lida uma vez por requisição (mega pacote · desempenho): menu, topo e página pediam a
 * mesma coisa ao banco, cada um com suas consultas. React cache vale só dentro da requisição.
 */
const sessaoDaRequisicao = cache(async (): Promise<Sessao> => {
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
      supabase.from("entidade").select("id, sigla, nome, situacao").order("sigla"),
    ]);
  // Troca de usuário (homologação): a sessão de teste terminou (8 horas, voltou, foi desligada…).
  if ([erroPerfis, erroEntidades].some((e) => e?.hint === "sessao_teste_encerrada" || e?.hint === "sessao_encerrada")) redirect("/troca/encerrada");
  if (erroPerfis || erroEntidades) throw new Error("Não foi possível carregar seu perfil.");

  const legiveis = new Map(((entidades ?? []) as Entidade[]).map((e) => [e.id, e]));
  const ativos = (perfis ?? []) as Perfil[];
  const lista = ativos.filter((p) => legiveis.has(p.entidade_id));
  const minhas = [...legiveis.values()].filter((e) => lista.some((p) => p.entidade_id === e.id));
  const entidade = escolherEntidade(minhas, (await cookies()).get(COOKIE_ENTIDADE)?.value);
  if (!entidade) {
    if (ativos.length > 0) redirect("/login?erro=entidade-indisponivel");
    const { data: equipe } = await supabase.rpc("minha_equipe_liame");
    if (equipe === "ok" || equipe === "precisa_mfa") redirect("/liame");
    redirect("/login?erro=sem-perfil");
  }

  const perfisNaEntidade = lista.filter((p) => p.entidade_id === entidade.id);
  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    perfis: lista,
    entidade,
    entidades: minhas,
    perfisNaEntidade,
    eAdmin: perfisNaEntidade.some((p) => p.papel === "admin_entidade"),
    nome: perfisNaEntidade[0]?.nome_exibicao ?? lista[0]!.nome_exibicao,
  };
});
