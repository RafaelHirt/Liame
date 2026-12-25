"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePerfilDaTela } from "@/components/perfil-da-tela";
import { useEffect, useState } from "react";
import { contarNovas } from "@/app/(app)/entrada/actions";
import { type EntradaDoMenu, itemEntrada, perfilQueConta } from "@/lib/entrada";

export type { EntradaDoMenu };

type Item = { href: string; rotulo: string; emBreve?: boolean; contador?: number };

const GRUPOS: { titulo?: string; itens: Item[] }[] = [
  {
    itens: [
      { href: "/", rotulo: "Início" },
      { href: "/processos", rotulo: "Controle de Processos" },
      { href: "/processos/novo", rotulo: "Iniciar processo" },
      { href: "/retornos", rotulo: "Retorno programado" },
      { href: "/acompanhamento", rotulo: "Acompanhamento especial" },
      { href: "/pesquisa", rotulo: "Pesquisa" },
    ],
  },
  {
    titulo: "Ferramentas da área",
    itens: [
      { href: "/modelos", rotulo: "Modelos de documento" },
      { href: "/marcadores", rotulo: "Marcadores" },
    ],
  },
  {
    titulo: "Acompanhamento",
    itens: [
      { href: "/caixas", rotulo: "Caixas sem usuários habilitados" },
      { href: "/monitor", rotulo: "Monitor e huddle", emBreve: true },
      { href: "/diretoria", rotulo: "Painel da diretoria", emBreve: true },
    ],
  },
  {
    titulo: "Estrutura",
    itens: [
      { href: "/estrutura", rotulo: "Unidades e áreas" },
      { href: "/usuarios", rotulo: "Usuários e perfis" },
      { href: "/feriados", rotulo: "Feriados" },
    ],
  },
];

/** Menu com o item atual marcado. Sem pathname (pré-renderização), nenhum item fica marcado. */
export function ListaNavegacao({ atual, soEstrutura = false, entrada = null, perfilDaTela = null, novas = null }: {
  atual: string;
  soEstrutura?: boolean;
  entrada?: EntradaDoMenu;
  perfilDaTela?: string | null;
  novas?: number | null;
}) {
  // Entidade em implantação (Fase 2.5a): só a estrutura, até a ativação.
  const base = soEstrutura ? GRUPOS.filter((g) => g.titulo === "Estrutura") : GRUPOS;
  const item: Item | null = soEstrutura ? null : itemEntrada(entrada, perfilDaTela, novas);
  const grupos = item ? base.map((g, i) => (i === 0 ? { ...g, itens: [g.itens[0]!, item, ...g.itens.slice(1)] } : g)) : base;
  return (
    <nav aria-label="Principal" className="space-y-6">
      {grupos.map((g, i) => (
        <div key={i}>
          {g.titulo && <p className="mb-2 px-2.5 text-xs font-bold tracking-[.14em] uppercase text-[#b5d0c8]">{g.titulo}</p>}
          <ul className="grid gap-1">
            {g.itens.map((item) =>
              item.emBreve ? (
                <li key={item.href}>
                  <span
                    aria-disabled="true"
                    className="flex min-h-11 items-center justify-between rounded-lg px-2.5 text-sm font-semibold text-white/35"
                    title="Ainda não disponível"
                  >
                    {item.rotulo}
                    <span className="text-[10px] uppercase tracking-wide">Em breve</span>
                  </span>
                </li>
              ) : (
                <li key={item.rotulo}>
                  <Link
                    href={item.href}
                    aria-current={
                      atual === item.href.split("?")[0] || (item.href === "/processos" && /^\/processos\/(?!novo$)/.test(atual)) ? "page" : undefined
                    }
                    className="flex min-h-11 items-center justify-between rounded-lg px-2.5 text-sm font-semibold text-[#d7e7e3] hover:bg-[#1c4037] aria-[current=page]:bg-[#20574b] aria-[current=page]:text-white"
                  >
                    {item.rotulo}
                    {!!item.contador && (
                      <span className="rounded-full bg-white/15 px-2 text-[11px] font-semibold" aria-label={`${item.contador} novas`}>
                        {item.contador}
                      </span>
                    )}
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

export function Navegacao({ soEstrutura = false, entrada = null }: { soEstrutura?: boolean; entrada?: EntradaDoMenu }) {
  const atual = usePathname();
  const perfilDaTela = usePerfilDaTela();
  const quem = soEstrutura ? null : perfilQueConta(entrada, perfilDaTela);
  const [novas, setNovas] = useState<{ perfil: string; n: number | null } | null>(null);
  // Recontado ao trocar de tela ou de perfil; só pelo perfil da tela que confere.
  useEffect(() => {
    if (!quem) return;
    let vale = true;
    contarNovas(quem).then(
      (n) => vale && setNovas({ perfil: quem, n }),
      () => vale && setNovas({ perfil: quem, n: null }),
    );
    return () => {
      vale = false;
    };
  }, [quem, atual]);
  return (
    <ListaNavegacao
      atual={atual}
      soEstrutura={soEstrutura}
      entrada={entrada}
      perfilDaTela={perfilDaTela}
      novas={quem && novas?.perfil === quem ? novas.n : null}
    />
  );
}
