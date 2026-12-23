import { voltarParaMim } from "@/app/troca/actions";
import { ListaContas } from "@/components/troca/lista-contas";
import { criarClienteServidor } from "@/lib/supabase/server";
import { type ContaDeTeste, type SessaoDeTeste, textoFim } from "@/lib/troca";

/**
 * Faixa fixa da sessão de teste (troca de usuário na homologação): quem se está usando, a
 * entidade, as caixas, quem testa e quando termina; trocar em um clique; voltar para a equipe.
 */
export async function FaixaTeste() {
  const supabase = await criarClienteServidor();
  const [{ data: teste }, { data: contas }] = await Promise.all([supabase.rpc("minha_sessao_teste"), supabase.rpc("troca_contas")]);
  const t = teste as SessaoDeTeste | null;
  if (!t) return null;
  const lista = (contas as ContaDeTeste[] | null) ?? [];
  const atual = lista.find((c) => c.atual);
  return (
    <div role="region" aria-label="Sessão de teste" data-testid="faixa-teste" className="nao-imprimir border-b border-alerta/30 bg-alerta-suave px-6 py-2 text-sm text-alerta md:px-10">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1">
          Você está como <strong>{atual?.nome ?? "conta de teste"}</strong> · <span className="font-mono">{t.entidade}</span>
          {atual && atual.caixas.length > 0 && <span className="font-mono"> · {atual.caixas.join(" · ")}</span>} · teste de {t.equipe},{" "}
          <span data-testid="fim-do-teste">{textoFim(t.vence_em)}</span>
        </p>
        <details className="group relative">
          <summary className="cursor-pointer list-none rounded-lg px-2 py-1 font-medium hover:bg-white/50">Trocar ▾</summary>
          <div className="absolute right-0 z-40 mt-2 w-[28rem] max-w-[calc(100vw-2rem)] rounded-cartao border border-linha bg-cartao p-3 text-tinta shadow-lg">
            <ListaContas contas={lista} />
          </div>
        </details>
        <form action={voltarParaMim}>
          <button type="submit" className="rounded-lg px-2 py-1 font-medium hover:bg-white/50">
            Voltar para mim
          </button>
        </form>
      </div>
    </div>
  );
}
