"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  type Aparencia,
  aplicarAparencia,
  ESCALAS,
  guardarAparencia,
  lerAparencia,
  MODOS,
  PALETAS,
} from "@/lib/aparencia";

const EVENTO = "liame-aparencia";
const PADRAO = JSON.stringify(lerAparencia(() => null));

function observar(aviso: () => void) {
  window.addEventListener(EVENTO, aviso);
  window.addEventListener("storage", aviso);
  return () => {
    window.removeEventListener(EVENTO, aviso);
    window.removeEventListener("storage", aviso);
  };
}
const ler = () => {
  try {
    return JSON.stringify(lerAparencia((k) => localStorage.getItem(k)));
  } catch {
    return PADRAO;
  }
};

/**
 * Aparência (Figma etapa 2): modo (claro, escuro, automático), paleta (6) e escala (85% a 125%).
 * Fica no navegador; o script do layout raiz aplica antes de desenhar, sem piscar.
 */
export function BotaoTema() {
  const guardada = useSyncExternalStore(observar, ler, () => PADRAO);
  const atual = JSON.parse(guardada) as Aparencia;
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const id = useId();

  // A tela segue o que está guardado, inclusive quando a mudança vem de outra aba (I3 da
  // auditoria do PR #32): o painel e as cores nunca ficam diferentes.
  useEffect(() => {
    aplicarAparencia(JSON.parse(guardada) as Aparencia);
  }, [guardada]);

  // Automático acompanha o sistema enquanto a tela está aberta.
  useEffect(() => {
    if (atual.modo !== "auto") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const mudar = () => aplicarAparencia(atual);
    mq.addEventListener("change", mudar);
    return () => mq.removeEventListener("change", mudar);
  }, [atual.modo, atual.paleta, atual.escala]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const mudar = (parte: Partial<Aparencia>) => {
    const nova = { ...atual, ...parte };
    aplicarAparencia(nova);
    guardarAparencia(nova);
    window.dispatchEvent(new Event(EVENTO));
  };
  // Foco pelo teclado visível na opção (os botões de rádio ficam escondidos; S2 da reauditoria).
  const foco = " has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-marca";
  const opcao = "inline-flex min-h-9 items-center justify-center rounded-md px-2.5 text-sm font-semibold";

  return (
    <div ref={caixa} className="nao-imprimir relative">
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        aria-expanded={aberto}
        aria-controls={id}
        // No celular só o ícone aparece: o nome continua para leitores de tela (I1, PR #32).
        aria-label="Aparência"
        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-tinta-2 hover:bg-linha-2"
        data-testid="botao-tema"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" />
        </svg>
        <span className="hidden sm:inline">Aparência</span>
      </button>
      {aberto && (
        <div
          id={id}
          role="dialog"
          aria-label="Aparência"
          // No celular o painel ocupa a largura da tela (com margem) e rola por dentro; do sm em diante,
          // abre sob o botão. Sempre cabe na janela, mesmo com a escala em 125% (I2, PR #32).
          className="fixed inset-x-2 top-16 z-30 max-h-[calc(100dvh-5rem)] space-y-4 overflow-y-auto rounded-xl border border-linha bg-cartao p-4 shadow-lg sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-72 sm:max-w-[calc(100vw-1rem)]"
        >
          <fieldset>
            <legend className="mb-1.5 text-xs font-bold uppercase tracking-wider text-apagado">Modo</legend>
            {/* As colunas se ajustam à largura (no celular com 125%, quebram em vez de sobrepor). */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-1 rounded-lg bg-linha-2 p-1">
              {MODOS.map((m) => (
                <label key={m.id} className={`${opcao} min-w-0 cursor-pointer text-center has-checked:bg-cartao has-checked:text-marca-escura has-checked:shadow-sm${foco}`}>
                  <input type="radio" name="modo" value={m.id} checked={atual.modo === m.id} onChange={() => mudar({ modo: m.id })} className="sr-only" />
                  {m.rotulo}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-xs font-bold uppercase tracking-wider text-apagado">Paleta</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-1.5">
              {PALETAS.map((p) => (
                <label
                  key={p.id}
                  className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-linha px-2 py-1.5 text-xs font-semibold has-checked:border-marca has-checked:ring-1 has-checked:ring-marca${foco}`}
                >
                  <input type="radio" name="paleta" value={p.id} checked={atual.paleta === p.id} onChange={() => mudar({ paleta: p.id })} className="sr-only" />
                  <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-linha" style={{ background: p.amostra }} />
                  <span className="min-w-0 break-words">{p.rotulo}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-apagado">Escala</span>
            <select
              value={atual.escala}
              onChange={(e) => mudar({ escala: e.target.value as Aparencia["escala"] })}
              aria-label="Escala"
              className="min-h-9 rounded-md border border-linha bg-cartao px-2 text-sm"
            >
              {ESCALAS.map((e) => (
                <option key={e} value={e}>
                  {e}%
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-apagado">Muda só a sua tela, neste navegador. Documentos não mudam.</p>
        </div>
      )}
    </div>
  );
}
