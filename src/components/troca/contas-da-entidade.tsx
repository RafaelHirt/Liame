"use client";

import { useActionState } from "react";
import { marcarContaDeTeste } from "@/app/liame/(painel)/actions";
import type { ContaDaEntidade } from "@/lib/troca";

/** Homologação: quais contas .liame.test da entidade a equipe pode assumir. Um clique por conta. */
export function ContasDaEntidade({ entidadeId, contas }: { entidadeId: string; contas: ContaDaEntidade[] }) {
  const [estado, enviar, pendente] = useActionState(marcarContaDeTeste, null);
  if (contas.length === 0) return <p className="text-sm text-apagado">Nenhuma pessoa da entidade com e-mail .liame.test.</p>;
  return (
    <form action={enviar} className="space-y-2">
      <input type="hidden" name="entidade_id" value={entidadeId} />
      <ul className="space-y-2" data-testid="contas-da-entidade">
        {contas.map((c) => (
          <li key={c.user_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0">
              <span className="block">{c.nome}</span>
              <span className="block truncate font-mono text-xs text-apagado">{c.email}</span>
            </span>
            {c.outra_entidade && !c.marcada ? (
              <span className="text-xs text-apagado">tem perfil em outra entidade</span>
            ) : (
              <button
                type="submit"
                name="conta"
                value={`${c.user_id}|${c.marcada ? "0" : "1"}`}
                disabled={pendente}
                aria-pressed={c.marcada}
                aria-label={`Conta de teste: ${c.nome}`}
                className={c.marcada ? "rounded-lg bg-marca px-2.5 py-1 text-xs font-medium text-sobre-forte" : "rounded-lg border border-linha px-2.5 py-1 text-xs hover:bg-papel"}
              >
                {c.marcada ? "Conta de teste ✓" : "Usar nos testes"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {estado?.mensagem && (
        <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-sm text-marca" : "text-sm text-perigo"}>
          {estado.mensagem}
        </p>
      )}
    </form>
  );
}
