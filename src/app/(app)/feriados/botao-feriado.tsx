"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario } from "@/components/ui";
import { alternarFeriado } from "./actions";

export function BotaoFeriado({ id, ativo, rotulo }: { id: string; ativo: boolean; rotulo: string }) {
  const [estado, enviar, pendente] = useActionState(alternarFeriado, null);
  return (
    <form action={enviar} className="flex items-center gap-2">
      <CampoEntidade />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="ativo" value={String(!ativo)} />
      {estado && !estado.ok && <span role="alert" className="text-xs text-perigo">{estado.mensagem}</span>}
      <button type="submit" disabled={pendente} className={estiloBotaoSecundario} aria-label={`${ativo ? "Desativar" : "Reativar"} feriado ${rotulo}`}>
        {ativo ? "Desativar" : "Reativar"}
      </button>
    </form>
  );
}
