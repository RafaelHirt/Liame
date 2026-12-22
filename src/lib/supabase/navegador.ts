"use client";

import { createBrowserClient } from "@supabase/ssr";
import { envPublico } from "@/lib/env";

/**
 * Cliente Supabase do navegador, com a sessão dos cookies (o RLS e as políticas do Storage se
 * aplicam). Só para o envio direto de arquivos da importação (2.5i): o arquivo não passa pelo
 * servidor do Liame, que tem limite de tamanho de corpo.
 */
export function clienteNavegador() {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } = envPublico();
  return createBrowserClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
