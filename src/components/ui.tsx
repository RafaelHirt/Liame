import type { ReactNode } from "react";

export function Cartao({ titulo, acao, children, className = "" }: {
  titulo?: ReactNode;
  acao?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-cartao border border-linha bg-cartao ${className}`}>
      {(titulo || acao) && (
        <header className="flex items-center justify-between gap-3 border-b border-linha-2 px-5 py-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-tinta-2">{titulo}</h2>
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
      <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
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
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${TONS[tom]}`}>
      {children}
    </span>
  );
}

export function Caminho({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-md border border-linha bg-papel px-1.5 py-0.5 font-mono text-[12px] text-tinta-2">
      {children}
    </span>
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
  "w-full rounded-lg border border-linha bg-cartao px-3 py-2 text-sm placeholder:text-apagado/70 focus:border-marca focus:outline-none";
export const estiloBotao =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-marca px-4 py-2 text-sm font-medium text-white hover:bg-marca-escura disabled:opacity-60";
export const estiloBotaoSecundario =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-linha bg-cartao px-3 py-1.5 text-xs font-medium text-tinta-2 hover:border-marca hover:text-marca disabled:opacity-60";
