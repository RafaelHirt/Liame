import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { envPublico } from "@/lib/env";

/** Cliente Supabase do servidor, com a sessão do usuário (o RLS se aplica). */
export async function criarClienteServidor() {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = envPublico();
  const loja = await cookies();
  // O cliente de Auth lê Date.now() ao carregar a sessão: avisa o Next que isso é por requisição.
  await io();
  return createServerClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => loja.getAll(),
      setAll: (lista) => {
        try {
          lista.forEach(({ name, value, options }) => loja.set(name, value, options));
        } catch {
          // Chamado durante a renderização de um Server Component: o proxy renova a sessão.
        }
      },
    },
  });
}
