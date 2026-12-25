import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CampoCnpj } from "@/components/campo-cnpj";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, estiloBotao, estiloBotaoSecundario, estiloCampo, Selo, Vazio } from "@/components/ui";
import { abaDaEtapa } from "@/lib/funil";
import { criarClienteServidor } from "@/lib/supabase/server";
import { type EntidadeResumo, carregarIndicadores, listarEntidades } from "@/lib/liame";
import { ROTULO_SITUACAO, TOM_SITUACAO } from "@/lib/painel-implantacao";
import type { SituacaoEntidade } from "@/lib/sessao";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarEntidade } from "./actions";

export const metadata: Metadata = { title: "Ambiente Liame" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const SITUACOES: SituacaoEntidade[] = ["implantacao", "ativa", "suspensa"];

function LinhaEntidade({ e, etapa }: { e: EntidadeResumo; etapa: number | null }) {
  const continuar = e.situacao === "implantacao";
  const situacao =
    e.situacao === "implantacao"
      ? `Parou em: ${abaDaEtapa(etapa ?? 1).rotulo}${e.pendentes ? ` · ${e.pendentes} ${e.pendentes === 1 ? "pendência" : "pendências"}` : " · pronta para ativar"}`
      : e.situacao === "ativa"
        ? "Implantação concluída"
        : "Acesso suspenso";
  return (
    <li className="relative grid items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-linha-2/60 sm:grid-cols-[120px_minmax(0,1fr)_auto_150px]" data-entidade={e.sigla}>
      <Link
        href={`/liame/entidades/${e.id}`}
        className="font-mono font-bold after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
        aria-label={`Abrir ${e.sigla}: ${e.nome}`}
      >
        {e.sigla}
      </Link>
      <div className="min-w-0">
        <p className="truncate font-semibold">{e.nome}</p>
        <p className="text-xs text-apagado">{situacao}</p>
      </div>
      <span className="justify-self-start whitespace-nowrap sm:justify-self-end">
        <Selo tom={TOM_SITUACAO[e.situacao]}>{ROTULO_SITUACAO[e.situacao]}</Selo>
      </span>
      <span aria-hidden className={`${estiloBotaoSecundario} justify-center`}>
        {continuar ? "▶ Continuar" : "Abrir"}
      </span>
    </li>
  );
}

async function Painel({ busca }: { busca: Promise<BuscaBruta> }) {
  await obterSessaoLiame();
  const b = await busca;
  const termo = (primeiro(b.q) ?? "").slice(0, 80);
  const situacao = SITUACOES.find((s) => s === primeiro(b.situacao)) ?? null;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(primeiro(b.pagina) ?? "1", 10) || 1));
  const [ind, lista] = await Promise.all([carregarIndicadores(), listarEntidades({ busca: termo, situacao, pagina })]);
  // "Parou em": a etapa guardada de cada entidade da página (só as da página, numa consulta).
  const ids = lista.itens.map((e) => e.id);
  const { data: etapas } = ids.length
    ? await (await criarClienteServidor()).from("entidade").select("id, implantacao_etapa").in("id", ids)
    : { data: [] as { id: string; implantacao_etapa: number }[] };
  const etapaDe = new Map((etapas ?? []).map((x) => [x.id, x.implantacao_etapa as number]));
  const paginas = Math.max(1, Math.ceil(lista.total / lista.porPagina));
  const link = (mudar: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    const atual: Record<string, string | number | null> = { q: termo || null, situacao, pagina: null, ...mudar };
    for (const [k, v] of Object.entries(atual)) if (v !== null && v !== "" && !(k === "pagina" && v === 1)) p.set(k, String(v));
    const s = p.toString();
    return (s ? `/liame?${s}` : "/liame") as `/liame${string}`;
  };
  const filtros: { rotulo: string; valor: SituacaoEntidade | null; total: number; testid: string }[] = [
    { rotulo: "Todas", valor: null, total: ind.total, testid: "ind-total" },
    { rotulo: "Em implantação", valor: "implantacao", total: ind.implantacao, testid: "ind-implantacao" },
    { rotulo: "Ativa", valor: "ativa", total: ind.ativas, testid: "ind-ativas" },
    { rotulo: "Suspensa", valor: "suspensa", total: ind.suspensas, testid: "ind-suspensas" },
  ];

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Cabecalho contexto="Ambiente Liame" titulo="Painel das entidades" />
        {/* Nova entidade abre no próprio botão, sem tirar a lista da tela. */}
        <details className="group relative">
          <summary className={`${estiloBotao} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} data-testid="nova-entidade">
            + Nova entidade
          </summary>
          <div className="absolute right-0 z-20 mt-2 w-[min(92vw,420px)] rounded-xl border border-linha bg-cartao p-4 shadow-xl">
            <Formulario acao={criarEntidade} rotulo="Criar entidade" aoEnviar="Criando…" className="space-y-3">
              <div className="grid grid-cols-[110px_1fr] gap-2">
                <input name="sigla" required maxLength={12} placeholder="Sigla" aria-label="Sigla da entidade" className={`${estiloCampo} font-mono uppercase`} />
                <input name="nome" required maxLength={200} placeholder="Nome da entidade" aria-label="Nome da entidade" className={estiloCampo} />
              </div>
              <CampoCnpj name="cnpj" placeholder="CNPJ (opcional)" aria-label="CNPJ da entidade" />
            </Formulario>
          </div>
        </details>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Situação" className="flex flex-wrap items-center gap-2">
          {filtros.map((f) => (
            <Link
              key={f.rotulo}
              href={link({ situacao: f.valor, pagina: null })}
              aria-current={situacao === f.valor ? "true" : undefined}
              className="rounded-full border border-linha bg-cartao px-3.5 py-1.5 text-sm font-semibold aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white"
            >
              {f.rotulo}{" "}
              <span className="ml-1 font-mono text-xs" data-testid={f.testid}>
                {f.total}
              </span>
            </Link>
          ))}
          {ind.pedidos_pendentes > 0 && (
            <Link href="/liame/temas" className="rounded-full bg-info-suave px-3.5 py-1.5 text-sm font-semibold text-info">
              Pedidos de tema <span className="ml-1 font-mono text-xs" data-testid="ind-pedidos">{ind.pedidos_pendentes}</span>
            </Link>
          )}
        </nav>
        <form className="ml-auto flex w-full sm:w-80" role="search" data-sem-aviso>
          {situacao && <input type="hidden" name="situacao" value={situacao} />}
          <input
            type="search"
            name="q"
            defaultValue={termo}
            placeholder="Buscar por sigla ou nome"
            aria-label="Buscar entidade por sigla ou nome"
            className={`${estiloCampo} w-full`}
          />
        </form>
      </div>

      <div className="overflow-hidden rounded-xl border border-linha bg-cartao shadow-[0_1px_2px_#142c2810]">
        {lista.itens.length ? (
          <ul className="divide-y divide-linha-2" data-testid="lista-entidades">
            {lista.itens.map((e) => (
              <LinhaEntidade key={e.id} e={e} etapa={etapaDe.get(e.id) ?? null} />
            ))}
          </ul>
        ) : (
          <Vazio testid="vazio-entidades">{termo || situacao ? "Nenhuma entidade neste filtro." : "Nenhuma entidade ainda. Use “Nova entidade”."}</Vazio>
        )}
        {lista.total > lista.porPagina && (
          <nav aria-label="Páginas" className="flex items-center justify-between gap-3 border-t border-linha-2 px-5 py-3 text-sm">
            <span className="text-apagado">
              Página {Math.min(pagina, paginas)} de {paginas}
            </span>
            <span className="flex gap-2">
              {pagina > 1 && (
                <Link href={link({ pagina: pagina - 1 })} className={estiloBotaoSecundario}>
                  Anterior
                </Link>
              )}
              {pagina < paginas && (
                <Link href={link({ pagina: pagina + 1 })} className={estiloBotaoSecundario}>
                  Próxima
                </Link>
              )}
            </span>
          </nav>
        )}
      </div>
    </>
  );
}

export default function PaginaLiame({ searchParams }: PageProps<"/liame">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Painel busca={searchParams} />
    </Suspense>
  );
}
