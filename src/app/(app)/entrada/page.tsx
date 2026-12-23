import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Carregando, Cartao, estiloBotao } from "@/components/ui";
import { ABAS, type Entrada, situacaoDaBusca, textoPara, textoSituacao } from "@/lib/entrada";
import { formatarDataHora } from "@/lib/formato";
import { faixaDaPagina, paginaDaBusca } from "@/lib/painel-caixas";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Entrada" };

type Busca = Record<string, string | string[] | undefined>;

/**
 * Entrada do protocolo central (entrada simulada, docs/PLANO-entrada-simulada.md): o que os órgãos
 * enviam cai aqui; o protocolo inicia o processo e escolhe as áreas, ou marca "não é processo".
 * A lista traz só o cabeçalho das mensagens; o texto abre na mensagem (acesso registrado).
 */
async function Conteudo({ busca }: { busca: Promise<Busca> }) {
  const b = await busca;
  const s = await obterSessao();
  const situacao = situacaoDaBusca(b.situacao);
  const pagina = paginaDaBusca(b.pagina);
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("entrada", { p_entidade: s.entidade.id, p_situacao: situacao, p_pagina: pagina });
  if (error?.hint === "simulacao_desligada") {
    return (
      <>
        <Cabecalho titulo="Entrada" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">A entrada simulada não está ligada neste ambiente.</p>
      </>
    );
  }
  if (error) throw new Error("Não foi possível carregar a Entrada.");
  const e = data as Entrada | null;
  if (!e) {
    return (
      <>
        <Cabecalho titulo="Entrada" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">A Entrada é do protocolo central e da administração da entidade.</p>
      </>
    );
  }
  const link = (x: { situacao?: string; pagina?: number }) => {
    const q = new URLSearchParams();
    if (x.situacao && x.situacao !== "nova") q.set("situacao", x.situacao);
    if (x.pagina && x.pagina > 1) q.set("pagina", String(x.pagina));
    const t = q.toString();
    return t ? `/entrada?${t}` : "/entrada";
  };
  const faixa = faixaDaPagina(e);
  const ultima = Math.max(1, Math.ceil(e.total / e.por_pagina));

  return (
    <>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Entrada"
        descricao={
          <>
            O que os órgãos enviam cai aqui. O protocolo ({e.protocolo?.caminho ?? "?"}) confere, inicia o processo e escolhe as áreas.
          </>
        }
      />
      {b.enviada && (
        <p role="status" className="mb-4 rounded-lg bg-marca-suave px-4 py-3 text-sm text-marca-escura">
          Mensagem simulada enviada.
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Situação" className="flex flex-wrap gap-2 text-sm">
          {ABAS.map(([valor, rotulo]) => (
            <Link
              key={valor}
              href={link({ situacao: valor })}
              aria-current={situacao === valor ? "page" : undefined}
              className="rounded-full border border-linha px-3 py-1 aria-[current=page]:border-marca aria-[current=page]:bg-marca-suave"
            >
              {rotulo} · {e.contagem[valor]}
            </Link>
          ))}
        </nav>
        {s.eAdmin && (
          <Link href="/entrada/simular" className={estiloBotao}>
            Simular envio do órgão
          </Link>
        )}
      </div>
      <Cartao>
        {e.itens.length === 0 ? (
          <p className="text-sm text-apagado">{situacao === "nova" ? "Nenhuma mensagem nova." : "Nada aqui."}</p>
        ) : (
          <ul className="divide-y divide-linha-2" data-testid="entrada">
            {e.itens.map((m) => (
              <li key={m.id} className="py-3 text-sm first:pt-0 last:pb-0">
                <p className="flex flex-wrap items-center gap-2">
                  {/* Sem prefetch: abrir a mensagem registra o acesso (I3 da auditoria do PR #18). */}
                  <Link href={`/entrada/${m.id}`} prefetch={false} className="font-medium text-marca underline">
                    {m.assunto}
                  </Link>
                  <span className="text-xs text-apagado">{textoSituacao(m)}</span>
                </p>
                <p className="mt-0.5 text-xs text-apagado">
                  {formatarDataHora(m.recebida_em)} · {m.orgao?.sigla ?? "?"} · {m.remetente_nome} &lt;{m.remetente_email}&gt; · {textoPara(m)}
                  {m.numero_documento && ` · ${m.numero_documento}`}
                </p>
              </li>
            ))}
          </ul>
        )}
        {faixa && (
          <nav aria-label="Páginas" className="mt-3 flex items-center justify-between text-sm text-tinta-2">
            <span>{faixa}</span>
            <span className="flex gap-2">
              {e.pagina > 1 && <Link href={link({ situacao, pagina: e.pagina - 1 })} className="rounded-md border border-linha px-3 py-1.5">Anterior</Link>}
              {e.pagina < ultima && <Link href={link({ situacao, pagina: e.pagina + 1 })} className="rounded-md border border-linha px-3 py-1.5">Próxima</Link>}
            </span>
          </nav>
        )}
      </Cartao>
    </>
  );
}

export default function PaginaEntrada({ searchParams }: PageProps<"/entrada">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
