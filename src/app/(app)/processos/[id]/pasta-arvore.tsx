"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Pasta da árvore (`<details>` nativo). A cada navegação (`selecionado` muda), volta à regra:
 * aberta se é a mais recente ou a do documento aberto, mesmo que a pessoa a tenha fechado à mão
 * (I1 da 1ª auditoria do PR #24). Sem remontar os elementos, para o foco do teclado ficar no
 * item que abriu (S2 da 2ª auditoria).
 */
export function PastaArvore({ aberta, selecionado, romano, resumo, children }: { aberta: boolean; selecionado: string; romano: string; resumo: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.open = aberta;
  }, [aberta, selecionado]);
  return (
    <details ref={ref} open={aberta} className="group" data-pasta={romano}>
      {resumo}
      {children}
    </details>
  );
}
