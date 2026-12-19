import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Caminho, Carregando, estiloCampo, Selo } from "@/components/ui";
import { alertaPrazo, FILTROS_CAIXA, type FiltroCaixa, POR_PAGINA } from "@/lib/caixa";
import { contarAlertas, listarProcessos } from "@/lib/processos";
import { formatarDia, hojeISO, situacao } from "@/lib/prazo";
import { obterSessao } from "@/lib/sessao";

export const metadata: Metadata = { title: "Pesquisa" };

const ROTULO_FILTRO: Record<FiltroCaixa, string> = {
  abertos: "Em aberto",
  risco: "Prazo em risco",
  respondidos: "Respondidos",
  todos: "Todos",
};

type Busca = { filtro?: string; q?: string; pagina?: number };
type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Pesquisa({ busca }: { busca: Promise<BuscaBruta> }) {
  const bruta = await busca;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(primeiro(bruta.pagina) ?? "1", 10) || 1));
  const params: Busca = { filtro: primeiro(bruta.filtro), q: primeiro(bruta.q), pagina };
  const s = await obterSessao();
  const hoje = hojeISO();
  const filtro: FiltroCaixa = FILTROS_CAIXA.find((f) => f === params.filtro) ?? "abertos";
  const q = params.q ?? "";
  const [{ itens: lista, total, pagina: paginaAtual }, { vencidos, emRisco }] = await Promise.all([
    listarProcessos(s.entidade.id, { filtro, q, hoje, pagina }),
    contarAlertas(s.entidade.id, hoje),
  ]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const alerta = alertaPrazo(vencidos, emRisco);

  // Mudar filtro ou busca volta para a página 1.
  const link = (mudar: Partial<Busca>) => {
    const u = new URLSearchParams();
    const final = { filtro, q, ...mudar };
    if (final.filtro && final.filtro !== "abertos") u.set("filtro", final.filtro);
    if (final.q) u.set("q", final.q);
    if (final.pagina && final.pagina > 1) u.set("pagina", String(final.pagina));
    const qs = u.toString();
    return qs ? `/pesquisa?${qs}` : "/pesquisa";
  };

  return (
    <>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Pesquisa"
        descricao="Processos da entidade que você pode ver, inclusive os concluídos. O texto dos documentos abre só para as áreas por onde o processo passou."
      />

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
          {FILTROS_CAIXA.map((f) => (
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
        <form action="/pesquisa" className="ml-auto flex gap-2" role="search">
          {filtro !== "abertos" && <input type="hidden" name="filtro" value={filtro} />}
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
                <th className="px-5 py-3 font-medium">Com quem está</th>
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
                      <Link href={`/processos/${p.id}`} prefetch={false} className="font-mono text-info hover:underline">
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

export default function PaginaPesquisa({ searchParams }: PageProps<"/pesquisa">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Pesquisa busca={searchParams} />
    </Suspense>
  );
}
