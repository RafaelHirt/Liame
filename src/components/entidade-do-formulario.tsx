"use client";

import { createContext, type ReactNode, useContext } from "react";

/**
 * Entidade em que a tela foi aberta (auditoria do PR #9, duas abas). A página que tem formulários
 * dependentes da entidade envolve o conteúdo com <EntidadeDoFormulario id={sessao.entidade.id}>;
 * cada formulário leva o campo oculto `_entidade`, e o servidor recusa a gravação se a entidade em
 * uso mudou (ex.: troca de entidade em outra aba, que muda o cookie do navegador inteiro).
 */
const Contexto = createContext<string | null>(null);

export function EntidadeDoFormulario({ id, children }: { id: string; children: ReactNode }) {
  return <Contexto.Provider value={id}>{children}</Contexto.Provider>;
}

/** Campo oculto com a entidade da tela (nada fora de uma tela com entidade). */
export function CampoEntidade() {
  const id = useContext(Contexto);
  return id ? <input type="hidden" name="_entidade" value={id} /> : null;
}
