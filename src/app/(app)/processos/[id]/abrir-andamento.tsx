"use client";

/** "Consultar andamento" na árvore: abre o andamento (fechado por padrão) e rola até ele. */
export function AbrirAndamento() {
  return (
    <a
      href="#andamento"
      onClick={() => {
        const d = document.getElementById("andamento");
        if (d instanceof HTMLDetailsElement) d.open = true;
      }}
      className="mt-1 flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-marca-escura hover:bg-linha-2"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="9" cy="9" r="5.5" />
        <path d="m13.5 13.5 4 4" />
      </svg>
      Consultar andamento
    </a>
  );
}
