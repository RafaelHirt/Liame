"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { EstadoForm } from "@/components/formulario";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { criarClienteServidor } from "@/lib/supabase/server";
import { mensagemTroca } from "@/lib/troca";
import { encerrarTeste } from "@/lib/troca-servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RespostaTroca = { ok: boolean; erro?: string; access_token?: string; refresh_token?: string };

/**
 * Troca de usuário (homologação, plano v4): um clique. A Edge Function cria a sessão da conta
 * fictícia, registra e só então devolve os tokens, que viram os cookies aqui no servidor (nunca
 * passam pela URL, pela tela ou pelo log).
 */
export async function entrarComo(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const conta = String(dados.get("conta") ?? "");
  if (!UUID.test(conta)) return { mensagem: mensagemTroca() };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.functions.invoke<RespostaTroca>("trocar-usuario", { body: { acao: "entrar", conta } });
  let r = data;
  if (error && "context" in error && error.context instanceof Response) {
    r = (await error.context.json().catch(() => null)) as RespostaTroca | null;
  }
  if (!r?.ok || !r.access_token || !r.refresh_token) return { mensagem: mensagemTroca(r?.erro) };
  const { error: erroSessao } = await supabase.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
  if (erroSessao) return { mensagem: mensagemTroca() };
  (await cookies()).delete(COOKIE_ENTIDADE);
  redirect("/");
}

/** Voltar para mim: novo login da equipe, com o e-mail preenchido; o segundo fator é pedido de novo. */
export async function voltarParaMim() {
  const email = await encerrarTeste("voltou");
  const busca = new URLSearchParams({ volta: "/liame" });
  if (email) busca.set("email", email);
  redirect(`/login?${busca}`);
}
