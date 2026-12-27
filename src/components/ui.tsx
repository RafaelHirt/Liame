import type { ReactNode } from "react";

export function Cartao({ titulo, acao, children, className = "" }: {
  titulo?: ReactNode;
  acao?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-linha bg-cartao shadow-[0_1px_2px_#142c2810] ${className}`}>
      {(titulo || acao) && (
        <header className="flex items-center justify-between gap-3 border-b border-linha px-5 py-4">
          <h2 className="font-bold text-tinta">{titulo}</h2>
          {acao}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Cabecalho({ titulo, descricao, contexto }: {
  titulo: string;
  descricao?: ReactNode;
  contexto?: ReactNode;
}) {
  return (
    <div className="mb-8">
      {contexto && <p className="mb-1 font-mono text-xs uppercase tracking-wider text-apagado">{contexto}</p>}
      <h1 className="text-[1.6875rem] leading-[1.15] font-extrabold tracking-[-.04em] sm:text-[2.125rem]">{titulo}</h1>
      {descricao && <p className="mt-1 max-w-2xl text-apagado">{descricao}</p>}
    </div>
  );
}

type Tom = "neutro" | "marca" | "alerta" | "perigo" | "info";
const TONS: Record<Tom, string> = {
  neutro: "bg-linha-2 text-tinta-2",
  marca: "bg-marca-suave text-marca-escura",
  alerta: "bg-alerta-suave text-alerta",
  perigo: "bg-perigo-suave text-perigo",
  info: "bg-info-suave text-info",
};

export function Selo({ tom = "neutro", children }: { tom?: Tom; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONS[tom]}`}>
      {children}
    </span>
  );
}

const estiloCaminho = "rounded-md border border-linha bg-papel px-1.5 py-0.5 font-mono text-[0.75rem] text-tinta-2";

/**
 * Caminho da área (sigla). Com `nome`, mostra o nome da área ao passar o mouse, ao receber foco
 * pelo teclado e ao toque (o toque foca o elemento); leitores de tela ouvem o nome junto.
 */
export function Caminho({ children, nome }: { children: ReactNode; nome?: string | null }) {
  if (!nome) return <span className={estiloCaminho}>{children}</span>;
  return (
    <span className="group relative inline-flex">
      <span tabIndex={0} className={`${estiloCaminho} cursor-help`} data-caminho-nome={nome}>
        {children}
        <span className="sr-only"> ({nome})</span>
      </span>
      <span
        aria-hidden
        className="pointer-events-none invisible absolute bottom-full left-0 z-20 mb-1 w-max max-w-64 rounded-md bg-tinta px-2 py-1 text-xs text-sobre-forte opacity-0 shadow group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {nome}
      </span>
    </span>
  );
}

/** Mensagem de tela vazia: explica a função da tela e oferece a ação. */
export function Vazio({ children, acao, testid }: { children: ReactNode; acao?: ReactNode; testid?: string }) {
  return (
    <div className="px-5 py-8 text-center text-sm text-apagado" data-testid={testid}>
      <p className="mx-auto max-w-md">{children}</p>
      {acao && <div className="mt-3">{acao}</div>}
    </div>
  );
}

export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <div className="animate-pulse space-y-3" aria-busy="true" aria-live="polite">
      <span className="sr-only">{texto}</span>
      <div className="h-7 w-64 rounded bg-linha" />
      <div className="h-4 w-96 max-w-full rounded bg-linha-2" />
      <div className="mt-6 h-40 rounded-cartao bg-linha-2" />
    </div>
  );
}

export const estiloCampo =
  "w-full rounded-lg border border-linha bg-cartao px-3 py-2 text-sm placeholder:text-apagado focus:border-marca focus:outline-none";
export const estiloBotao =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-marca px-4 py-2 text-sm font-semibold text-sobre-forte hover:bg-marca-escura disabled:opacity-60";
export const estiloBotaoSecundario =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-linha bg-cartao px-3 py-1.5 text-xs font-semibold text-tinta hover:bg-linha-2 disabled:opacity-60";
