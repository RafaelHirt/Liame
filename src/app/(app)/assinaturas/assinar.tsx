"use client";

import { useState } from "react";
import { assinarMinuta } from "@/app/(app)/processos/[id]/documentos-actions";

/** Assinar com a senha (P4): a senha vai só para conferir e não fica guardada. */
export function AssinarAqui({ perfilId, rascunhoId, versao }: { perfilId: string; rascunhoId: string; versao: number }) {
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState("");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  if (!aberto) {
    return (
      <div className="flex items-center gap-3">
        {aviso && <span role="status" className={`text-sm ${aviso.ok ? "text-marca" : "text-perigo"}`}>{aviso.texto}</span>}
        <button type="button" onClick={() => setAberto(true)} className="rounded-lg bg-marca px-4 py-2 text-sm font-semibold text-sobre-forte hover:bg-marca-escura">
          Assinar
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setOcupado(true);
        const r = await assinarMinuta({ perfil_id: perfilId, rascunho_id: rascunhoId, versao, senha });
        setOcupado(false);
        setSenha("");
        setAviso({ ok: r.ok, texto: r.mensagem ?? "" });
        if (r.ok) setAberto(false);
      }}
    >
      <label className="text-sm">
        <span className="sr-only">Sua senha</span>
        <input type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Sua senha" className="rounded-md border border-linha px-2.5 py-1.5" autoFocus />
      </label>
      <button type="submit" disabled={ocupado} className="rounded-lg bg-marca px-4 py-2 text-sm font-semibold text-sobre-forte disabled:opacity-60">
        {ocupado ? "Assinando…" : "Confirmar assinatura"}
      </button>
      <button type="button" onClick={() => setAberto(false)} className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-linha-2">
        Cancelar
      </button>
      {aviso && !aviso.ok && <span role="alert" className="w-full text-sm text-perigo">{aviso.texto}</span>}
    </form>
  );
}
