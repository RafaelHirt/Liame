"use client";

import { useSyncExternalStore } from "react";

function observar(aviso: () => void) {
  const o = new MutationObserver(aviso);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
  return () => o.disconnect();
}

/**
 * Modo claro/escuro (Pacote Cliente, item 1.9). A escolha fica no navegador (localStorage) e o
 * script do layout raiz aplica antes de desenhar a tela, sem piscar.
 */
export function BotaoTema() {
  const escuro = useSyncExternalStore(observar, () => document.documentElement.dataset.tema === "escuro", () => false);
  return (
    <button
      type="button"
      onClick={() => {
        const html = document.documentElement;
        const novo = html.dataset.tema !== "escuro";
        if (novo) html.dataset.tema = "escuro";
        else delete html.dataset.tema;
        try {
          localStorage.setItem("liame_tema", novo ? "escuro" : "claro");
        } catch {}
      }}
      aria-pressed={escuro}
      aria-label="Modo escuro"
      className="nao-imprimir inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-tinta-2 hover:bg-linha-2"
      data-testid="botao-tema"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {escuro ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19" />
          </>
        ) : (
          <path d="M20 15A9 9 0 1 1 9 4a8 8 0 0 0 11 11Z" />
        )}
      </svg>
      <span className="hidden sm:inline" aria-hidden="true">
        {escuro ? "Modo claro" : "Modo escuro"}
      </span>
    </button>
  );
}
