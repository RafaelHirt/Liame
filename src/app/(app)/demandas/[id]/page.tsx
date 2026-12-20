import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SeletorAtuacao } from "@/components/atuacao";
import { Caminho, Carregando, Cartao, Selo } from "@/components/ui";
import { textoAndamento } from "@/lib/andamento";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { formatarData, formatarDataHora } from "@/lib/formato";
import { abrirDocumento, carregarProcesso, type DocumentoItem, ROTULO_DOCUMENTO } from "@/lib/processos";
import { diasEntre, formatarDia, hojeISO, rotuloPrazo, situacao } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { AcoesProcesso } from "./acoes";

export const metadata: Metadata = { title: "Processo" };

type Busca = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Texto do documento aberto. O acesso é registrado (LGPD) antes de mostrar o conteúdo. */
async function Documento({ processoId, doc }: { processoId: string; doc: DocumentoItem }) {
  const texto = await abrirDocumento(processoId, doc.id);
  if (texto === null) return <p className="p-5 text-sm text-apagado">Documento não encontrado.</p>;
  return (
    <article className="px-6 py-5" aria-label={`${ROTULO_DOCUMENTO[doc.tipo]}: ${doc.titulo}`}>
      <p className="mb-4 font-mono text-xs text-apagado">
        {ROTULO_DOCUMENTO[doc.tipo]} · {doc.titulo} · {doc.autor_caminho} · {formatarData(doc.criado_em)}
      </p>
      <div className="whitespace-pre-wrap text-[15px] leading-relaxed" data-testid="texto-documento">
        {texto}
      </div>
      <p className="mt-6 text-[11px] text-apagado">Seu acesso a este documento foi registrado.</p>
    </article>
  );
}

async function Conteudo({ parametros, busca }: { parametros: Promise<{ id: string }>; busca: Promise<Busca> }) {
  const [{ id }, b] = await Promise.all([parametros, busca]);
  if (!UUID.test(id)) notFound();
  const como = primeiro(b.como);
  const s = await obterSessao();
  const [dados, { areas }] = await Promise.all([carregarProcesso(id, s.entidade.id), carregarEstrutura(s.entidade.id)]);
  if (!dados) notFound();
  const { processo: p, documentos, andamento, linhas } = dados;

  const hoje = hojeISO();
  const sit = situacao(p.prazo, p.concluido_em, hoje);
  const atuantes = perfisAtuantes(s);
  const perfil = perfilEmUso(s, como);
  const caminhoDe = (pf: Perfil) => areas.find((a) => a.id === pf.area_id)?.caminho ?? s.entidade.sigla;
  const docAtual = documentos.find((d) => d.id === primeiro(b.doc)) ?? documentos.at(-1);
  const qs = (extra: Record<string, string>) => {
    const u = new URLSearchParams({ ...(como ? { como } : {}), ...extra });
    return `/demandas/${p.id}?${u}`;
  };

  // Permissões para mostrar as ações (o banco revalida cada uma).
  const linha = perfil?.area_id ? linhas.find((l) => l.area_id === perfil.area_id && l.aberta) : undefined;
  const podeComandar =
    !!perfil &&
    (perfil.papel === "admin_entidade" ||
      (perfil.papel === "diretor" && (!perfil.unidade_id || perfil.unidade_id === p.unidade_id)) ||
      linha?.papel === "providencias");
  const diretoria = areas.find((a) => a.unidade_id === p.unidade_id && a.e_diretoria && a.ativa);
  const outrasProvidencias = linhas.some((l) => l.aberta && l.papel === "providencias" && l.area_id !== perfil?.area_id);
  const diretoriaSozinha = linha?.papel === "providencias" && perfil?.area_id === diretoria?.id && !outrasProvidencias;
  const rotuloConcluir = !linha || diretoriaSozinha ? null : linha.papel === "conhecimento" ? "Registrar ciência" : "Concluir nesta área";
  const abertasProv = new Set(linhas.filter((l) => l.aberta && l.papel === "providencias").map((l) => l.area_id));
  const grupos = new Map<string, { id: string; caminho: string; nome: string }[]>();
  for (const a of areas) {
    if (!a.disponivel || abertasProv.has(a.id) || a.id === perfil?.area_id) continue;
    const grupo = a.caminho.split("/").slice(0, -1).join("/");
    grupos.set(grupo, [...(grupos.get(grupo) ?? []), { id: a.id, caminho: a.caminho, nome: a.nome }]);
  }
  const caminhoAtual = perfil ? caminhoDe(perfil) : s.entidade.sigla;
  const respostaPadrao = `Senhor(a),\n\nEm atenção ao ${p.numero_documento ?? "documento recebido"}, encaminhamos as informações solicitadas referentes a: ${p.assunto.toLowerCase()}.\n\nColocamo-nos à disposição.\n\n${perfil?.nome_exibicao ?? s.nome} · ${caminhoAtual}`;
  const parado = p.ultima_movimentacao ? diasEntre(hojeISO(new Date(p.ultima_movimentacao)), hoje) : null;
  const tomBanner = p.concluido_em ? "bg-marca-suave text-marca-escura" : sit.tom === "perigo" ? "bg-perigo-suave text-perigo" : sit.tom === "alerta" ? "bg-alerta-suave text-alerta" : "bg-info-suave text-info";

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={como ? `/demandas?como=${como}` : "/demandas"} className="text-sm text-marca hover:underline">
            ← Demandas
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{p.assunto}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-apagado">
            <span className="font-mono text-info" data-testid="nup">{p.nup}</span>
            <Selo tom="info">{p.orgao_sigla}</Selo>
            {p.numero_documento && <span>{p.numero_documento}</span>}
          </p>
        </div>
        <Selo tom={sit.tom}>{sit.rotulo}</Selo>
      </div>

      <SeletorAtuacao perfis={atuantes} atual={perfil} caminhoDe={caminhoDe} href={(pid) => `/demandas/${p.id}?como=${pid}`} />

      <p className={`mb-6 rounded-lg px-4 py-3 text-sm ${tomBanner}`} data-testid="resumo-processo">
        {p.concluido_em ? (
          <>Resposta registrada em {formatarDia(p.concluido_em)}. Processo concluído.</>
        ) : (
          <>
            Prazo final <strong>{formatarDia(p.prazo)}</strong> ({rotuloPrazo(p.prazo_tipo, p.prazo_dias)}). Providências:{" "}
            {p.providencias.length ? p.providencias.join(", ") : "nenhuma área"}. Conhecimento:{" "}
            {p.conhecimento.length ? p.conhecimento.join(", ") : "—"}.
            {parado !== null && ` Última movimentação há ${parado} ${parado === 1 ? "dia" : "dias"}.`}
          </>
        )}
      </p>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-6">
          <Cartao titulo="Documentos do processo">
            <ul className="-mx-5 -my-5 divide-y divide-linha-2">
              {documentos.map((d) => (
                <li key={d.id}>
                  <Link
                    href={qs({ doc: d.id })}
                    prefetch={false}
                    aria-current={d.id === docAtual?.id ? "true" : undefined}
                    className="block px-5 py-3 hover:bg-papel aria-[current=true]:border-l-2 aria-[current=true]:border-marca aria-[current=true]:bg-marca-suave/60"
                  >
                    <p className="text-sm font-medium">{ROTULO_DOCUMENTO[d.tipo]}</p>
                    <p className="text-xs text-apagado">
                      {d.autor_caminho} · {formatarData(d.criado_em)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </Cartao>
          <Cartao titulo="Dados">
            <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="text-apagado">Tipo</dt>
              <dd>{p.tipo}</dd>
              <dt className="text-apagado">Unidade</dt>
              <dd>{p.unidade_sigla}</dd>
              <dt className="text-apagado">Recebido</dt>
              <dd>{formatarDia(p.recebido_em)}</dd>
              <dt className="text-apagado">Prazo</dt>
              <dd>
                {formatarDia(p.prazo)} <span className="text-apagado">({rotuloPrazo(p.prazo_tipo, p.prazo_dias)})</span>
              </dd>
              {p.objeto && (
                <>
                  <dt className="text-apagado">Objeto</dt>
                  <dd>{p.objeto}</dd>
                </>
              )}
              {p.risco && (
                <>
                  <dt className="text-apagado">Risco</dt>
                  <dd>{p.risco}</dd>
                </>
              )}
            </dl>
          </Cartao>
        </div>

        <div className="min-w-0 space-y-6">
          <section className="rounded-cartao border border-linha bg-cartao">
            {!p.concluido_em && perfil && (
              <AcoesProcesso
                processoId={p.id}
                perfilId={perfil.id}
                caminhoAtual={caminhoAtual}
                podeComandar={podeComandar}
                podeManterAberto={!!linha}
                rotuloConcluir={rotuloConcluir}
                avisoConcluir={diretoriaSozinha ? "Só a diretoria está com o processo: conclua respondendo ao órgão." : null}
                destinos={[...grupos].map(([grupo, lista]) => ({ grupo, areas: lista }))}
                orgao={p.orgao_sigla}
                respostaPadrao={respostaPadrao}
              />
            )}
            {docAtual ? (
              <Suspense key={docAtual.id} fallback={<div className="p-6"><Carregando texto="Abrindo documento…" /></div>}>
                <Documento processoId={p.id} doc={docAtual} />
              </Suspense>
            ) : (
              <p className="p-5 text-sm text-apagado">Sem documentos.</p>
            )}
          </section>

          <Cartao titulo="Andamento">
            <ol className="space-y-4" data-testid="andamento">
              {andamento.map((a) => (
                <li key={a.id} className="relative border-l-2 border-linha pl-4">
                  <p className="text-xs text-apagado">
                    {formatarDataHora(a.criado_em)} · <Caminho>{a.ator === "ia" ? "Liame (IA)" : a.ator_rotulo}</Caminho>
                    {a.usuario_nome && <> · {a.usuario_nome}</>}
                  </p>
                  <p className="mt-1 text-sm">{textoAndamento(a.acao, a.detalhe)}</p>
                </li>
              ))}
            </ol>
          </Cartao>
        </div>
      </div>
    </>
  );
}

export default function PaginaProcesso({ params, searchParams }: PageProps<"/demandas/[id]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo parametros={params} busca={searchParams} />
    </Suspense>
  );
}
