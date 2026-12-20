import { Suspense } from "react";
import { BuscaTopo } from "@/components/busca-topo";
import { Marca } from "@/components/marca";
import { ListaNavegacao, Navegacao } from "@/components/navegacao";
import { iniciais, ROTULO_PAPEL } from "@/lib/formato";
import { obterSessao } from "@/lib/sessao";
import { sair } from "../login/actions";

async function Topo() {
  const s = await obterSessao();
  const papeis = [...new Set(s.perfisNaEntidade.map((p) => ROTULO_PAPEL[p.papel]))].join(" · ");
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="font-mono text-xs uppercase tracking-wider text-apagado">{s.entidade.sigla}</p>
        <p className="truncate text-sm font-medium">{s.entidade.nome}</p>
      </div>
      <Suspense fallback={null}>
        <BuscaTopo />
      </Suspense>
      <div className="flex items-center gap-3">
        <div className="hidden text-right sm:block">
          <p className="text-sm font-medium" data-testid="usuario-nome">{s.nome}</p>
          <p className="text-xs text-apagado">{papeis}</p>
        </div>
        <span className="grid size-9 place-items-center rounded-full bg-marca text-xs font-semibold text-white" aria-hidden="true">
          {iniciais(s.nome)}
        </span>
        <form action={sair}>
          <button type="submit" className="rounded-lg px-2 py-1 text-sm text-apagado hover:text-perigo">
            Sair
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LayoutApp({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
      <aside className="nao-imprimir bg-lateral px-4 py-6 text-white md:sticky md:top-0 md:h-dvh">
        <Marca className="mb-8 px-3 text-base" />
        <Suspense fallback={<ListaNavegacao atual="" />}>
          <Navegacao />
        </Suspense>
      </aside>
      <div className="min-w-0">
        <header className="nao-imprimir border-b border-linha bg-cartao/70 px-6 py-3 backdrop-blur md:px-10">
          <Suspense fallback={<div className="h-10" />}>
            <Topo />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8 md:px-10">{children}</main>
      </div>
    </div>
  );
}
