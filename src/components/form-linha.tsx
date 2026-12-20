"use client";

import { useActionState, type ReactNode } from "react";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotaoSecundario } from "@/components/ui";

/**
 * Formulário compacto de uma linha (editar área, ativar/desativar): campos ocultos, campos
 * visíveis e o botão; a mensagem do banco aparece ao lado. `chave` remonta os campos quando os
 * dados mudam (nada de um registro passa para outro).
 */
export function FormLinha({
  acao,
  ocultos,
  rotulo,
  rotuloAcessivel,
  children,
  className = "",
}: {
  acao: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  ocultos: Record<string, string>;
  rotulo: string;
  rotuloAcessivel?: string;
  children?: ReactNode;
  className?: string;
}) {
  const [estado, enviar, pendente] = useActionState(acao, null);
  return (
    <form action={enviar} className={`flex flex-wrap items-center gap-2 ${className}`}>
      {Object.entries(ocultos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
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
