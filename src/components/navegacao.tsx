"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; rotulo: string; fase?: string };

const GRUPOS: { titulo?: string; itens: Item[] }[] = [
  { itens: [{ href: "/", rotulo: "Início" }, { href: "/demandas", rotulo: "Demandas", fase: "Fase 2" }] },
  {
    titulo: "Acompanhamento",
    itens: [
      { href: "/monitor", rotulo: "Monitor e huddle", fase: "Fase 4" },
      { href: "/diretoria", rotulo: "Painel da diretoria", fase: "Fase 4" },
    ],
  },
  {
    titulo: "Estrutura",
    itens: [
      { href: "/estrutura", rotulo: "Unidades e áreas" },
      { href: "/usuarios", rotulo: "Usuários e perfis" },
    ],
  },
];

export function Navegacao() {
  const atual = usePathname();
  return (
    <nav aria-label="Principal" className="space-y-6">
      {GRUPOS.map((g, i) => (
        <div key={i}>
          {g.titulo && <p className="mb-2 px-3 text-[11px] font-medium uppercase tracking-wider text-white/40">{g.titulo}</p>}
          <ul className="space-y-0.5">
            {g.itens.map((item) =>
              item.fase ? (
                <li key={item.href}>
                  <span
                    aria-disabled="true"
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-white/35"
                    title={`Disponível na ${item.fase}`}
                  >
                    {item.rotulo}
                    <span className="text-[10px] uppercase tracking-wide">{item.fase}</span>
                  </span>
                </li>
              ) : (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={atual === item.href ? "page" : undefined}
                    className="block rounded-lg px-3 py-2 text-white/80 hover:bg-white/5 hover:text-white aria-[current=page]:bg-white/10 aria-[current=page]:text-white"
                  >
                    {item.rotulo}
                  </Link>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
    </nav>
  );
}
