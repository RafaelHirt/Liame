"use client";

import { useActionState, useState } from "react";
import { estiloBotao, estiloCampo } from "@/components/ui";
import { lerOrganogramaColado } from "@/lib/organograma-ente";
import { importarOrganogramaEnte } from "./actions";

/** Colar o organograma e conferir a prévia (quem fica abaixo de quem) antes de importar. */
export function ColarOrganograma({ enteId }: { enteId: string }) {
  const [texto, setTexto] = useState("");
  const [estado, enviar, pendente] = useActionState(importarOrganogramaEnte, null);
  const { setores, erros } = lerOrganogramaColado(texto);
  return (
    <form action={enviar} className="space-y-3" data-testid="colar-organograma">
      <input type="hidden" name="ente_id" value={enteId} />
      <label className="block">
        <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-apagado">Cole o organograma</span>
        <textarea
          name="texto"
          rows={8}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={"GAB - Gabinete\n  SUPLAN - Superintendência de Planejamento\n    COFIN - Coordenação de Finanças"}
          className={`${estiloCampo} font-mono text-[13px]`}
        />
      </label>
      <p className="text-xs text-apagado">Uma linha por setor, “SIGLA - Nome”. O recuo diz quem fica abaixo de quem.</p>
      {texto.trim() && (
        <div className="rounded-lg border border-linha p-3 text-sm" aria-live="polite">
          {erros.length ? (
            <ul className="space-y-1 text-perigo">
              {erros.slice(0, 5).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : (
            <>
              <p className="mb-2 font-semibold">Prévia · {setores.length} setores</p>
              <ul className="max-h-64 space-y-0.5 overflow-y-auto">
                {setores.map((s) => (
                  <li key={s.sigla} style={{ paddingLeft: `${s.nivel * 1.25}rem` }}>
                    <span className="font-mono text-xs">{s.sigla}</span> · {s.nome}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <button type="submit" className={estiloBotao} disabled={pendente || !setores.length || erros.length > 0}>
        {pendente ? "Importando…" : "Importar setores"}
      </button>
      {estado?.mensagem && (
        <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-sm text-marca" : "text-sm text-perigo"}>
          {estado.mensagem}
        </p>
      )}
    </form>
  );
}
