"use client";

import { useState } from "react";
import { estiloBotaoSecundario } from "@/components/ui";

/**
 * U4 do plano de melhorias: copia o endereço do processo, sem a área de quem copiou (?como=).
 * Quem recebe o link só abre o processo se tiver acesso a ele (a regra continua no banco).
 */
export function CopiarLink({ processoId }: { processoId: string }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);
  return (
    <button
      type="button"
      className={estiloBotaoSecundario}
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
      {copiado === true ? "Link copiado ✓" : copiado === false ? "Não foi possível copiar" : "Copiar link"}
    </button>
  );
}
