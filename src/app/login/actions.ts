"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { criarClienteServidor } from "@/lib/supabase/server";

const schema = z.object({
  email: z.email(),
  senha: z.string().min(1),
  volta: z.string().optional(),
});

/** Só aceita retorno para caminhos internos (evita redirecionamento aberto). */
function destinoSeguro(volta: string | undefined): string {
  return volta && volta.startsWith("/") && !volta.startsWith("//") && !volta.startsWith("/\\") ? volta : "/";
}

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
  redirect(destinoSeguro(r.data.volta));
}

export async function sair() {
  const supabase = await criarClienteServidor();
  await supabase.auth.signOut();
  redirect("/login");
}
