"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

// Abas de Processos (pacote UX, pedido do Rafael): Controle, Retorno programado, Acompanhamento
// especial ficam num lugar só (a Pesquisa abre pela busca do topo), em vez de quatro itens no menu lateral. Mantém a área
// em uso (?como=) ao trocar de aba.
const ABAS = [
  { href: "/processos", rotulo: "Controle de Processos" },
  { href: "/retornos", rotulo: "Retorno programado" },
  { href: "/acompanhamento", rotulo: "Acompanhamento especial" },
] as const;

export const TELAS_DE_PROCESSOS = ["/processos", "/processos/novo", "/retornos", "/acompanhamento"];

export function AbasProcessos() {
  const atual = usePathname();
  const como = useSearchParams().get("como");
  if (!TELAS_DE_PROCESSOS.includes(atual)) return null;
  return (
    <nav aria-label="Seções de processos" className="nao-imprimir -mt-1 mb-5 flex gap-1 overflow-x-auto border-b border-linha">
      {ABAS.map((a) => {
        const ativa = atual === a.href || (a.href === "/processos" && atual === "/processos/novo");
        return (
          <Link
            key={a.href}
            href={como ? `${a.href}?como=${encodeURIComponent(como)}` : a.href}
            aria-current={ativa ? "page" : undefined}
            className="-mb-px inline-flex min-h-11 shrink-0 items-center border-b-2 border-transparent px-3.5 text-sm font-semibold text-apagado hover:text-tinta aria-[current=page]:border-marca aria-[current=page]:text-marca-escura"
          >
            {a.rotulo}
          </Link>
        );
      })}
    </nav>
  );
}
