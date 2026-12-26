import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloCampo, Selo, Vazio } from "@/components/ui";
import { CATEGORIAS_IDEIA } from "@/lib/ideias";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { criarIdeia, marcarIdeia } from "./actions";

export const metadata: Metadata = { title: "Caixa de Ideias · Ambiente Liame" };

type Ideia = { id: string; categoria: string; titulo: string; detalhe: string | null; criada_em: string; implementada_em: string | null };

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const feitas = (await busca).aba === "feitas";
  const supabase = await criarClienteServidor();
  const [lista, abertas, implementadas] = await Promise.all([
    feitas
      ? supabase.from("ideia").select("id, categoria, titulo, detalhe, criada_em, implementada_em").not("implementada_em", "is", null).order("implementada_em", { ascending: false })
      : supabase.from("ideia").select("id, categoria, titulo, detalhe, criada_em, implementada_em").is("implementada_em", null).order("criada_em", { ascending: false }),
    supabase.from("ideia").select("id", { count: "exact", head: true }).is("implementada_em", null),
    supabase.from("ideia").select("id", { count: "exact", head: true }).not("implementada_em", "is", null),
  ]);
  if (lista.error) throw new Error("Não foi possível carregar a Caixa de Ideias.");
  const ideias = (lista.data ?? []) as Ideia[];
  const abas = [
    { href: "/liame/ideias" as const, rotulo: "Ideias", n: abertas.count ?? 0, ativa: !feitas },
    { href: "/liame/ideias?aba=feitas" as const, rotulo: "Já implementado", n: implementadas.count ?? 0, ativa: feitas },
  ];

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
            {a.rotulo} <span className="rounded-full bg-papel px-2 py-0.5 text-xs">{a.n}</span>
          </Link>
        ))}
      </nav>

      <Cartao>
        {ideias.length === 0 ? (
          <Vazio>{feitas ? "Nada implementado ainda." : "Nenhuma ideia aberta. Anote a próxima acima."}</Vazio>
        ) : (
          <ul className="-my-2 divide-y divide-linha-2" data-testid="ideias">
            {ideias.map((i) => (
              <li key={i.id} className="flex items-start gap-3 py-3">
                <form action={marcarIdeia}>
                  <input type="hidden" name="id" value={i.id} />
                  <input type="hidden" name="implementada" value={feitas ? "nao" : "sim"} />
                  <button
                    type="submit"
                    aria-label={feitas ? `Voltar para as ideias: ${i.titulo}` : `Marcar como feita: ${i.titulo}`}
                    title={feitas ? "Voltar para as ideias" : "Marcar como feita"}
                    className={`mt-0.5 grid size-6 place-items-center rounded-md border text-sm ${feitas ? "border-marca bg-marca text-white" : "border-linha bg-cartao text-transparent hover:border-marca hover:text-marca"}`}
                  >
                    ✓
                  </button>
                </form>
                <div className="min-w-0 flex-1">
                  <p className={`font-medium ${feitas ? "text-tinta-2" : ""}`}>{i.titulo}</p>
                  {i.detalhe && <p className="mt-0.5 whitespace-pre-line text-sm text-apagado">{i.detalhe}</p>}
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-apagado">
                    <Selo>{CATEGORIAS_IDEIA[i.categoria] ?? i.categoria}</Selo>
                    {feitas && i.implementada_em ? `Implementado em ${data(i.implementada_em)} · anotada em ${data(i.criada_em)}` : `Anotada em ${data(i.criada_em)}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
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
