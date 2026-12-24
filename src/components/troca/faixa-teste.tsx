import { cookies } from "next/headers";
import { voltarParaMim } from "@/app/troca/actions";
import { ListaContas } from "@/components/troca/lista-contas";
import { criarClienteServidor } from "@/lib/supabase/server";
import { type ContaDeTeste, type SessaoDeTeste, textoFim } from "@/lib/troca";
import { COOKIE_TESTE } from "@/lib/troca-servidor";

const ESTILO =
  "nao-imprimir sticky top-0 z-30 border-b border-alerta/30 bg-alerta-suave px-6 py-2 text-sm text-alerta md:px-10";

function Voltar() {
  return (
    <form action={voltarParaMim}>
      <button type="submit" className="rounded-lg px-2 py-1 font-medium hover:bg-white/50">
        Voltar para mim
      </button>
    </form>
  );
}

/**
 * Faixa fixa da sessão de teste (troca de usuário na homologação): quem se está usando, a
 * entidade, as caixas, quem testa e quando termina; trocar em um clique; voltar para a equipe.
 * Fica presa no topo ao rolar. Se a consulta falhar numa sessão de teste, continua aparecendo,
 * sem os detalhes (I5 da auditoria do PR #21). Fora de teste, uma única consulta (S2).
 */
export async function FaixaTeste() {
  const supabase = await criarClienteServidor();
  const { data: teste, error } = await supabase.rpc("minha_sessao_teste");
  const t = teste as SessaoDeTeste | null;
  if (!t) {
    if (!error || error.hint === "sessao_teste_encerrada" || error.hint === "sessao_encerrada" || !(await cookies()).has(COOKIE_TESTE)) return null;
    return (
      <div role="region" aria-label="Sessão de teste" data-testid="faixa-teste" className={ESTILO}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1">
            <strong>Você está numa sessão de teste</strong> (conta fictícia). Não foi possível carregar os detalhes agora.
          </p>
          <Voltar />
        </div>
      </div>
    );
  }
  const { data: contas } = await supabase.rpc("troca_contas");
  const lista = (contas as ContaDeTeste[] | null) ?? [];
  const atual = lista.find((c) => c.atual);
  return (
    <div role="region" aria-label="Sessão de teste" data-testid="faixa-teste" className={ESTILO}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1">
          Você está como <strong>{atual?.nome ?? "conta de teste"}</strong> · <span className="font-mono">{t.entidade}</span>
          {atual && atual.caixas.length > 0 && <span className="font-mono"> · {atual.caixas.join(" · ")}</span>} · teste de {t.equipe},{" "}
          <span data-testid="fim-do-teste">{textoFim(t.vence_em)}</span>
        </p>
        <details className="group relative">
          <summary className="cursor-pointer list-none rounded-lg px-2 py-1 font-medium hover:bg-white/50">Trocar ▾</summary>
          <div className="absolute right-0 z-40 mt-2 w-[28rem] max-w-[calc(100vw-2rem)] rounded-cartao border border-linha bg-cartao p-3 text-tinta shadow-lg">
            {contas === null ? <p className="text-sm text-perigo">Não foi possível carregar as contas agora.</p> : <ListaContas contas={lista} />}
          </div>
        </details>
        <Voltar />
      </div>
    </div>
  );
}
