"use client";

import { useRouter } from "next/navigation";
import { AVISO_TEXTO_NAO_SALVO, haTextoNaoSalvo, SELETOR_CAMPOS_EDITAVEIS } from "@/lib/troca-area";

/** Campos de formulários da tela principal com edição em andamento (fora buscas e filtros). */
export function edicaoEmAndamento(): boolean {
  const raiz = document.querySelector("main") ?? document;
  const campos = [...raiz.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(SELETOR_CAMPOS_EDITAVEIS)].map((c) => ({
    value: c.value,
    defaultValue: c.defaultValue,
    semAviso: Boolean(c.closest("[data-sem-aviso], [role=search]")),
  }));
  return haTextoNaoSalvo(campos);
}

/**
 * Troca de área, igual em todo lugar (menu no nome e seletor "Área em que estou"): com texto não
 * salvo, pergunta antes; o destino vem de `destinoDaTroca`. Devolve false se a pessoa desistiu.
 */
export function useTrocarDeArea(): (destino: string) => boolean {
  const router = useRouter();
  return (destino) => {
    if (edicaoEmAndamento() && !window.confirm(AVISO_TEXTO_NAO_SALVO)) return false;
    router.push(destino as Parameters<typeof router.push>[0]);
    return true;
  };
}
