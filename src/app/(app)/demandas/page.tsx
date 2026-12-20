import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeletorAtuacao } from "@/components/atuacao";
import { Cabecalho, Caminho, Carregando, estiloBotao, estiloCampo, Selo } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { alertaPrazo, FILTROS_CAIXA, type FiltroCaixa, POR_PAGINA } from "@/lib/caixa";
import { contarAlertas, listarProcessos } from "@/lib/processos";
import { formatarDia, hojeISO, situacao } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";

export const metadata: Metadata = { title: "Demandas" };

const ROTULO_FILTRO: Record<FiltroCaixa, string> = {
  abertos: "Em aberto",
  minha: "Abertos nesta área",
  risco: "Prazo em risco",
  respondidos: "Respondidos",
  todos: "Todos",
};

type Busca = { filtro?: string; q?: string; como?: string; pagina?: number };
type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Caixa({ busca }: { busca: Promise<BuscaBruta> }) {
  const bruta = await busca;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(primeiro(bruta.pagina) ?? "1", 10) || 1));
  const params: Busca = { filtro: primeiro(bruta.filtro), q: primeiro(bruta.q), como: primeiro(bruta.como), pagina };
  const s = await obterSessao();
  const hoje = hojeISO();
  const perfil = perfilEmUso(s, params.como);
  const filtro: FiltroCaixa = FILTROS_CAIXA.find((f) => f === params.filtro) ?? "abertos";
  const q = params.q ?? "";
  const [{ itens: lista, total, pagina: paginaAtual }, { vencidos, emRisco }, { areas }] = await Promise.all([
    listarProcessos(s.entidade.id, { filtro, q, areaId: perfil?.area_id ?? null, hoje, pagina }),
    contarAlertas(s.entidade.id, hoje),
    carregarEstrutura(s.entidade.id),
  ]);
  const atuantes = perfisAtuantes(s);
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const alerta = alertaPrazo(vencidos, emRisco);

  // Mudar filtro, busca ou perfil volta para a página 1.
  const link = (mudar: Partial<Busca>) => {
    const u = new URLSearchParams();
    const final = { filtro, q, como: params.como, ...mudar };
    if (final.filtro && final.filtro !== "abertos") u.set("filtro", final.filtro);
    if (final.q) u.set("q", final.q);
    if (final.como) u.set("como", final.como);
    if (final.pagina && final.pagina > 1) u.set("pagina", String(final.pagina));
    const qs = u.toString();
    return qs ? `/demandas?${qs}` : "/demandas";
  };
  const titulo = perfil ? caminhoDe(perfil) : s.entidade.sigla;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Cabecalho
          contexto={titulo}
          titulo="Demandas"
          descricao="Processos em que sua área atua ou acompanha. Prazos em dias corridos ou úteis, com os feriados da entidade."
        />
        {perfil && (
          <Link href={params.como ? `/demandas/nova?como=${params.como}` : "/demandas/nova"} className={estiloBotao}>
            Nova demanda
          </Link>
        )}
      </div>
      <SeletorAtuacao perfis={atuantes} atual={perfil} caminhoDe={caminhoDe} href={(id) => link({ como: id })} />

      {alerta && (
        <p
          role="status"
          className={`mb-5 rounded-lg px-4 py-3 text-sm ${alerta.tom === "perigo" ? "bg-perigo-suave text-perigo" : "bg-alerta-suave text-alerta"}`}
          data-testid="alerta-prazo"
        >
          <strong>{alerta.destaque}</strong>
          {alerta.complemento && ` ${alerta.complemento}`}
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Filtros" className="flex flex-wrap gap-2">
          {FILTROS_CAIXA.filter((f) => f !== "minha" || perfil?.area_id).map((f) => (
            <Link
              key={f}
              href={link({ filtro: f })}
              aria-current={f === filtro ? "true" : undefined}
              className="rounded-full border border-linha bg-cartao px-3 py-1.5 text-sm aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white"
            >
              {ROTULO_FILTRO[f]}
            </Link>
          ))}
        </nav>
        <form action="/demandas" className="ml-auto flex gap-2" role="search">
          {filtro !== "abertos" && <input type="hidden" name="filtro" value={filtro} />}
          {params.como && <input type="hidden" name="como" value={params.como} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Buscar processo, documento ou assunto"
            aria-label="Buscar processo"
            className={`${estiloCampo} w-72`}
          />
        </form>
      </div>

      <div className="overflow-x-auto rounded-cartao border border-linha bg-cartao">
        {lista.length ? (
          <table className="w-full text-sm">
            <thead className="border-b border-linha-2 text-left text-[11px] uppercase tracking-wider text-apagado">
              <tr>
                <th className="px-5 py-3 font-medium">Processo</th>
                <th className="px-5 py-3 font-medium">Assunto</th>
                <th className="px-5 py-3 font-medium">Origem</th>
                <th className="px-5 py-3 font-medium">Providências</th>
                <th className="px-5 py-3 font-medium">Prazo</th>
                <th className="px-5 py-3 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-linha-2">
              {lista.map((p) => {
                const sit = situacao(p.prazo, p.concluido_em, hoje);
                return (
                  <tr key={p.id} className="align-top" data-nup={p.nup}>
                    <td className="px-5 py-3">
                      <Link
                        href={params.como ? `/demandas/${p.id}?como=${params.como}` : `/demandas/${p.id}`}
                        className="font-mono text-info hover:underline"
                      >
                        {p.nup}
                      </Link>
                      <p className="text-xs text-apagado">{p.tipo}</p>
                    </td>
                    <td className="px-5 py-3">
                      <p className="font-medium">{p.assunto}</p>
                      <p className="text-xs text-apagado">
                        {[p.numero_documento, p.orgao_sigla].filter(Boolean).join(" · ")}
                      </p>
                    </td>
                    <td className="px-5 py-3">
                      <Selo tom="info">{p.orgao_sigla}</Selo>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {p.providencias.length ? (
                          p.providencias.map((c) => <Caminho key={c}>{c}</Caminho>)
                        ) : (
                          <span className="text-xs text-apagado">{p.concluido_em ? "Respondido" : "—"}</span>
                        )}
                      </div>
                      {p.conhecimento.length > 0 && (
                        <p className="mt-1 text-xs text-apagado">
                          conhecimento: {p.conhecimento.map((c) => c.split("/").at(-1)).join(", ")}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 font-mono text-xs">{formatarDia(p.prazo)}</td>
                    <td className="px-5 py-3">
                      <Selo tom={sit.tom}>{sit.rotulo}</Selo>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="px-5 py-10 text-center text-sm text-apagado">Nenhum processo neste filtro.</p>
        )}
      </div>
      {total > POR_PAGINA && (
        <nav aria-label="Páginas" className="mt-4 flex items-center justify-between text-sm text-tinta-2">
          <span data-testid="paginacao">
            {(paginaAtual - 1) * POR_PAGINA + 1}–{Math.min(paginaAtual * POR_PAGINA, total)} de {total} processos
          </span>
          <span className="flex gap-2">
            {paginaAtual > 1 && (
              <Link href={link({ pagina: paginaAtual - 1 })} className="rounded-md border border-linha bg-cartao px-3 py-1.5">
                Anterior
              </Link>
            )}
            {paginaAtual < paginas && (
              <Link href={link({ pagina: paginaAtual + 1 })} className="rounded-md border border-linha bg-cartao px-3 py-1.5">
                Próxima
              </Link>
            )}
          </span>
        </nav>
      )}
    </>
  );
}

export default function PaginaDemandas({ searchParams }: PageProps<"/demandas">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Caixa busca={searchParams} />
    </Suspense>
  );
}
