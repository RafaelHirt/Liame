"use client";

/**
 * Encurta ou abre o menu lateral (pacote UX: mais espaço para o processo). A escolha fica no
 * navegador (localStorage) e o script do layout raiz aplica antes de desenhar a tela.
 */
export function BotaoMenu() {
  return (
    <button
      type="button"
      onClick={() => {
        const html = document.documentElement;
        const curto = html.dataset.menu !== "curto";
        if (curto) html.dataset.menu = "curto";
        else delete html.dataset.menu;
        try {
          localStorage.setItem("liame_menu", curto ? "curto" : "aberto");
        } catch {}
      }}
      className="hidden size-10 shrink-0 place-items-center rounded-lg text-[#d7e7e3] hover:bg-[#1c4037] md:grid"
      aria-label="Encurtar ou abrir o menu"
      title="Encurtar ou abrir o menu"
      data-testid="botao-menu"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
      </svg>
    </button>
  );
}
