import type { ReactNode } from "react";

/**
 * Trava os campos do formulário enquanto ele é enviado (I4 da auditoria do PR #23): o que se
 * digitasse durante o envio seria apagado pela limpeza do sucesso sem ter sido enviado. É um
 * fieldset sem caixa própria (display: contents): não muda o desenho do formulário.
 */
export function Travado({ pendente, children }: { pendente: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={pendente} className="contents" data-travado={pendente ? "sim" : undefined}>
      {children}
    </fieldset>
  );
}
