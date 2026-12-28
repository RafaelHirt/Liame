import { todasAsLinhas } from "@/lib/paginacao";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloCampo, Vazio } from "@/components/ui";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { salvarEnte } from "./actions";
import { ColarOrganograma } from "./colar";

export const metadata: Metadata = { title: "Entes públicos · Ambiente Liame" };

type Ente = { id: string; sigla: string; nome: string; ativo: boolean };
type Setor = { id: string; sigla: string; nome: string; superior_id: string | null; ativo: boolean };

/** Árvore do organograma a partir da lista plana (superior_id). */
function Arvore({ setores, superior = null }: { setores: Setor[]; superior?: string | null }) {
  const filhos = setores.filter((s) => s.superior_id === superior).sort((a, b) => a.sigla.localeCompare(b.sigla));
  if (!filhos.length) return null;
  return (
    <ul className={superior ? "ml-5 border-l border-linha pl-3" : ""}>
      {filhos.map((s) => (
        <li key={s.id} className="py-0.5">
          <span className="font-mono text-xs font-semibold">{s.sigla}</span> <span className="text-sm text-tinta-2">· {s.nome}</span>
          <Arvore setores={setores} superior={s.id} />
        </li>
      ))}
    </ul>
  );
}

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const b = await busca;
  const supabase = await criarClienteServidor();
  // Listas inteiras, página a página (o PostgREST corta em 1.000); falha (null) aparece como aviso.
  const lidos = await todasAsLinhas<Ente>((de, ate) =>
    supabase.from("ente_publico").select("id, sigla, nome, ativo").order("sigla").order("id").range(de, ate),
  ).catch(() => null);
  const entes = lidos ?? [];
  const escolhido = entes.find((e) => e.id === b.ente) ?? entes[0] ?? null;
  const lidosSetores = escolhido
    ? await todasAsLinhas<Setor>((de, ate) =>
        supabase
          .from("ente_setor")
          .select("id, sigla, nome, superior_id, ativo")
          .eq("ente_id", escolhido.id)
          .eq("ativo", true)
          .order("id")
          .range(de, ate),
      ).catch(() => null)
    : [];
  const setores = lidosSetores ?? [];
  const falha = lidos === null || lidosSetores === null;

  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Entes públicos"
        descricao="Órgãos para quem as unidades enviam ofícios. O organograma de cada ente vira a lista do “Para” do ofício nas unidades vinculadas a ele."
      />
      {falha && (
        <p role="alert" className="mb-4 text-sm text-perigo">
          Não foi possível carregar a lista completa. Recarregue a página.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <div className="space-y-6">
          <Cartao titulo="Entes">
            {entes.length ? (
              <ul className="-my-1 divide-y divide-linha-2" data-testid="lista-entes">
                {entes.map((e) => (
                  <li key={e.id}>
                    <Link
                      href={`/liame/entes?ente=${e.id}`}
                      aria-current={e.id === escolhido?.id ? "page" : undefined}
                      className={`block py-2 text-sm ${e.id === escolhido?.id ? "font-semibold text-marca-escura" : "text-tinta"}`}
                    >
                      <span className="font-mono">{e.sigla}</span> · {e.nome}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Vazio testid="sem-entes">Nenhum ente cadastrado.</Vazio>
            )}
          </Cartao>
          <Cartao titulo="Novo ente">
            <Formulario acao={salvarEnte} rotulo="Cadastrar ente">
              <div className="grid gap-3">
                <input name="sigla" required maxLength={23} placeholder="Sigla (ex.: SES-GO)" aria-label="Sigla do ente" className={`${estiloCampo} font-mono uppercase`} />
                <input name="nome" required maxLength={200} placeholder="Nome (ex.: Secretaria de Estado da Saúde)" aria-label="Nome do ente" className={estiloCampo} />
              </div>
            </Formulario>
          </Cartao>
        </div>
        {escolhido && (
          <div className="space-y-6">
            <Cartao titulo={`Organograma · ${escolhido.sigla}`}>
              {setores.length ? (
                <div data-testid="organograma-ente">
                  <Arvore setores={setores} />
                </div>
              ) : (
                <Vazio testid="organograma-vazio">Sem setores. Cole o organograma ao lado.</Vazio>
              )}
            </Cartao>
            <Cartao titulo="Importar setores">
              {/* key: trocar de ente recomeça a caixa (leitura em andamento e texto não passam ao outro ente). */}
              <ColarOrganograma key={escolhido.id} enteId={escolhido.id} />
            </Cartao>
          </div>
        )}
      </div>
    </>
  );
}

export default function PaginaEntes({ searchParams }: PageProps<"/liame/entes">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
