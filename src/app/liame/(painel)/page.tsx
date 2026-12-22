import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloBotaoSecundario, estiloCampo, Selo, Vazio } from "@/components/ui";
import { type EntidadeResumo, carregarIndicadores, listarEntidades } from "@/lib/liame";
import { ROTULO_SITUACAO, TOM_SITUACAO } from "@/lib/painel-implantacao";
import type { SituacaoEntidade } from "@/lib/sessao";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarEntidade } from "./actions";

export const metadata: Metadata = { title: "Ambiente Liame" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const SITUACOES: SituacaoEntidade[] = ["implantacao", "ativa", "suspensa"];

function Indicador({ rotulo, valor, tom, href, testid }: { rotulo: string; valor: number; tom: string; href?: string; testid: string }) {
  const corpo = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-apagado">{rotulo}</p>
      <p className={`mt-1 text-3xl font-semibold tabular-nums ${tom}`} data-testid={testid}>
        {valor}
      </p>
    </>
  );
  const classe = "block rounded-cartao border border-linha bg-cartao px-4 py-3";
  return href ? (
    <Link href={href} className={`${classe} hover:border-marca`}>
      {corpo}
    </Link>
  ) : (
    <div className={classe}>{corpo}</div>
  );
}

function LinhaEntidade({ e }: { e: EntidadeResumo }) {
  return (
    <li className="relative grid gap-2 px-5 py-3 hover:bg-papel sm:grid-cols-[110px_1fr_auto] sm:items-center" data-entidade={e.sigla}>
      <Link
        href={`/liame/entidades/${e.id}`}
        className="font-mono font-semibold after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
        aria-label={`Abrir ${e.sigla}: ${e.nome}`}
      >
        {e.sigla}
      </Link>
      <div className="min-w-0">
        <p className="truncate">{e.nome}</p>
        <p className="text-xs text-apagado">
          {e.unidades} {e.unidades === 1 ? "unidade" : "unidades"} · {e.areas} {e.areas === 1 ? "área" : "áreas"} ·{" "}
          {e.administradores === 0 ? "sem administrador" : `${e.administradores} ${e.administradores === 1 ? "administrador" : "administradores"}`}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 whitespace-nowrap">
        <Selo tom={TOM_SITUACAO[e.situacao]}>{ROTULO_SITUACAO[e.situacao]}</Selo>
        {e.situacao === "implantacao" && (
          <Selo tom={e.pendentes ? "neutro" : "marca"}>{e.pendentes ? `${e.pendentes} ${e.pendentes === 1 ? "pendência" : "pendências"}` : "pronta para ativar"}</Selo>
        )}
      </div>
    </li>
  );
}

async function Painel({ busca }: { busca: Promise<BuscaBruta> }) {
  await obterSessaoLiame();
  const b = await busca;
  const termo = (primeiro(b.q) ?? "").slice(0, 80);
  const situacao = SITUACOES.find((s) => s === primeiro(b.situacao)) ?? null;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(primeiro(b.pagina) ?? "1", 10) || 1));
  const [ind, lista, pendentes] = await Promise.all([
    carregarIndicadores(),
    listarEntidades({ busca: termo, situacao, pagina }),
    listarEntidades({ situacao: "implantacao", pagina: 1, porPagina: 5 }),
  ]);
  const paginas = Math.max(1, Math.ceil(lista.total / lista.porPagina));
  const link = (mudar: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    const atual: Record<string, string | number | null> = { q: termo || null, situacao, pagina: null, ...mudar };
    for (const [k, v] of Object.entries(atual)) if (v !== null && v !== "" && !(k === "pagina" && v === 1)) p.set(k, String(v));
    const s = p.toString();
    return (s ? `/liame?${s}` : "/liame") as `/liame${string}`;
  };

  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Painel das entidades"
        descricao="Clientes do Liame, implantações em andamento e o que falta em cada uma."
      />

      <section aria-label="Indicadores" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Indicador rotulo="Clientes" valor={ind.total} tom="text-tinta" href="/liame" testid="ind-total" />
        <Indicador rotulo="Em implantação" valor={ind.implantacao} tom="text-alerta" href="/liame?situacao=implantacao" testid="ind-implantacao" />
        <Indicador rotulo="Ativas" valor={ind.ativas} tom="text-marca" href="/liame?situacao=ativa" testid="ind-ativas" />
        <Indicador rotulo="Suspensas" valor={ind.suspensas} tom="text-perigo" href="/liame?situacao=suspensa" testid="ind-suspensas" />
        <Indicador rotulo="Pedidos de tema" valor={ind.pedidos_pendentes} tom="text-info" href="/liame/temas" testid="ind-pedidos" />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Cartao titulo="Entidades">
            <form className="-mt-1 mb-4 flex flex-wrap gap-2" role="search" data-sem-aviso>
              <input
                type="search"
                name="q"
                defaultValue={termo}
                placeholder="Buscar por sigla ou nome"
                aria-label="Buscar entidade por sigla ou nome"
                className={`${estiloCampo} min-w-48 flex-1`}
              />
              <select name="situacao" defaultValue={situacao ?? ""} aria-label="Situação" className={`${estiloCampo} w-auto`}>
                <option value="">Todas as situações</option>
                {SITUACOES.map((s) => (
                  <option key={s} value={s}>
                    {ROTULO_SITUACAO[s]}
                  </option>
                ))}
              </select>
              <button type="submit" className={estiloBotaoSecundario}>
                Filtrar
              </button>
            </form>
            <div className="-mx-5 -mb-5 border-t border-linha-2">
              {lista.itens.length ? (
                <ul className="divide-y divide-linha-2" data-testid="lista-entidades">
                  {lista.itens.map((e) => (
                    <LinhaEntidade key={e.id} e={e} />
                  ))}
                </ul>
              ) : (
                <Vazio testid="vazio-entidades">
                  {termo || situacao ? "Nenhuma entidade neste filtro." : "Nenhuma entidade ainda. Cadastre a primeira ao lado."}
                </Vazio>
              )}
              {lista.total > 0 && (
                <nav aria-label="Páginas" className="flex items-center justify-between gap-3 border-t border-linha-2 px-5 py-3 text-sm">
                  <span className="text-apagado">
                    {lista.total} {lista.total === 1 ? "entidade" : "entidades"} · página {Math.min(pagina, paginas)} de {paginas}
                  </span>
                  <span className="flex gap-2">
                    {pagina > 1 && (
                      <Link href={link({ pagina: pagina - 1 })} className={estiloBotaoSecundario}>
                        Anterior
                      </Link>
                    )}
                    {pagina < paginas && (
                      <Link href={link({ pagina: pagina + 1 })} className={estiloBotaoSecundario}>
                        Próxima
                      </Link>
                    )}
                  </span>
                </nav>
              )}
            </div>
          </Cartao>
        </div>

        <div className="space-y-6">
          <Cartao titulo="Nova entidade">
            <Formulario acao={criarEntidade} rotulo="Criar entidade" aoEnviar="Criando…" className="space-y-3">
              <div className="grid grid-cols-[110px_1fr] gap-2">
                <input name="sigla" required maxLength={12} placeholder="Sigla" aria-label="Sigla da entidade" className={`${estiloCampo} font-mono uppercase`} />
                <input name="nome" required maxLength={200} placeholder="Nome da entidade" aria-label="Nome da entidade" className={estiloCampo} />
              </div>
              <input
                name="cnpj"
                inputMode="numeric"
                maxLength={18}
                placeholder="CNPJ (opcional)"
                aria-label="CNPJ da entidade"
                className={estiloCampo}
              />
              <p className="text-xs text-apagado">Nasce em implantação: só a equipe e a administração da entidade configuram até a ativação.</p>
            </Formulario>
          </Cartao>

          <Cartao titulo="Implantações pendentes">
            {pendentes.itens.length ? (
              <ul className="-my-1 space-y-2" data-testid="implantacoes-pendentes">
                {pendentes.itens.map((e) => (
                  <li key={e.id}>
                    <Link href={`/liame/entidades/${e.id}`} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-papel">
                      <span className="min-w-0">
                        <span className="block font-mono text-sm font-semibold">{e.sigla}</span>
                        <span className="block truncate text-sm text-apagado" title={e.nome}>{e.nome}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap">
                        <Selo tom={e.pendentes ? "alerta" : "marca"}>
                          {e.pendentes ? `${e.pendentes} ${e.pendentes === 1 ? "pendência" : "pendências"}` : "pronta"}
                        </Selo>
                      </span>
                    </Link>
                  </li>
                ))}
                {pendentes.total > pendentes.itens.length && (
                  <li>
                    <Link href="/liame?situacao=implantacao" className="px-2 text-sm text-marca hover:underline">
                      Ver todas ({pendentes.total})
                    </Link>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-apagado">Nenhuma implantação em andamento.</p>
            )}
          </Cartao>
        </div>
      </div>
    </>
  );
}

export default function PaginaLiame({ searchParams }: PageProps<"/liame">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Painel busca={searchParams} />
    </Suspense>
  );
}
