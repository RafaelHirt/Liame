"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { definirCaixaMaxima } from "./actions";

/**
 * "Caixa máxima: recebe quando a diretoria está sem usuários habilitados" (seção 9 do plano). Opcional: vem com a
 * Diretoria Executiva. Sem etapa nem confirmação; a troca entra no registro de alterações.
 */
export function SeletorCaixaMaxima({ unidadeId, atual, opcoes, rotulo }: {
  unidadeId: string | null;
  /** Caixa escolhida (nula = Diretoria Executiva, o padrão). */
  atual: string | null;
  /** inativa: a caixa configurada foi desativada (continua visível, marcada, até ser trocada). */
  opcoes: { id: string; caminho: string; nome: string; inativa?: boolean }[];
  rotulo: string;
}) {
  const [estado, enviar, pendente] = useActionState(definirCaixaMaxima, null);
  return (
    <form action={enviar} className="mt-4 flex flex-wrap items-center gap-2 text-sm" data-testid={`caixa-maxima-${rotulo}`}>
      <CampoEntidade />
      <input type="hidden" name="unidade_id" value={unidadeId ?? ""} />
      <label htmlFor={`cm-${rotulo}`} className="text-apagado">
        Caixa máxima: recebe quando a diretoria está sem usuários habilitados
      </label>
      <select
        id={`cm-${rotulo}`}
        name="area_id"
        defaultValue={atual ?? ""}
        key={atual ?? ""}
        className={`${estiloCampo} max-w-xs py-1.5`}
        aria-label={`Caixa máxima de ${rotulo}`}
      >
        <option value="">Diretoria Executiva (padrão)</option>
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.inativa ? `${o.caminho} · ${o.nome} — desativada · sem recebimento` : `${o.caminho} · ${o.nome}`}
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
