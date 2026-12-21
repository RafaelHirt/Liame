"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { redistribuirProcessos } from "./actions";

/** Admin move os processos abertos de uma área para outra (ex.: troca de diretoria), antes de desativá-la. */
export function RedistribuirProcessos({ origemId, caminho, destinos }: {
  origemId: string;
  caminho: string;
  destinos: { id: string; caminho: string }[];
}) {
  const [estado, enviar, pendente] = useActionState(redistribuirProcessos, null);
  return (
    <form action={enviar} className="flex flex-wrap items-center gap-2">
      <CampoEntidade />
      <input type="hidden" name="origem_id" value={origemId} />
      <select name="destino_id" required defaultValue="" aria-label={`Destino dos processos de ${caminho}`} className={`${estiloCampo} w-48 py-1 text-xs`}>
        <option value="" disabled>Redistribuir para…</option>
        {destinos.map((d) => <option key={d.id} value={d.id}>{d.caminho}</option>)}
      </select>
      <button type="submit" disabled={pendente} className={estiloBotaoSecundario} aria-label={`Redistribuir processos de ${caminho}`}>
        Redistribuir
      </button>
      {estado?.mensagem && (
        <span role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-xs text-marca" : "text-xs text-perigo"}>
          {estado.mensagem}
        </span>
      )}
    </form>
  );
}
