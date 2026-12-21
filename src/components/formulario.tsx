"use client";

import { useActionState, type ReactNode } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotao } from "@/components/ui";

export type EstadoForm = { ok?: boolean; mensagem?: string } | null;

/** Formulário ligado a uma Server Action, com mensagem de retorno e botão de envio. */
export function Formulario({ acao, rotulo, children, className = "", aoEnviar = "Salvando…" }: {
  acao: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  rotulo: string;
  children: ReactNode;
  className?: string;
  aoEnviar?: string;
}) {
  const [estado, enviar, pendente] = useActionState(acao, null);
  return (
    <form action={enviar} className={className}>
      <CampoEntidade />
      {children}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="submit" className={estiloBotao} disabled={pendente}>
          {pendente ? aoEnviar : rotulo}
        </button>
        {estado?.mensagem && (
          <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-sm text-marca" : "text-sm text-perigo"}>
            {estado.mensagem}
          </p>
        )}
      </div>
    </form>
  );
}
