import Link from "next/link";
import { Suspense } from "react";
import { BotaoTema } from "@/components/botao-tema";
import { Marca } from "@/components/marca";
import { ListaNavegacaoLiame, NavegacaoLiame } from "@/components/navegacao-liame";
import { iniciais } from "@/lib/formato";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { sair } from "../../login/actions";

async function Topo() {
  const s = await obterSessaoLiame();
  // Troca de usuário (homologação): o atalho só aparece com o recurso ligado.
  const { data: contas } = await (await criarClienteServidor()).rpc("troca_contas");
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="font-mono text-xs uppercase tracking-wider text-apagado">Ambiente Liame</p>
        <p className="truncate text-sm font-medium">Implantação e suporte das entidades</p>
      </div>
      <div className="flex items-center gap-3">
        <BotaoTema />
        <div className="hidden text-right sm:block">
          <p className="text-sm font-medium" data-testid="liame-usuario">{s.email ?? s.nome}</p>
          <p className="text-xs text-apagado">Equipe Liame · segundo fator ativo</p>
        </div>
        <span className="grid size-9 place-items-center rounded-full bg-info text-xs font-semibold text-sobre-forte" aria-hidden="true">
          {iniciais(s.nome)}
        </span>
        {contas !== null && (
          <Link href="/liame/entrar-como" className="rounded-lg px-2 py-1 text-sm font-medium text-marca hover:bg-papel">
            Entrar como…
          </Link>
        )}
        <form action={sair}>
          <button type="submit" className="rounded-lg px-2 py-1 text-sm text-apagado hover:text-perigo">
            Sair
          </button>
        </form>
      </div>
    </div>
  );
}

/** Layout próprio do Ambiente Liame (equipe, com segundo fator). Nada do app operacional aparece aqui. */
export default function LayoutLiame({ children }: LayoutProps<"/liame">) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="nao-imprimir bg-lateral px-3.5 pb-6 text-white md:sticky md:top-0 md:h-dvh">
        <div className="-mx-3.5 mb-6 flex items-center justify-between gap-2 border-b border-white/10 px-6 py-[18px] md:block">
          <Marca className="text-[25px] font-extrabold tracking-[-.055em]" />
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.14em] text-white/70 md:mt-2 md:inline-block">
            Ambiente Liame
          </span>
        </div>
        <Suspense fallback={<ListaNavegacaoLiame atual="" />}>
          <NavegacaoLiame />
        </Suspense>
      </aside>
      <div className="min-w-0">
        <header className="nao-imprimir flex min-h-[76px] items-center border-b border-linha bg-cartao px-4 sm:px-8">
          <div className="w-full">
          <Suspense fallback={<div className="h-10" />}>
            <Topo />
          </Suspense>
          </div>
        </header>
        <main className="mx-auto max-w-[1560px] px-4 pt-5 pb-8 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
