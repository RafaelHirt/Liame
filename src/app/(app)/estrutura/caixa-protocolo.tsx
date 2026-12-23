"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { definirCaixaProtocolo } from "./actions";

/**
 * Caixa do protocolo central (entrada simulada): onde caem as mensagens dos órgãos. Uma caixa do
 * Corporativo; vazia, a Diretoria Executiva. Sem etapa nem confirmação; a troca entra no registro.
 */
export function SeletorCaixaProtocolo({ atual, opcoes }: {
  atual: string | null;
  opcoes: { id: string; caminho: string; nome: string; inativa?: boolean }[];
}) {
  const [estado, enviar, pendente] = useActionState(definirCaixaProtocolo, null);
  return (
    <form action={enviar} className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="caixa-protocolo">
      <CampoEntidade />
      <label htmlFor="caixa-protocolo" className="text-apagado">
        Protocolo: recebe o que os órgãos enviam
      </label>
      <select id="caixa-protocolo" name="area_id" defaultValue={atual ?? ""} key={atual ?? ""} className={`${estiloCampo} max-w-xs py-1.5`}>
        <option value="">Diretoria Executiva (padrão)</option>
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.inativa ? `${o.caminho} · ${o.nome} — desativada` : `${o.caminho} · ${o.nome}`}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pendente} className={estiloBotaoSecundario}>
        {pendente ? "Salvando…" : "Salvar"}
      </button>
      {estado?.mensagem && (
        <span role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-xs text-marca" : "text-xs text-perigo"}>
          {estado.mensagem}
        </span>
      )}
    </form>
  );
}
