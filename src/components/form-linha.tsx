"use client";

import { Fragment, type ReactNode } from "react";
import type { EstadoForm } from "@/components/formulario";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario } from "@/components/ui";
import { useEnvio } from "@/components/use-envio";
import { Travado } from "@/components/travado";

/**
 * Formulário compacto de uma linha (editar área, ativar/desativar): campos ocultos, campos
 * visíveis e o botão; a mensagem do banco aparece ao lado. `chave` remonta só os campos quando os
 * dados mudam (nada de um registro passa para outro), sem apagar a mensagem ("Salvo.") do envio.
 */
export function FormLinha({
  acao,
  ocultos,
  rotulo,
  rotuloAcessivel,
  chave,
  children,
  className = "",
}: {
  acao: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  ocultos: Record<string, string>;
  rotulo: string;
  rotuloAcessivel?: string;
  chave?: string;
  children?: ReactNode;
  className?: string;
}) {
  const { estado, pendente, aoEnviar, ref } = useEnvio(acao);
  return (
    <form ref={ref} onSubmit={aoEnviar} className={`flex flex-wrap items-center gap-2 ${className}`}>
      <CampoEntidade />
      {Object.entries(ocultos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Travado pendente={pendente}>
        <Fragment key={chave}>{children}</Fragment>
      </Travado>
      <button type="submit" disabled={pendente} className={estiloBotaoSecundario} aria-label={rotuloAcessivel}>
        {pendente ? "…" : rotulo}
      </button>
      {estado?.mensagem && (
        <span role={estado.ok ? "status" : "alert"} className={`text-xs ${estado.ok ? "text-marca" : "text-perigo"}`}>
          {estado.mensagem}
        </span>
      )}
    </form>
  );
}
