import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Caminho, Carregando, Cartao, Selo } from "@/components/ui";
import { formatarDataHora } from "@/lib/formato";
import {
  NOME_PAINEL,
  rotuloDoFiltro,
  unidadesDoFiltro,
  type Pagina,
  type PainelCaixas,
  faixaDaPagina,
  linkPainel,
  paginaDaBusca,
  pendenciasDaCaixa,
  textoAbertos,
} from "@/lib/painel-caixas";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: NOME_PAINEL };

type Busca = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/** Navegação de uma lista paginada no banco (50 por página). */
function Paginas({ p, testid, link }: { p: Pagina<unknown>; testid: string; link: (pagina: number) => string }) {
  const faixa = faixaDaPagina(p);
  if (!faixa) return null;
  const ultima = Math.ceil(p.total / p.por_pagina);
  return (
    <nav aria-label="Páginas" className="mt-3 flex items-center justify-between text-sm text-tinta-2">
      <span data-testid={testid}>{faixa}</span>
      <span className="flex gap-2">
        {p.pagina > 1 && (
          <Link href={link(p.pagina - 1)} className="rounded-md border border-linha bg-cartao px-3 py-1.5">
            Anterior
          </Link>
        )}
        {p.pagina < ultima && (
          <Link href={link(p.pagina + 1)} className="rounded-md border border-linha bg-cartao px-3 py-1.5">
            Próxima
          </Link>
        )}
      </span>
    </nav>
  );
}

/**
 * Painel das caixas sem usuários habilitados (seção 6 do PLANO-caixa-sem-ninguem): administração da entidade e,
 * nas unidades que acompanham, monitoras. Nada se move sozinho: o painel mostra; mover é tramitar,
 * processo a processo, por quem está com ele (sem operação em lote nesta fase).
 */
async function Conteudo({ busca }: { busca: Promise<Busca> }) {
  const b = await busca;
  const s = await obterSessao();
  const supabase = await criarClienteServidor();
  const unidadeFiltro = typeof b.unidade === "string" && UUID.test(b.unidade) ? b.unidade : null;
  const pagSub = paginaDaBusca(b.sub);
  const pagNao = paginaDaBusca(b.nao);
  const { data, error } = await supabase.rpc("painel_caixas", {
    p_entidade: s.entidade.id,
    p_unidade: unidadeFiltro,
    p_pagina_sub: pagSub,
    p_pagina_nao: pagNao,
  });
  if (error) throw new Error("Não foi possível carregar o painel das caixas.");
  const painel = data as PainelCaixas | null;
  if (!painel) {
    return (
      <>
        <Cabecalho contexto={s.entidade.sigla} titulo={NOME_PAINEL} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          Este painel é da administração da entidade e das monitoras, nas unidades que acompanham.
        </p>
      </>
    );
  }
  const caixas = [...painel.caixas].sort((x, y) => (pendenciasDaCaixa(y) > 0 ? 1 : 0) - (pendenciasDaCaixa(x) > 0 ? 1 : 0));
  const resumo = painel.resumo_unidades;
  const filtradas = painel.substituicoes.itens;
  const filtro = unidadesDoFiltro(painel);
  const siglaFiltro = filtro.find((u) => u.id === unidadeFiltro)?.sigla;
  const aqui = linkPainel({ unidade: unidadeFiltro, sub: pagSub, nao: pagNao });

  return (
    <>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo={NOME_PAINEL}
        descricao="Uma caixa sem usuários habilitados não recebe: o que iria para ela vai para a área de cima. Os processos que já estavam nela não se movem sozinhos."
      />
      <div className="space-y-6">
        <Cartao titulo="Caixas agora">
          {caixas.length === 0 ? (
            <p className="text-sm text-apagado">Todas as caixas ativas têm usuários habilitados.</p>
          ) : (
            <ul className="divide-y divide-linha-2" data-testid="caixas-vazias">
              {caixas.map((c) => (
                <li key={c.area.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0" data-caminho={c.area.caminho}>
                  <Caminho>{c.area.caminho}</Caminho>
                  <span className="text-sm">{c.area.nome}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {textoAbertos(c) && <Selo tom="alerta">{textoAbertos(c)}</Selo>}
                    {c.vencidos > 0 && <Selo tom="perigo">{plural(c.vencidos, "providência vencida", "providências vencidas")}</Selo>}
                    {c.aguardando_retorno > 0 && (
                      <Selo tom="neutro">{plural(c.aguardando_retorno, "retorno aguardado", "retornos aguardados")}</Selo>
                    )}
                    {c.para_devolver > 0 && <Selo tom="neutro">{plural(c.para_devolver, "retorno a devolver", "retornos a devolver")}</Selo>}
                    {pendenciasDaCaixa(c) === 0 && <Selo tom="neutro">Sem pendências</Selo>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {s.eAdmin && caixas.some((c) => c.providencias + c.ciencia > 0) && (
            <p className="mt-3 text-xs text-apagado">
              Para tirar processos de uma caixa vazia, cadastre alguém nela em{" "}
              <Link href="/usuarios" className="text-marca underline">
                Usuários e perfis
              </Link>{" "}
              ou use “Redistribuir” em{" "}
              <Link href="/estrutura" className="text-marca underline">
                Unidades e áreas
              </Link>
              .
            </p>
          )}
        </Cartao>

        {(filtro.length > 0 || unidadeFiltro) && (
          <nav aria-label="Filtrar por unidade" className="flex flex-wrap gap-2 text-sm" data-testid="filtro-unidades">
            <Link
              href={linkPainel({})}
              aria-current={!unidadeFiltro ? "page" : undefined}
              className="rounded-full border border-linha px-3 py-1 aria-[current=page]:border-marca aria-[current=page]:bg-marca-suave"
            >
              Todas
            </Link>
            {filtro.map((u) => (
              <Link
                key={u.id}
                href={linkPainel({ unidade: u.id })}
                aria-current={unidadeFiltro === u.id ? "page" : undefined}
                className="rounded-full border border-linha px-3 py-1 aria-[current=page]:border-marca aria-[current=page]:bg-marca-suave"
              >
                {rotuloDoFiltro(u)}
              </Link>
            ))}
          </nav>
        )}

        <Cartao titulo="Recebidos no lugar de outra caixa">
          {resumo.length === 0 && !unidadeFiltro ? (
            <p className="text-sm text-apagado">Nenhum processo aberto foi recebido em substituição.</p>
          ) : (
            <>
              {filtradas.length === 0 && <p className="text-sm text-apagado">Nenhum processo desta unidade foi recebido em substituição.</p>}
              <ul className="divide-y divide-linha-2" data-testid="substituicoes">
                {filtradas.map((x) => (
                  <li key={`${x.processo_id}:${x.caixa.id}`} className="py-2.5 text-sm first:pt-0 last:pb-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link href={`/processos/${x.processo_id}?volta=${encodeURIComponent(aqui)}`} className="font-mono text-marca underline">
                        {x.nup}
                      </Link>
                      <span className="truncate">{x.assunto}</span>
                      {x.vencido && <Selo tom="perigo">Vencido</Selo>}
                    </p>
                    <p className="mt-0.5 text-xs text-apagado">
                      Em <span className="font-mono">{x.caixa.caminho}</span>, no lugar de{" "}
                      <span className="font-mono">{x.no_lugar_de?.caminho ?? "?"}</span>
                      {x.iria_agora ? (
                        <>
                          {" "}
                          · já pode ir para <span className="font-mono">{x.iria_agora.caminho}</span>
                        </>
                      ) : (
                        " · a caixa de origem continua sem usuários habilitados"
                      )}
                    </p>
                  </li>
                ))}
              </ul>
              <Paginas
                p={painel.substituicoes}
                testid="paginacao-substituicoes"
                link={(n) => linkPainel({ unidade: unidadeFiltro, sub: n, nao: pagNao })}
              />
              {siglaFiltro && (
                <p className="mt-3 text-xs text-apagado">
                  Só os processos recebidos no lugar de caixas do {siglaFiltro}. Quem está com o processo o encaminha pela tela do processo.
                </p>
              )}
            </>
          )}
        </Cartao>

        <Cartao titulo="Envios que não puderam ser entregues">
          {painel.nao_entregues.total === 0 ? (
            <p className="text-sm text-apagado">{siglaFiltro ? `Nenhum no ${siglaFiltro}.` : "Nenhum."}</p>
          ) : (
            <ul className="divide-y divide-linha-2" data-testid="nao-entregues">
              {painel.nao_entregues.itens.map((x) => (
                <li key={x.processo_id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/processos/${x.processo_id}?volta=${encodeURIComponent(aqui)}`} className="font-mono text-marca underline">
                      {x.nup}
                    </Link>
                    <span className="truncate">{x.assunto}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-apagado">
                    {formatarDataHora(x.em)} · enviado por <span className="font-mono">{x.origem}</span> para{" "}
                    {(x.pretendidas ?? []).map((p) => p.caminho ?? p.sigla ?? "?").join(", ")}: nem a caixa nem as de cima tinham usuários
                    habilitados. A área de origem continua com o processo aberto.
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Paginas
            p={painel.nao_entregues}
            testid="paginacao-nao-entregues"
            link={(n) => linkPainel({ unidade: unidadeFiltro, sub: pagSub, nao: n })}
          />
        </Cartao>
      </div>
    </>
  );
}

export default function PaginaCaixas({ searchParams }: PageProps<"/caixas">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
