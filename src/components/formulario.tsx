"use client";

import { type ReactNode } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotao } from "@/components/ui";
import { useEnvio } from "@/components/use-envio";
import { Travado } from "@/components/travado";

export type EstadoForm = { ok?: boolean; mensagem?: string } | null;

/** Formulário ligado a uma Server Action, com mensagem de retorno e botão de envio. */
export function Formulario({ acao, rotulo, children, className = "", aoEnviar = "Salvando…" }: {
  acao: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  rotulo: string;
  children: ReactNode;
  className?: string;
  aoEnviar?: string;
}) {
  // Erro não apaga o que foi digitado (U15); dando certo, o formulário é limpo como antes.
  const { estado, pendente, aoEnviar: submeter, ref } = useEnvio(acao);
  return (
    // method="post": se a pessoa enviar antes de o JavaScript carregar, o navegador não põe os
    // campos (e-mail, senha) no endereço, como faria no GET padrão (auditoria do PR #23, B1).
    <form ref={ref} onSubmit={submeter} method="post" className={className}>
      <CampoEntidade />
      <Travado pendente={pendente}>{children}</Travado>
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
