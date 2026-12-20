"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { obterSessao } from "@/lib/sessao";

/**
 * Troca a entidade em uso (menu no nome), para quem tem perfil em mais de uma. Só guarda a
 * preferência num cookie: a sessão confere de novo se a pessoa tem perfil legível lá, e o banco
 * confere cada consulta. Vai ao Início da entidade (ou à Estrutura, se ela está em implantação).
 */
export async function trocarEntidade(entidadeId: string): Promise<void> {
  const id = z.uuid().safeParse(entidadeId);
  const s = await obterSessao({ uso: "estrutura" });
  const destino = id.success ? s.entidades.find((e) => e.id === id.data) : undefined;
  if (!destino) redirect("/");
  (await cookies()).set(COOKIE_ENTIDADE, destino.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  redirect(destino.situacao === "ativa" ? "/" : "/estrutura");
}
