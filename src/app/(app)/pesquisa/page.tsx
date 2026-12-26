import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { Cabecalho, Caminho, Carregando, estiloBotao, estiloCampo, Selo } from "@/components/ui";
import { perfilDeLeitura } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { alertaPrazo, FILTROS_CAIXA, type FiltroCaixa, POR_PAGINA } from "@/lib/caixa";
import { contarAlertas, listarProcessos } from "@/lib/processos";
import { formatarDia, hojeISO, situacao } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";

export const metadata: Metadata = { title: "Pesquisa" };

const ROTULO_FILTRO: Record<FiltroCaixa, string> = {
  abertos: "Em aberto",
  risco: "Prazo em risco",
  respondidos: "Respondidos",
  todos: "Todos",
};

type Busca = { filtro?: string; q?: string; pagina?: number; como?: string };
type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Pesquisa({ busca }: { busca: Promise<BuscaBruta> }) {
  const bruta = await busca;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(primeiro(bruta.pagina) ?? "1", 10) || 1));
  const params: Busca = { filtro: primeiro(bruta.filtro), q: primeiro(bruta.q), pagina, como: primeiro(bruta.como) };
  const s = await obterSessao();
  // A Pesquisa mostra o que o perfil em uso vê (inclui perfis de consulta, sem área).
  const perfil = perfilDeLeitura(s, params.como);
  if (!perfil) return null;
  const hoje = hojeISO();
  const filtro: FiltroCaixa = FILTROS_CAIXA.find((f) => f === params.filtro) ?? "abertos";
  const q = params.q ?? "";
  const [{ itens: lista, total, pagina: paginaAtual }, alertas, { areas, unidades }] = await Promise.all([
    listarProcessos(s.entidade.id, perfil.id, { filtro, q, hoje, pagina }),
    contarAlertas(s.entidade.id, perfil.id, hoje),
    carregarEstrutura(s.entidade.id),
  ]);
  // O perfil resolvido vai sempre nos links e no formulário: navegar não troca a área de consulta.
  const comoAtual = perfil.id;
  const caminhoDe = (p: Perfil) =>
    areas.find((a) => a.id === p.area_id)?.caminho ??
    (p.unidade_id ? `${s.entidade.sigla}/${unidades.find((u) => u.id === p.unidade_id)?.sigla ?? "?"}` : s.entidade.sigla);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const alerta = alertaPrazo(alertas);

  // Mudar filtro ou busca volta para a página 1.
  const link = (mudar: Partial<Busca>) => {
    const u = new URLSearchParams();
    const final = { filtro, q, como: comoAtual, ...mudar };
    if (final.como) u.set("como", final.como);
    if (final.filtro && final.filtro !== "abertos") u.set("filtro", final.filtro);
    if (final.q) u.set("q", final.q);
    if (final.pagina && final.pagina > 1) u.set("pagina", String(final.pagina));
    const qs = u.toString();
    return qs ? `/pesquisa?${qs}` : "/pesquisa";
  };
  // Voltar do processo para esta mesma busca (filtro, termo, página e perfil).
  const volta = link({ pagina: paginaAtual });

  return (
    <>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Pesquisa"
        descricao="Processos da entidade que você pode ver, inclusive os concluídos. O texto dos documentos abre só para as áreas por onde o processo passou."
      />

      <form action="/pesquisa" className="mb-5 flex flex-wrap gap-2" role="search">
        {filtro !== "abertos" && <input type="hidden" name="filtro" value={filtro} />}
        <input type="hidden" name="como" value={comoAtual} />
        <input
          name="q"
          defaultValue={q}
          placeholder="NUP, número do ofício (ex.: 2184/2026), assunto ou órgão"
          aria-label="Buscar processo"
          className={`${estiloCampo} min-w-0 flex-1 py-2.5 text-base sm:max-w-xl`}
        />
        <button type="submit" className={estiloBotao}>
          Buscar
        </button>
      </form>

      <RegistrarPerfil id={perfil.id} />
      <SeletorAtuacao
        perfis={s.perfisNaEntidade}
        atual={perfil}
        caminhoDe={caminhoDe}
        href={(id) => link({ como: id, pagina: 1 })}
        rotulo="Consultar como"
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
              className="rounded-full border border-linha bg-cartao px-3 py-1.5 text-sm aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-sobre-forte"
            >
              {ROTULO_FILTRO[f]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="overflow-x-auto rounded-cartao border border-linha bg-cartao">
        {lista.length ? (
          <table className="w-full text-sm">
            <thead className="border-b border-linha-2 text-left text-xs uppercase tracking-wider text-apagado">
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
                      <Link
                        href={`/processos/${p.id}?${new URLSearchParams({ como: comoAtual, volta })}`}
                        prefetch={false} className="font-mono text-info hover:underline">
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
          <div className="px-5 py-10 text-center text-sm text-apagado" data-testid="pesquisa-vazia">
            {q ? (
              <p>
                Nenhum processo encontrado para <strong className="text-tinta">{q}</strong> neste filtro. Confira o número ou{" "}
                <Link href={link({ filtro: "todos" })} className="text-marca hover:underline">
                  pesquise em todos
                </Link>
                , inclusive os respondidos.
              </p>
            ) : (
              <p>Nenhum processo neste filtro. A Pesquisa mostra os processos da entidade que você pode ver.</p>
            )}
          </div>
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
