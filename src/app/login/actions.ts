"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { destinoSeguro } from "@/lib/redirecionamento";
import { criarClienteServidor } from "@/lib/supabase/server";
import { encerrarTeste, estadoTeste } from "@/lib/troca-servidor";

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
  // Equipe Liame (Fase 2.5a): sessão administrativa própria, sempre pelo segundo fator.
  const { data: equipe } = await supabase.rpc("minha_equipe_liame");
  if (equipe === "ok" || equipe === "precisa_mfa") redirect("/liame/segundo-fator");
  redirect(destinoSeguro(r.data.volta));
}

export async function sair() {
  // Numa sessão de teste (troca de usuário na homologação), sai só desta sessão: a conta fictícia
  // pode estar em uso por outra pessoa da equipe.
  const { teste, recusada } = await estadoTeste();
  if (teste || recusada) {
    await encerrarTeste("saiu");
    redirect("/login");
  }
  const supabase = await criarClienteServidor();
  await supabase.auth.signOut();
  // A entidade escolhida é preferência de quem saiu: não passa para a próxima pessoa no mesmo navegador.
  (await cookies()).delete(COOKIE_ENTIDADE);
  redirect("/login");
}
