"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario } from "@/components/ui";
import { alternarAtivo } from "./actions";

/** Ativa/desativa um item da estrutura e mostra o motivo quando o banco recusa. */
export function BotaoAtivo({ tabela, id, ativo, rotulo }: { tabela: string; id: string; ativo: boolean; rotulo: string }) {
  const [estado, enviar, pendente] = useActionState(alternarAtivo, null);
  return (
    <form action={enviar} className="flex flex-wrap items-center justify-end gap-2">
      <CampoEntidade />
      <input type="hidden" name="tabela" value={tabela} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="ativo" value={String(!ativo)} />
      {estado?.mensagem && !estado.ok && (
        <span role="alert" className="text-xs text-perigo">
          {estado.mensagem}
        </span>
      )}
      <button
        type="submit"
        disabled={pendente}
        className={estiloBotaoSecundario}
        aria-label={`${ativo ? "Desativar" : "Reativar"} ${rotulo}`}
      >
        {ativo ? "Desativar" : "Reativar"}
      </button>
    </form>
  );
}
