"use client";

import { useActionState } from "react";
import { marcarNaoProcesso } from "@/app/(app)/entrada/actions";
import { estiloBotaoSecundario } from "@/components/ui";
import { MOTIVOS } from "@/lib/entrada";

/** "Não é processo ▾": as opções no próprio botão; um clique encerra (I5 da auditoria do PR #18). */
export function NaoProcesso({ perfilId, mensagemId }: { perfilId: string; mensagemId: string }) {
  const [estado, enviar, pendente] = useActionState(marcarNaoProcesso, null);
  return (
    <div>
      <details className="relative">
        <summary className={`${estiloBotaoSecundario} cursor-pointer list-none`}>Não é processo ▾</summary>
        <form action={enviar} className="absolute z-10 mt-1 w-64 rounded-lg border border-linha bg-cartao p-1 shadow-lg">
          <input type="hidden" name="perfil_id" value={perfilId} />
          <input type="hidden" name="mensagem_id" value={mensagemId} />
          {MOTIVOS.map(([valor, texto]) => (
            <button
              key={valor}
              type="submit"
              name="motivo"
              value={valor}
              disabled={pendente}
              className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-linha-2"
            >
              {texto}
            </button>
          ))}
        </form>
      </details>
      {estado?.mensagem && (
        <p role={estado.ok ? "status" : "alert"} className={`mt-2 text-sm ${estado.ok ? "text-marca" : "text-perigo"}`}>
          {estado.mensagem}
        </p>
      )}
    </div>
  );
}
