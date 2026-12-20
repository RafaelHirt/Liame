import type { CorMarcador } from "@/lib/ferramentas";

/** Paleta fixa e acessível (texto escuro sobre fundo claro, contraste AA). A cor nunca vem sozinha: sempre com o nome. */
export const ESTILO_COR: Record<CorMarcador, { selo: string; ponto: string; rotulo: string }> = {
  vermelho: { selo: "border-red-300 bg-red-50 text-red-900", ponto: "bg-red-600", rotulo: "Vermelho" },
  laranja: { selo: "border-orange-300 bg-orange-50 text-orange-900", ponto: "bg-orange-500", rotulo: "Laranja" },
  amarelo: { selo: "border-yellow-300 bg-yellow-50 text-yellow-900", ponto: "bg-yellow-400", rotulo: "Amarelo" },
  verde: { selo: "border-green-300 bg-green-50 text-green-900", ponto: "bg-green-600", rotulo: "Verde" },
  azul: { selo: "border-blue-300 bg-blue-50 text-blue-900", ponto: "bg-blue-600", rotulo: "Azul" },
  roxo: { selo: "border-purple-300 bg-purple-50 text-purple-900", ponto: "bg-purple-600", rotulo: "Roxo" },
  cinza: { selo: "border-gray-300 bg-gray-50 text-gray-900", ponto: "bg-gray-500", rotulo: "Cinza" },
};

export function SeloMarcador({ nome, cor, texto }: { nome: string; cor: CorMarcador; texto?: string | null }) {
  const e = ESTILO_COR[cor];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${e.selo}`}
      title={texto ? `${nome}: ${texto}` : nome}
      data-marcador={nome}
    >
      <span aria-hidden className={`size-2 rounded-full ${e.ponto}`} />
      {nome}
      {texto && <span className="font-normal opacity-80">· {texto}</span>}
    </span>
  );
}
