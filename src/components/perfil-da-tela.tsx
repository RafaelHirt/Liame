"use client";

import { useEffect, useSyncExternalStore } from "react";

// Perfil efetivamente resolvido pela tela atual (Fase 2.3, correção da auditoria do PR #6). O
// cabeçalho fica no layout e não sabe qual perfil a página escolheu quando o endereço não tem
// `?como=` (ex.: o Controle abre na DIREX, mas a Pesquisa sem `como` abriria na administração).
// Cada página registra o perfil que usou; a busca do cabeçalho lê daqui. Telas mantidas ocultas
// pelo Next têm os efeitos desligados, então vale sempre a tela visível.
let atual: string | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

/** Registra o perfil resolvido pela página (renderize uma vez por página). */
export function RegistrarPerfil({ id }: { id: string }) {
  useEffect(() => {
    atual = id;
    avisar();
    return () => {
      if (atual === id) {
        atual = null;
        avisar();
      }
    };
  }, [id]);
  return null;
}

export function usePerfilDaTela(): string | null {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => atual,
    () => null,
  );
}
