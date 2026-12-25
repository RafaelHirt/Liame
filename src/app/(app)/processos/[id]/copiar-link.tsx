"use client";

import { useState } from "react";

/**
 * U4 do plano de melhorias: copia o endereço do processo, sem a área de quem copiou (?como=).
 * Quem recebe o link só abre o processo se tiver acesso a ele (a regra continua no banco).
 */
export function CopiarLink({ processoId }: { processoId: string }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-linha bg-cartao px-3.5 text-sm font-semibold text-tinta hover:bg-linha-2"
      data-testid="copiar-link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(`${window.location.origin}/processos/${processoId}`);
          setCopiado(true);
        } catch {
          setCopiado(false);
        }
        setTimeout(() => setCopiado(null), 2500);
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.8-.8" />
      </svg>
      {copiado === true ? "Link copiado ✓" : copiado === false ? "Não foi possível copiar" : "Copiar link"}
    </button>
  );
}
