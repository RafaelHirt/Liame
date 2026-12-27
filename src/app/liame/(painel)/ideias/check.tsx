"use client";

import { type ReactNode, useActionState } from "react";
import type { EstadoForm } from "@/components/formulario";
import { marcarIdeia } from "./actions";

/** Linha da Caixa de Ideias com o check: um clique, sem confirmação; a falha aparece na própria linha. */
export function LinhaIdeia({ id, titulo, feita, children }: { id: string; titulo: string; feita: boolean; children: ReactNode }) {
  const [estado, acao, pendente] = useActionState<EstadoForm, FormData>(marcarIdeia, null);
  return (
    <li className="flex items-start gap-3 py-3">
      <form action={acao}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="implementada" value={feita ? "nao" : "sim"} />
        <button
          type="submit"
          disabled={pendente}
          aria-label={feita ? `Voltar para as ideias: ${titulo}` : `Marcar como feita: ${titulo}`}
          title={feita ? "Voltar para as ideias" : "Marcar como feita"}
          className={`mt-0.5 grid size-6 place-items-center rounded-md border text-sm disabled:opacity-60 ${feita ? "border-marca bg-marca text-white" : "border-linha bg-cartao text-transparent hover:border-marca hover:text-marca"}`}
        >
          ✓
        </button>
      </form>
      <div className="min-w-0 flex-1">
        {children}
        {estado?.mensagem && !estado.ok && (
          <p role="alert" className="mt-1 text-sm text-perigo">
            {estado.mensagem}
          </p>
        )}
      </div>
    </li>
  );
}
