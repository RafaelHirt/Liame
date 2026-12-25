"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Cartão do documento. "Ampliar" abre o mesmo documento num painel grande por cima da página
 * (documentos longos, como ler no SEI); "Fechar" ou Esc volta. Sem a tela cheia do navegador.
 * "Imprimir / PDF" imprime só a folha do documento.
 */
export function DocumentoAmpliavel({ cabecalho, children }: { cabecalho: ReactNode | null; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const painel = useRef<HTMLElement>(null);
  const ampliar = useRef<HTMLButtonElement>(null);
  const jaAbriu = useRef(false);
  useEffect(() => {
    if (!aberto) {
      // I1 (auditoria do PR #25): ao fechar, o foco volta ao "Ampliar".
      if (jaAbriu.current) ampliar.current?.focus();
      return;
    }
    jaAbriu.current = true;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setAberto(false);
      if (e.key !== "Tab" || !painel.current) return;
      // I1: com o painel aberto, o Tab circula só dentro dele (nada atrás do documento).
      const focaveis = Array.from(
        painel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focaveis.length === 0) return e.preventDefault();
      const primeiro = focaveis[0]!;
      const ultimo = focaveis[focaveis.length - 1]!;
      const dentro = painel.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === primeiro || !dentro)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && (document.activeElement === ultimo || !dentro)) {
        e.preventDefault();
        primeiro.focus();
      }
    };
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", tecla);
    return () => {
      document.body.style.overflow = antes;
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  // Imprime só a folha do documento; "Salvar como PDF" fica na janela de impressão do navegador.
  const imprimir = () => {
    const folha = document.getElementById("folha-documento");
    if (!folha) return;
    const area = document.createElement("div");
    area.id = "area-impressao";
    area.appendChild(folha.cloneNode(true));
    document.body.appendChild(area);
    document.body.dataset.imprimir = "documento";
    const limpar = () => {
      area.remove();
      delete document.body.dataset.imprimir;
      window.removeEventListener("afterprint", limpar);
    };
    window.addEventListener("afterprint", limpar);
    try {
      window.print();
    } catch (erro) {
      limpar(); // S2: a área temporária sai mesmo se a impressão falhar
      throw erro;
    }
  };
  const botao = "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-linha bg-cartao px-3.5 text-sm font-semibold text-tinta hover:bg-linha-2";
  return (
    <>
      {aberto && <div className="fixed inset-0 z-40 bg-[#102822]/55" onClick={() => setAberto(false)} aria-hidden="true" />}
      <section
        ref={painel}
        id="documento"
        role={aberto ? "dialog" : undefined}
        aria-modal={aberto || undefined}
        aria-label="Documento"
        data-testid={aberto ? "documento-ampliado" : undefined}
        className={
          aberto
            ? "fixed inset-3 z-50 flex flex-col overflow-hidden rounded-xl border border-linha bg-cartao shadow-2xl sm:inset-6 lg:inset-x-[6vw]"
            : "flex min-w-0 scroll-mt-4 flex-col overflow-hidden rounded-xl border border-linha bg-cartao shadow-[0_1px_2px_#142c2810] md:h-[calc(100dvh-2rem)]"
        }
      >
        {cabecalho && (
          <header className="flex items-center gap-3 border-b border-linha px-5 py-3.5">
            {cabecalho}
            <button type="button" onClick={imprimir} className={`ml-auto ${botao}`} data-testid="imprimir-documento">
              <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                <path d="M5.5 7.5v-5h9v5M5.5 14.5h-2a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-2M5.5 11.5h9v6h-9z" />
              </svg>
              Imprimir / PDF
            </button>
            {aberto ? (
              <button type="button" autoFocus onClick={() => setAberto(false)} className={botao} data-testid="fechar-documento">
                <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m5 5 10 10M15 5 5 15" /></svg>
                Fechar
              </button>
            ) : (
              <button type="button" ref={ampliar} onClick={() => setAberto(true)} className={botao} data-testid="ampliar-documento">
                <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" /></svg>
                Ampliar
              </button>
            )}
          </header>
        )}
        {children}
      </section>
    </>
  );
}
