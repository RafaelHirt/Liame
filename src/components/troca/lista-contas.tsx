"use client";

import { useActionState, useState } from "react";
import { entrarComo } from "@/app/troca/actions";
import { estiloCampo } from "@/components/ui";
import { type ContaDeTeste, filtrarContas } from "@/lib/troca";

/**
 * Contas de teste que se pode assumir (homologação): um clique por conta, sem confirmação. As
 * usadas por último vêm primeiro (ordem do banco); com muitas contas, aparece a busca.
 */
export function ListaContas({ contas }: { contas: ContaDeTeste[] }) {
  const [termo, setTermo] = useState("");
  const [estado, enviar, pendente] = useActionState(entrarComo, null);
  const lista = filtrarContas(contas, termo);
  if (contas.length === 0) return <p className="text-sm text-apagado">Nenhuma conta de teste disponível. Marque as contas na página da entidade.</p>;
  return (
    <div className="space-y-3">
      {contas.length > 6 && (
        <input
          type="search"
          value={termo}
          onChange={(e) => setTermo(e.target.value)}
          aria-label="Buscar conta de teste"
          placeholder="Buscar por nome, entidade ou caixa"
          className={estiloCampo}
        />
      )}
      <form action={enviar}>
        <ul className="divide-y divide-linha-2 rounded-lg border border-linha bg-cartao" data-testid="contas-de-teste">
          {lista.map((c) => (
            <li key={c.user_id}>
              <button
                type="submit"
                name="conta"
                value={c.user_id}
                disabled={pendente || c.atual}
                aria-label={c.atual ? `${c.nome ?? "Conta"} (em uso)` : `Entrar como ${c.nome ?? "conta de teste"}`}
                className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-left text-sm hover:bg-papel disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="font-medium">
                  {c.nome ?? "Conta de teste"}
                  {c.atual && <span className="ml-2 text-xs font-normal text-marca">em uso</span>}
                </span>
                <span className="font-mono text-xs text-apagado">
                  {c.entidade} · {c.caixas.join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </form>
      {lista.length === 0 && <p className="text-sm text-apagado">Nenhuma conta encontrada.</p>}
      {pendente && <p className="text-sm text-apagado" role="status">Trocando…</p>}
      {estado?.mensagem && (
        <p role="alert" className="text-sm text-perigo">
          {estado.mensagem}
        </p>
      )}
    </div>
  );
}
