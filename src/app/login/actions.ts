"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { destinoSeguro } from "@/lib/redirecionamento";
import { criarClienteServidor } from "@/lib/supabase/server";
import { COOKIE_VOLTA, sairDestaSessao } from "@/lib/troca-servidor";

const schema = z.object({
  email: z.email(),
  senha: z.string().min(1),
  volta: z.string().optional(),
});

export async function entrar(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const r = schema.safeParse({
    email: dados.get("email"),
    senha: dados.get("senha"),
    volta: dados.get("volta") ?? undefined,
  });
  if (!r.success) return { mensagem: "Informe um e-mail válido e a senha." };

  const supabase = await criarClienteServidor();
  const { error } = await supabase.auth.signInWithPassword({ email: r.data.email, password: r.data.senha });
  if (error) return { mensagem: "E-mail ou senha incorretos." };
  // Começa sem a escolha de entidade de quem usou o navegador antes (a regra escolhe a ativa).
  (await cookies()).delete(COOKIE_ENTIDADE);
  (await cookies()).delete({ name: COOKIE_VOLTA, path: "/login" });
  // Equipe Liame (Fase 2.5a): sessão administrativa própria, sempre pelo segundo fator.
  const { data: equipe, error: erroEquipe } = await supabase.rpc("minha_equipe_liame");
  // Conta de teste da homologação (marcada pela equipe) não entra com senha: o banco recusa a
  // sessão, e ela é apagada aqui mesmo (I3 da auditoria do PR #21).
  if (erroEquipe?.hint === "sessao_teste_encerrada") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return { mensagem: "Esta é uma conta de teste da homologação: ela só entra pelo “Entrar como…” da equipe Liame." };
  }
  if (equipe === "ok" || equipe === "precisa_mfa") redirect("/liame/segundo-fator");
  redirect(destinoSeguro(r.data.volta));
}

export async function sair() {
  // Sai só desta sessão, nunca de todas (B2 da auditoria do PR #21): numa conta fictícia, outra
  // pessoa da equipe pode estar usando a mesma conta. Numa sessão de teste (ou na dúvida), encerra
  // o teste também. A entidade escolhida é preferência de quem saiu: não passa para a próxima
  // pessoa no mesmo navegador (sairDestaSessao apaga).
  const r = await sairDestaSessao("saiu");
  redirect(r.ok ? "/login" : "/login?erro=saida");
}
