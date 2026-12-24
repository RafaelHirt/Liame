"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { criarClienteServidor } from "@/lib/supabase/server";
import { mensagemTroca } from "@/lib/troca";
import { COOKIE_TESTE, COOKIE_VOLTA, chamarTroca, sairDestaSessao } from "@/lib/troca-servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const producao = process.env.NODE_ENV === "production";

/**
 * Troca de usuário (homologação, plano v4): um clique. A Edge Function cria a sessão da conta
 * fictícia, registra e só então devolve os tokens, que viram os cookies aqui no servidor (nunca
 * passam pela URL, pela tela ou pelo log).
 */
export async function entrarComo(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const conta = String(dados.get("conta") ?? "");
  if (!UUID.test(conta)) return { mensagem: mensagemTroca() };
  const supabase = await criarClienteServidor();
  const r = await chamarTroca(supabase, { acao: "entrar", conta });
  if (!r?.ok || !r.access_token || !r.refresh_token) return { mensagem: mensagemTroca(r?.erro) };
  const { error: erroSessao } = await supabase.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
  if (erroSessao) return { mensagem: mensagemTroca() };
  const loja = await cookies();
  loja.delete(COOKIE_ENTIDADE);
  loja.set(COOKIE_TESTE, "1", { httpOnly: true, sameSite: "lax", secure: producao, path: "/", maxAge: 8 * 60 * 60 });
  redirect("/");
}

/**
 * Voltar para mim: encerra o teste e leva ao login da equipe com o e-mail preenchido (num cookie
 * curto só do /login, nunca na URL: I4); o segundo fator é pedido de novo.
 */
export async function voltarParaMim() {
  const r = await sairDestaSessao("voltou");
  if (!r.ok) redirect("/login?erro=saida");
  if (r.email && z.email().safeParse(r.email).success) {
    (await cookies()).set(COOKIE_VOLTA, r.email, { httpOnly: true, sameSite: "lax", secure: producao, path: "/login", maxAge: 10 * 60 });
  }
  redirect("/login?volta=/liame");
}
