import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NaoProcesso } from "@/components/entrada/nao-processo";
import { Cabecalho, Carregando, Cartao, estiloBotao } from "@/components/ui";
import { type MensagemAberta, textoPara, textoSituacao } from "@/lib/entrada";
import { comoDe, perfilDaEntrada } from "@/lib/entrada-perfil";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { formatarDataHora } from "@/lib/formato";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Mensagem da Entrada" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mensagem aberta: o banco devolve o texto e registra o acesso na mesma chamada. */
async function Conteudo({ params, busca }: { params: Promise<{ id: string }>; busca: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, b] = await Promise.all([params, busca]);
  if (!UUID.test(id)) notFound();
  const s = await obterSessao();
  // Perfil em uso (B2 da auditoria do PR #20): o mesmo abre, inicia e marca "não é processo".
  const { perfil } = await perfilDaEntrada(s, comoDe(b.como));
  if (!perfil) notFound();
  const supabase = await criarClienteServidor(perfil.id);
  const { data, error } = await supabase.rpc("abrir_mensagem", { p_entidade: s.entidade.id, p_mensagem: id });
  if (error?.hint === "mensagem_invalida") notFound();
  if (error) {
    return (
      <>
        <Cabecalho titulo="Mensagem da Entrada" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          {error.hint === "simulacao_desligada" ? "A entrada simulada não está ligada neste ambiente." : "A Entrada é do protocolo central e da administração da entidade."}
        </p>
      </>
    );
  }
  const m = data as MensagemAberta;

  return (
    <>
      <RegistrarPerfil id={perfil.id} />
      <Link href={`/entrada?como=${perfil.id}`} className="text-sm text-marca hover:underline">← Entrada</Link>
      <Cabecalho contexto={`${s.entidade.sigla} · Entrada`} titulo={m.assunto} />
      <Cartao>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]" data-testid="cabecalho-mensagem">
          <dt className="text-apagado">De</dt>
          <dd>
            {m.remetente_nome} &lt;{m.remetente_email}&gt; · {m.orgao ? `${m.orgao.sigla} · ${m.orgao.nome}` : "?"}
          </dd>
          <dt className="text-apagado">Para</dt>
          <dd>{textoPara(m).replace("Para: ", "")}</dd>
          <dt className="text-apagado">Recebida em</dt>
          <dd>{formatarDataHora(m.recebida_em)}</dd>
          {m.numero_documento && (
            <>
              <dt className="text-apagado">Documento</dt>
              <dd>{m.numero_documento}</dd>
            </>
          )}
          {m.numero_processo_ente && (
            <>
              <dt className="text-apagado">Processo no ente</dt>
              <dd>{m.numero_processo_ente}</dd>
            </>
          )}
          <dt className="text-apagado">Situação</dt>
          <dd data-testid="situacao-mensagem">
            {m.processo ? (
              <Link href={`/processos/${m.processo.id}?como=${perfil.id}`} prefetch={false} className="text-marca underline">{textoSituacao(m)}</Link>
            ) : (
              textoSituacao(m)
            )}
          </dd>
        </dl>
        <pre className="mt-4 whitespace-pre-wrap rounded-lg bg-papel p-4 font-mono text-[13px]" data-testid="texto-mensagem">{m.texto}</pre>
        {m.situacao === "nova" && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            {perfil.area_id ? (
              <Link href={`/processos/novo?mensagem=${m.id}&como=${perfil.id}`} prefetch={false} className={estiloBotao}>
                Iniciar processo
              </Link>
            ) : (
              <p className="text-sm text-apagado">Para iniciar o processo, entre pela área do protocolo.</p>
            )}
            <NaoProcesso perfilId={perfil.id} mensagemId={m.id} />
          </div>
        )}
      </Cartao>
    </>
  );
}

export default function PaginaMensagem({ params, searchParams }: PageProps<"/entrada/[id]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo params={params} busca={searchParams} />
    </Suspense>
  );
}
