"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITENS = [
  { href: "/liame", rotulo: "Painel e entidades" },
  { href: "/liame/especialidades", rotulo: "Especialidades" },
  { href: "/liame/registro", rotulo: "Registro administrativo" },
  { href: "/liame/seguranca", rotulo: "Meu segundo fator" },
] as const;

/** Menu do Ambiente Liame. Em telas pequenas, vira uma faixa rolável horizontal. */
export function ListaNavegacaoLiame({ atual }: { atual: string }) {
  const marcado = (href: string) => (href === "/liame" ? atual === "/liame" || atual.startsWith("/liame/entidades") : atual.startsWith(href));
  return (
    <nav aria-label="Ambiente Liame">
      <ul className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:mx-0 md:block md:space-y-0.5 md:overflow-visible">
        {ITENS.map((i) => (
          <li key={i.href} className="shrink-0">
            <Link
              href={i.href}
              aria-current={marcado(i.href) ? "page" : undefined}
              className="block whitespace-nowrap rounded-lg px-3 py-2 text-sm text-white/80 hover:bg-white/5 hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white"
            >
              {i.rotulo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function NavegacaoLiame() {
  return <ListaNavegacaoLiame atual={usePathname()} />;
}
