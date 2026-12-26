import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloBotaoSecundario, estiloCampo, Selo, Vazio } from "@/components/ui";
import { formatarData } from "@/lib/formato";
import { CATEGORIAS_IDEIA, POR_PAGINA_IDEIAS } from "@/lib/ideias";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { criarIdeia } from "./actions";
import { LinhaIdeia } from "./check";

export const metadata: Metadata = { title: "Caixa de Ideias · Ambiente Liame" };

type Ideia = {
  id: string;
  categoria: string;
  titulo: string;
  detalhe: string | null;
  criada_em: string;
  implementada_em: string | null;
  implementada_por_nome: string | null;
};
const COLUNAS = "id, categoria, titulo, detalhe, criada_em, implementada_em, implementada_por_nome";

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const b = await busca;
  const feitas = b.aba === "feitas";
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(typeof b.pagina === "string" ? b.pagina : "1", 10) || 1));
  const supabase = await criarClienteServidor();
  // Página no banco (50 por vez, ordem estável por data e id): nada fica fora do alcance pelo
  // limite de linhas da API. Uma linha a mais diz se há próxima página.
  const de = (pagina - 1) * POR_PAGINA_IDEIAS;
  const consulta = feitas
    ? supabase.from("ideia").select(COLUNAS).not("implementada_em", "is", null).order("implementada_em", { ascending: false })
    : supabase.from("ideia").select(COLUNAS).is("implementada_em", null).order("criada_em", { ascending: false });
  const [lista, abertas, implementadas] = await Promise.all([
    consulta.order("id", { ascending: false }).range(de, de + POR_PAGINA_IDEIAS),
    supabase.from("ideia").select("id", { count: "exact", head: true }).is("implementada_em", null),
    supabase.from("ideia").select("id", { count: "exact", head: true }).not("implementada_em", "is", null),
  ]);
  if (lista.error) throw new Error("Não foi possível carregar a Caixa de Ideias.");
  const linhas = (lista.data ?? []) as Ideia[];
  const temProxima = linhas.length > POR_PAGINA_IDEIAS;
  const ideias = linhas.slice(0, POR_PAGINA_IDEIAS);
  // Contagem que falhou não vira zero: mostra um traço, e a lista continua.
  const contagem = (r: { count: number | null; error: unknown }) => (r.error || r.count === null ? null : r.count);
  const abas = [
    { href: "/liame/ideias", rotulo: "Ideias", n: contagem(abertas), ativa: !feitas },
    { href: "/liame/ideias?aba=feitas", rotulo: "Já implementado", n: contagem(implementadas), ativa: feitas },
  ] as const;
  const link = (p: number) => {
    const s = new URLSearchParams();
    if (feitas) s.set("aba", "feitas");
    if (p > 1) s.set("pagina", String(p));
    const t = s.toString();
    return (t ? `/liame/ideias?${t}` : "/liame/ideias") as `/liame/ideias${string}`;
  };

  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Caixa de Ideias"
        descricao="Anote as ideias e dê o check quando estiverem feitas: elas vão para Já implementado, o histórico do que o Liame já ganhou."
      />
      {!feitas && (
        <Cartao titulo="Nova ideia" className="mb-6">
          <Formulario acao={criarIdeia} rotulo="Anotar ideia" aoEnviar="Anotando…">
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
                <input name="titulo" required minLength={3} maxLength={200} placeholder="Qual é a ideia?" aria-label="Ideia" className={estiloCampo} />
                <select name="categoria" defaultValue="funcionalidade" aria-label="Categoria" className={estiloCampo}>
                  {Object.entries(CATEGORIAS_IDEIA).map(([v, r]) => (
                    <option key={v} value={v}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <textarea name="detalhe" maxLength={2000} rows={2} placeholder="Detalhes (opcional)" aria-label="Detalhes" className={estiloCampo} />
            </div>
          </Formulario>
        </Cartao>
      )}

      <nav aria-label="Caixa de Ideias" className="mb-4 flex gap-1 border-b border-linha">
        {abas.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            aria-current={a.ativa ? "page" : undefined}
            className="-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 border-transparent px-3.5 text-sm font-semibold text-apagado hover:text-tinta aria-[current=page]:border-marca aria-[current=page]:text-marca-escura"
          >
            {a.rotulo}{" "}
            <span className="rounded-full bg-papel px-2 py-0.5 text-xs" title={a.n === null ? "Contagem indisponível no momento" : undefined} data-testid="contagem-ideias">
              {a.n === null ? "–" : a.n.toLocaleString("pt-BR")}
            </span>
          </Link>
        ))}
      </nav>

      <Cartao>
        {ideias.length === 0 ? (
          <Vazio>{pagina > 1 ? "Não há ideias nesta página." : feitas ? "Nada implementado ainda." : "Nenhuma ideia aberta. Anote a próxima acima."}</Vazio>
        ) : (
          <ul className="-my-2 divide-y divide-linha-2" data-testid="ideias">
            {ideias.map((i) => (
              <LinhaIdeia key={i.id} id={i.id} titulo={i.titulo} feita={feitas}>
                <p className={`font-medium ${feitas ? "text-tinta-2" : ""}`}>{i.titulo}</p>
                {i.detalhe && <p className="mt-0.5 whitespace-pre-line text-sm text-apagado">{i.detalhe}</p>}
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-apagado">
                  <Selo>{CATEGORIAS_IDEIA[i.categoria] ?? i.categoria}</Selo>
                  {feitas && i.implementada_em
                    ? `Implementado em ${formatarData(i.implementada_em)}${i.implementada_por_nome ? ` por ${i.implementada_por_nome}` : ""} · anotada em ${formatarData(i.criada_em)}`
                    : `Anotada em ${formatarData(i.criada_em)}`}
                </p>
              </LinhaIdeia>
            ))}
          </ul>
        )}
        {(pagina > 1 || temProxima) && (
          <nav aria-label="Páginas" className="-mx-5 -mb-5 mt-4 flex justify-end gap-2 border-t border-linha-2 px-5 py-3">
            {pagina > 1 && (
              <Link href={link(pagina - 1)} className={estiloBotaoSecundario}>
                Mais recentes
              </Link>
            )}
            {temProxima && (
              <Link href={link(pagina + 1)} className={estiloBotaoSecundario}>
                Mais antigas
              </Link>
            )}
          </nav>
        )}
      </Cartao>
    </>
  );
}

export default function PaginaIdeias({ searchParams }: PageProps<"/liame/ideias">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
