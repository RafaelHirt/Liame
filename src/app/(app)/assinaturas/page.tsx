import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeletorAtuacao } from "@/components/atuacao";
import { DocumentoLido } from "@/components/documento-lido";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { Cabecalho, Carregando } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import type { ConteudoDocumento } from "@/lib/documento-formatado";
import { carregarEstrutura } from "@/lib/estrutura";
import { mensagemDeErro } from "@/lib/erros";
import { formatarDataHora } from "@/lib/formato";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { AssinarAqui } from "./assinar";

export const metadata: Metadata = { title: "Para assinar" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIPO: Record<string, string> = { despacho: "Despacho", oficio: "Ofício", oficio_resposta: "Ofício de resposta" };

type Pendente = { rascunho_id: string; processo_id: string; numero: string; tipo: string; assunto: string | null; pedida_em: string; pedida_por: string; area: string; versao: number };
type ParaAssinar = {
  id: string;
  tipo: string;
  assunto: string | null;
  texto: string;
  conteudo: ConteudoDocumento | null;
  versao: number;
  autor_nome: string;
  area: string;
  para: string | null;
  numero: string;
  minha_assinada: boolean;
  assinaturas: { nome: string; assinada_em: string | null }[];
};

/** Bloco de assinatura (P1): o que pediram para a pessoa assinar, na área em que ela está. */
async function Assinaturas({ busca }: { busca: Promise<BuscaBruta> }) {
  const b = await busca;
  const s = await obterSessao();
  const perfil = perfilEmUso(s, primeiro(b.como));
  if (!perfil) {
    return (
      <>
        <Cabecalho titulo="Para assinar" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Você não está em nenhuma área. Os pedidos de assinatura chegam à pessoa na área em que ela está.
        </p>
      </>
    );
  }
  const supabase = await criarClienteServidor(perfil.id);
  const aberto = primeiro(b.doc);
  const [lista, { areas }, doc] = await Promise.all([
    supabase.rpc("assinaturas_pendentes", { p_perfil: perfil.id }),
    carregarEstrutura(s.entidade.id),
    aberto && UUID.test(aberto) ? supabase.rpc("minuta_para_assinar", { p_perfil: perfil.id, p_rascunho: aberto }) : null,
  ]);
  const pendentes = (lista.data ?? []) as Pendente[];
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;
  const href = (extra: Record<string, string> = {}) => `/assinaturas?${new URLSearchParams({ como: perfil.id, ...extra })}`;
  const atual = doc && !doc.error ? (doc.data as ParaAssinar) : null;

  return (
    <>
      <Cabecalho contexto={caminhoDe(perfil)} titulo="Para assinar" descricao="Documentos que pediram para você assinar. A assinatura pede a sua senha." />
      <RegistrarPerfil id={perfil.id} />
      <SeletorAtuacao perfis={perfisAtuantes(s)} atual={perfil} caminhoDe={caminhoDe} href={(id) => `/assinaturas?como=${id}`} />
      {lista.error && <p role="alert" className="mb-4 text-sm text-perigo">{mensagemDeErro(lista.error)}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <section className="rounded-xl border border-linha bg-cartao" aria-label="Pedidos de assinatura" data-testid="para-assinar">
          <p className="border-b border-linha px-4 py-2.5 text-sm font-bold">Pedidos ({pendentes.length})</p>
          {pendentes.length ? (
            <ul className="divide-y divide-linha">
              {pendentes.map((p) => (
                <li key={p.rascunho_id}>
                  <Link
                    href={href({ doc: p.rascunho_id })}
                    aria-current={aberto === p.rascunho_id ? "page" : undefined}
                    className="block px-4 py-3 text-sm hover:bg-linha-2 aria-[current=page]:bg-marca-suave"
                  >
                    <span className="block font-semibold">
                      {TIPO[p.tipo] ?? "Documento"} · <span className="font-mono text-xs">{p.numero}</span>
                    </span>
                    <span className="block truncate">{p.assunto ?? "Sem assunto"}</span>
                    <span className="block text-xs text-apagado">
                      Pedido por {p.pedida_por} ({p.area}) em {formatarDataHora(p.pedida_em)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-8 text-center text-sm text-apagado">Nenhum pedido de assinatura.</p>
          )}
        </section>
        <section className="min-w-0 rounded-xl border border-linha bg-cartao" aria-label="Documento para assinar">
          {doc?.error && <p role="alert" className="p-4 text-sm text-perigo">{mensagemDeErro(doc.error)}</p>}
          {atual ? (
            <div>
              <div className="flex flex-wrap items-center gap-3 border-b border-linha px-4 py-3">
                <div className="mr-auto min-w-0">
                  <p className="font-bold">
                    {TIPO[atual.tipo] ?? "Documento"} · {atual.assunto ?? "Sem assunto"}
                  </p>
                  <p className="text-sm text-apagado">
                    Processo nº <span className="font-mono">{atual.numero}</span> · {atual.area} · por {atual.autor_nome}
                    {atual.para ? ` · Para: ${atual.para}` : ""}
                  </p>
                </div>
                {atual.minha_assinada ? (
                  <span className="rounded-full bg-marca-suave px-3 py-1 text-sm font-semibold text-marca-escura">Você já assinou</span>
                ) : (
                  <AssinarAqui perfilId={perfil.id} rascunhoId={atual.id} versao={atual.versao} />
                )}
              </div>
              <div className="bg-linha-2 p-4">
                <article className="mx-auto max-w-[800px] rounded-sm bg-white px-10 py-10 text-[#1a1a1a] shadow-[0_1px_4px_#0002]">
                  <DocumentoLido conteudo={atual.conteudo} texto={atual.texto} />
                  <div className="mt-8 space-y-1 border-t border-[#d6d6d6] pt-3 text-sm">
                    {atual.assinaturas.map((a) => (
                      <p key={a.nome}>{a.assinada_em ? `Assinado por ${a.nome} em ${formatarDataHora(a.assinada_em)}` : `Aguardando a assinatura de ${a.nome}`}</p>
                    ))}
                  </div>
                  <p className="mt-8 border-t border-[#d6d6d6] pt-3 text-center text-xs text-[#555]">Processo nº {atual.numero}</p>
                </article>
              </div>
            </div>
          ) : (
            !doc?.error && <p className="px-4 py-8 text-center text-sm text-apagado">Escolha um pedido para ler e assinar.</p>
          )}
        </section>
      </div>
    </>
  );
}

export default function Pagina({ searchParams }: { searchParams: Promise<BuscaBruta> }) {
  return (
    <Suspense fallback={<Carregando texto="Carregando pedidos de assinatura…" />}>
      <Assinaturas busca={searchParams} />
    </Suspense>
  );
}
