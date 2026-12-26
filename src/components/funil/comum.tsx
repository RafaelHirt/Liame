"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { Resultado } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { estiloBotaoSecundario } from "@/components/ui";

// Peças comuns do funil: aviso no rodapé (com "Desfazer"), janela modal e execução de ações.

export const rotuloCampo = "flex flex-col gap-1.5 text-[13px] font-medium text-tinta-2";
export const campo =
  "w-full rounded-[10px] border border-linha bg-cartao px-3 py-2.5 text-[15px] text-tinta placeholder:text-apagado/70 focus:border-marca focus:outline-none disabled:bg-papel disabled:text-apagado";
export const botaoPrimario =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-marca px-4 py-2.5 text-sm font-semibold text-sobre-forte hover:bg-marca-escura disabled:opacity-50";
export const botaoSecundario =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-linha bg-cartao px-4 py-2.5 text-sm font-semibold text-tinta hover:bg-papel disabled:opacity-50";
export const botaoMini =
  "inline-flex min-h-[34px] items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-linha bg-cartao px-2.5 py-1.5 text-[13px] font-semibold text-tinta hover:bg-papel disabled:opacity-50";
export const botaoMiniPerigo =
  "inline-flex min-h-[34px] items-center justify-center whitespace-nowrap rounded-lg border border-perigo/30 bg-cartao px-2.5 py-1.5 text-[13px] font-semibold text-perigo hover:bg-perigo-suave disabled:opacity-50";
export const cartao = "rounded-[14px] border border-linha bg-cartao";
export const dica = "text-[13px] leading-relaxed text-apagado";
export const chip = "inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold";

type Aviso = { id: number; texto: string; erro: boolean; desfazer?: () => Promise<Resultado> };
type Avisar = (texto: string, opcoes?: { erro?: boolean; desfazer?: () => Promise<Resultado> }) => void;

const ContextoAviso = createContext<Avisar>(() => {});

/** Aviso no rodapé da tela: confirma o que foi gravado e oferece "Desfazer" quando cabe. */
export function ProvedorAviso({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [pendente, iniciar] = useTransition();
  const seq = useRef(0);
  const avisar = useCallback<Avisar>((texto, opcoes) => {
    seq.current += 1;
    setAviso({ id: seq.current, texto, erro: Boolean(opcoes?.erro), desfazer: opcoes?.desfazer });
  }, []);

  useEffect(() => {
    if (!aviso || aviso.erro) return;
    const t = setTimeout(() => setAviso((a) => (a?.id === aviso.id ? null : a)), aviso.desfazer ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [aviso]);

  return (
    <ContextoAviso.Provider value={avisar}>
      {children}
      {aviso && (
        <div
          role={aviso.erro ? "alert" : "status"}
          data-testid="aviso-funil"
          className={`fixed bottom-5 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-3 text-sm shadow-lg ${
            aviso.erro ? "bg-perigo text-sobre-forte" : "bg-tinta text-sobre-forte"
          }`}
        >
          <span>{aviso.texto}</span>
          {aviso.desfazer && (
            <button
              type="button"
              disabled={pendente}
              className="rounded-md bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25"
              onClick={() => {
                const desfazer = aviso.desfazer!;
                iniciar(async () => {
                  const r = await desfazer();
                  setAviso(r.ok ? { id: ++seq.current, texto: "Desfeito.", erro: false } : { id: ++seq.current, texto: r.mensagem, erro: true });
                });
              }}
            >
              Desfazer
            </button>
          )}
          <button type="button" aria-label="Fechar aviso" className="px-1 text-sobre-forte/70 hover:text-sobre-forte" onClick={() => setAviso(null)}>
            ×
          </button>
        </div>
      )}
    </ContextoAviso.Provider>
  );
}

export const useAvisar = () => useContext(ContextoAviso);

/**
 * Executa uma ação do servidor: mostra o resultado no aviso e devolve se deu certo. Enquanto
 * grava, `pendente` desabilita os botões (sem clique duplo).
 */
export function useAcao() {
  const avisar = useAvisar();
  const [pendente, iniciar] = useTransition();
  const executar = useCallback(
    (acao: () => Promise<Resultado>, opcoes?: { aoConcluir?: (r: Extract<Resultado, { ok: true }>) => void; desfazer?: () => Promise<Resultado>; silencioso?: boolean }) =>
      new Promise<boolean>((resolver) => {
        iniciar(async () => {
          try {
            const r = await acao();
            if (!r.ok) {
              avisar(r.mensagem, { erro: true });
              resolver(false);
              return;
            }
            if (r.mensagem && !opcoes?.silencioso) avisar(r.mensagem, { desfazer: opcoes?.desfazer });
            opcoes?.aoConcluir?.(r);
            resolver(true);
          } catch {
            avisar("Não foi possível gravar. Confira a conexão e tente de novo.", { erro: true });
            resolver(false);
          }
        });
      }),
    [avisar],
  );
  return { executar, pendente };
}

/** Janela modal acessível (dialog nativo: foco preso, Esc fecha). */
export function Janela({ aberta, aoFechar, titulo, subtitulo, children, largura = "34rem" }: {
  aberta: boolean;
  aoFechar: () => void;
  titulo: string;
  subtitulo?: ReactNode;
  children: ReactNode;
  largura?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberta && !d.open) d.showModal();
    if (!aberta && d.open) d.close();
  }, [aberta]);
  return (
    <dialog
      ref={ref}
      onClose={aoFechar}
      aria-label={titulo}
      style={{ width: `min(94vw, ${largura})` }}
      className="m-auto rounded-2xl border border-linha bg-cartao p-0 text-tinta shadow-2xl backdrop:bg-tinta/45"
    >
      {aberta && (
        <div className="flex flex-col gap-4 p-6">
          <div>
            <p className="text-lg font-bold">{titulo}</p>
            {subtitulo && <p className="mt-0.5 text-sm text-apagado">{subtitulo}</p>}
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null;
  return (
    <p role="alert" className="rounded-lg bg-perigo-suave px-3 py-2 text-sm text-perigo">
      {texto}
    </p>
  );
}

export function BotaoCopiar({ texto, rotulo = "Copiar", rotuloAcessivel }: { texto: string; rotulo?: string; rotuloAcessivel?: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button
      type="button"
      className={estiloBotaoSecundario}
      aria-label={rotuloAcessivel}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setCopiado(true);
          setTimeout(() => setCopiado(false), 2000);
        } catch {
          setCopiado(false);
        }
      }}
    >
      {copiado ? "Copiado ✓" : rotulo}
    </button>
  );
}
