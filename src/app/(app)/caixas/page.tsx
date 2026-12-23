import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Caminho, Carregando, Cartao, Selo } from "@/components/ui";
import { formatarDataHora } from "@/lib/formato";
import { type PainelCaixas, pendenciasDaCaixa, resumoPorUnidade, substituicoesDaUnidade } from "@/lib/painel-caixas";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Caixas sem ninguém" };

type Busca = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/**
 * Painel das caixas sem ninguém (seção 6 do PLANO-caixa-sem-ninguem): administração da entidade e,
 * nas unidades que acompanham, monitoras. Nada se move sozinho: o painel mostra; mover é tramitar,
 * processo a processo, por quem está com ele (sem operação em lote nesta fase).
 */
async function Conteudo({ busca }: { busca: Promise<Busca> }) {
  const b = await busca;
  const s = await obterSessao();
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("painel_caixas", { p_entidade: s.entidade.id });
  if (error) throw new Error("Não foi possível carregar o painel das caixas.");
  const painel = data as PainelCaixas | null;
  if (!painel) {
    return (
      <>
        <Cabecalho contexto={s.entidade.sigla} titulo="Caixas sem ninguém" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          Este painel é da administração da entidade e das monitoras, nas unidades que acompanham.
        </p>
      </>
    );
  }
  const unidadeFiltro = typeof b.unidade === "string" && UUID.test(b.unidade) ? b.unidade : null;
  const caixas = [...painel.caixas].sort((x, y) => (pendenciasDaCaixa(y) > 0 ? 1 : 0) - (pendenciasDaCaixa(x) > 0 ? 1 : 0));
  const resumo = resumoPorUnidade(substituicoesDaUnidade(painel.substituicoes, null));
  const filtradas = substituicoesDaUnidade(painel.substituicoes, unidadeFiltro);
  const siglaFiltro = resumo.find((u) => u.id === unidadeFiltro)?.sigla;

  return (
    <>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Caixas sem ninguém"
        descricao="Uma caixa sem pessoas habilitadas não recebe: o que iria para ela vai para a área de cima. Os processos que já estavam nela não se movem sozinhos."
      />
      <div className="space-y-6">
        <Cartao titulo="Caixas sem pessoas habilitadas">
          {caixas.length === 0 ? (
            <p className="text-sm text-apagado">Todas as caixas ativas têm pessoas habilitadas.</p>
          ) : (
            <ul className="divide-y divide-linha-2" data-testid="caixas-vazias">
              {caixas.map((c) => (
                <li key={c.area.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0" data-caminho={c.area.caminho}>
                  <Caminho>{c.area.caminho}</Caminho>
                  <span className="text-sm">{c.area.nome}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {c.abertos > 0 && <Selo tom="alerta">{plural(c.abertos, "processo aberto", "processos abertos")}</Selo>}
                    {c.vencidos > 0 && <Selo tom="perigo">{plural(c.vencidos, "vencido", "vencidos")}</Selo>}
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
          {s.eAdmin && caixas.some((c) => c.abertos > 0) && (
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

        <Cartao titulo="Recebidos no lugar de outra caixa">
          {resumo.length === 0 ? (
            <p className="text-sm text-apagado">Nenhum processo aberto foi recebido em substituição.</p>
          ) : (
            <>
              <nav aria-label="Filtrar por unidade" className="mb-3 flex flex-wrap gap-2 text-sm">
                <Link
                  href="/caixas"
                  aria-current={!unidadeFiltro ? "page" : undefined}
                  className="rounded-full border border-linha px-3 py-1 aria-[current=page]:border-marca aria-[current=page]:bg-marca-suave"
                >
                  Todas
                </Link>
                {resumo.map((u) => (
                  <Link
                    key={u.id}
                    href={`/caixas?unidade=${u.id}`}
                    aria-current={unidadeFiltro === u.id ? "page" : undefined}
                    className="rounded-full border border-linha px-3 py-1 aria-[current=page]:border-marca aria-[current=page]:bg-marca-suave"
                  >
                    {u.sigla} · {u.total}
                    {u.prontos > 0 && ` (${u.prontos} já podem voltar)`}
                  </Link>
                ))}
              </nav>
              <ul className="divide-y divide-linha-2" data-testid="substituicoes">
                {filtradas.map((x) => (
                  <li key={`${x.processo_id}:${x.caixa.id}`} className="py-2.5 text-sm first:pt-0 last:pb-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link href={`/processos/${x.processo_id}?volta=${encodeURIComponent(`/caixas${unidadeFiltro ? `?unidade=${unidadeFiltro}` : ""}`)}`} className="font-mono text-marca underline">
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
                        " · a caixa de origem continua sem pessoas habilitadas"
                      )}
                    </p>
                  </li>
                ))}
              </ul>
              {siglaFiltro && (
                <p className="mt-3 text-xs text-apagado">
                  Só os processos recebidos no lugar de caixas do {siglaFiltro}. Quem está com o processo o encaminha pela tela do processo.
                </p>
              )}
            </>
          )}
        </Cartao>

        <Cartao titulo="Envios que não puderam ser entregues">
          {painel.nao_entregues.length === 0 ? (
            <p className="text-sm text-apagado">Nenhum.</p>
          ) : (
            <ul className="divide-y divide-linha-2" data-testid="nao-entregues">
              {painel.nao_entregues.map((x) => (
                <li key={x.processo_id} className="py-2.5 text-sm first:pt-0 last:pb-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/processos/${x.processo_id}?volta=%2Fcaixas`} className="font-mono text-marca underline">
                      {x.nup}
                    </Link>
                    <span className="truncate">{x.assunto}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-apagado">
                    {formatarDataHora(x.em)} · enviado por <span className="font-mono">{x.origem}</span> para{" "}
                    {(x.pretendidas ?? []).map((p) => p.caminho ?? p.sigla ?? "?").join(", ")}: nem a caixa nem as de cima tinham pessoas
                    habilitadas. O processo continua na origem.
                  </p>
                </li>
              ))}
            </ul>
          )}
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
