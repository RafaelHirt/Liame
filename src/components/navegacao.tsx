"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; rotulo: string; emBreve?: boolean };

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
export function ListaNavegacao({ atual, soEstrutura = false }: { atual: string; soEstrutura?: boolean }) {
  // Entidade em implantação (Fase 2.5a): só a estrutura, até a ativação.
  const grupos = soEstrutura ? GRUPOS.filter((g) => g.titulo === "Estrutura") : GRUPOS;
  return (
    <nav aria-label="Principal" className="space-y-6">
      {grupos.map((g, i) => (
        <div key={i}>
          {g.titulo && <p className="mb-2 px-3 text-[11px] font-medium uppercase tracking-wider text-white/40">{g.titulo}</p>}
          <ul className="space-y-0.5">
            {g.itens.map((item) =>
              item.emBreve ? (
                <li key={item.href}>
                  <span
                    aria-disabled="true"
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-white/35"
                    title="Ainda não disponível"
                  >
                    {item.rotulo}
                    <span className="text-[10px] uppercase tracking-wide">Em breve</span>
                  </span>
                </li>
              ) : (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={
                      atual === item.href || (item.href === "/processos" && /^\/processos\/(?!novo$)/.test(atual)) ? "page" : undefined
                    }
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

export function Navegacao({ soEstrutura = false }: { soEstrutura?: boolean }) {
  return <ListaNavegacao atual={usePathname()} soEstrutura={soEstrutura} />;
}
