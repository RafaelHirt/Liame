"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario } from "@/components/ui";
import { marcarDiretoria } from "./actions";

export function BotaoDiretoria({ id, rotulo }: { id: string; rotulo: string }) {
  const [estado, enviar, pendente] = useActionState(marcarDiretoria, null);
  return (
    <form action={enviar} className="flex flex-wrap items-center justify-end gap-2">
      <CampoEntidade />
      <input type="hidden" name="id" value={id} />
      {estado?.mensagem && !estado.ok && (
        <span role="alert" className="text-xs text-perigo">
          {estado.mensagem}
        </span>
      )}
      <button type="submit" disabled={pendente} className={estiloBotaoSecundario} aria-label={`Marcar ${rotulo} como diretoria`}>
        Tornar diretoria
      </button>
    </form>
  );
}
