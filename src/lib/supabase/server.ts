import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { envPublico } from "@/lib/env";

/** Cabeçalho com o perfil em uso: o banco só mostra o que esse perfil vê (Fase 2.2). */
export const CABECALHO_PERFIL = "x-liame-perfil";

/**
 * Cliente Supabase do servidor, com a sessão do usuário (o RLS se aplica). `perfilId` é o perfil
 * em uso (a área em que se está): vai no cabeçalho e o banco recusa ação com outro perfil. Sem
 * ele, quem tem mais de um perfil não vê processo nenhum (fail-closed).
 */
export async function criarClienteServidor(perfilId?: string | null) {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = envPublico();
  const loja = await cookies();
  // O cliente de Auth lê Date.now() ao carregar a sessão: avisa o Next que isso é por requisição.
  await io();
  return createServerClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    global: perfilId ? { headers: { [CABECALHO_PERFIL]: perfilId } } : undefined,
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
