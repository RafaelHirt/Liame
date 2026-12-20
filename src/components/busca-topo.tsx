"use client";

import { useSearchParams } from "next/navigation";

/** Busca geral do cabeçalho: leva à Pesquisa com o perfil em uso (parâmetro `como` da tela atual). */
export function BuscaTopo() {
  const como = useSearchParams().get("como");
  return (
    <form action="/pesquisa" role="search" aria-label="Busca geral" className="hidden min-w-0 flex-1 md:block md:max-w-sm">
      {como && <input type="hidden" name="como" value={como} />}
      <input type="hidden" name="filtro" value="todos" />
      <input
        type="search"
        name="q"
        placeholder="Buscar NUP, nº do ofício ou assunto"
        aria-label="Buscar em todos os processos"
        className="w-full rounded-lg border border-linha bg-cartao px-3 py-1.5 text-sm placeholder:text-apagado focus:border-marca focus:outline-none"
      />
    </form>
  );
}
