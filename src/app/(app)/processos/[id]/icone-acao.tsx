// Ícones da barra de ações do processo (pacote D): sempre ao lado do nome escrito, como no SEI.
const TRACOS: Record<string, string> = {
  despacho: "M6 3h6l4 4v10H6zM12 3v4h4M9 11h4M11 9v4",
  enviar: "M3 10h11M10 5l5 5-5 5",
  devolver: "M17 10H6M10 5l-5 5 5 5",
  atribuir: "M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4 17c0-3 3-5 6-5s6 2 6 5",
  concluir: "M4 10l4 4 8-8",
  reabrir: "M4 10a6 6 0 1 0 2-4.5M4 3v3h3",
  responder: "M8 5 3 10l5 5M3 10h9a5 5 0 0 1 5 5",
  assumir: "M10 3v8M6 7l4 4 4-4M4 15h12",
};

export function IconeAcao({ nome }: { nome: keyof typeof TRACOS | string }) {
  const d = TRACOS[nome];
  if (!d) return null;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  );
}
