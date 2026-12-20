import { ambienteVisivel } from "@/lib/ambiente";

/** Faixa fixa do ambiente de homologação (dados fictícios), no topo de todas as telas. */
export function FaixaAmbiente() {
  if (ambienteVisivel() !== "homologacao") return null;
  return (
    <div
      role="note"
      data-testid="faixa-homologacao"
      className="nao-imprimir sticky top-0 z-50 bg-alerta px-4 py-1 text-center text-xs font-medium tracking-wide text-white"
    >
      Ambiente de homologação · dados fictícios
    </div>
  );
}
