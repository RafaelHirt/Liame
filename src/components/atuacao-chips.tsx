"use client";

import { useTrocarDeArea } from "@/components/trocar-area";

export type ItemAtuacao = { id: string; caminho: string; papel: string; consulta: boolean; href: string };

/** Chips do seletor de atuação: links comuns, mas a troca passa pela mesma confirmação do menu. */
export function ChipsAtuacao({ itens, atual, rotulo }: { itens: ItemAtuacao[]; atual: string | null; rotulo: string }) {
  const trocarDeArea = useTrocarDeArea();
  return (
    <nav aria-label={rotulo} className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-apagado">{rotulo}</span>
      {itens.map((p) => (
        <a
          key={p.id}
          href={p.href}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            if (p.id !== atual) trocarDeArea(p.href);
          }}
          aria-current={p.id === atual ? "true" : undefined}
          className="rounded-full border border-linha px-3 py-1 font-mono text-xs aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-sobre-forte"
          title={p.papel}
          data-perfil-chip={p.id}
        >
          {p.caminho}
          {p.consulta && <span className="ml-1 font-sans opacity-70">({p.papel})</span>}
        </a>
      ))}
    </nav>
  );
}
