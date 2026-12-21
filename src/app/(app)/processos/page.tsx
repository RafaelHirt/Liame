import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { SeloMarcador } from "@/components/marcador";
import { Cabecalho, Carregando, estiloBotao, Selo, Vazio } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { alertaPrazo, POR_PAGINA } from "@/lib/caixa";
import { carregarEstrutura } from "@/lib/estrutura";
import { type Anotacao, contarAnotacoesPrioritarias, listarAnotacoes, listarMarcacoes, listarMarcadores, type Marcacao } from "@/lib/ferramentas";
import { formatarData } from "@/lib/formato";
import {
  type ControleItem,
  contarAlertasArea,
  FILTROS_PRAZO,
  type FiltroPrazo,
  listarControle,
  ORDENS_CONTROLE,
  type OrdemControle,
} from "@/lib/processos";
import { diasEntre, formatarDia, hojeISO, indicadoresDePrazo } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Controle de Processos" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const numeroPagina = (v: string | undefined) => Math.max(1, Math.min(10_000, Number.parseInt(v ?? "1", 10) || 1));

const ROTULO_PRAZO: Record<FiltroPrazo, string> = { vencidos: "Vencidos", vence_hoje: "Vencem hoje", proximos: "Próximos 3 dias" };
const ROTULO_ORDEM: Record<OrdemControle, string> = { recebimento: "Recebimento", prazo: "Prazo do órgão", nup: "NUP" };
const TOM_TEXTO = { perigo: "text-perigo", alerta: "text-alerta", marca: "text-marca", neutro: "text-tinta-2" } as const;
const diasParado = (desde: string, hoje: string) => diasEntre(hojeISO(new Date(desde)), hoje);
const LIMIAR_PARADO = 4;

type Contexto = {
  hoje: string;
  marcacoes: Map<string, Marcacao[]>;
  anotacoes: Map<string, Anotacao>;
  nomeDe: (caminho: string) => string | undefined;
  href: (id: string) => string;
};

/** Prazos da área no cartão: o mais urgente primeiro; o órgão e a devolução nunca se misturam. */
function Prazos({ p, hoje }: { p: ControleItem; hoje: string }) {
  const lista = indicadoresDePrazo(p.prazo, p.retorno_data && p.retorno_origem ? { para: p.retorno_origem, data: p.retorno_data } : null, hoje);
  return (
    <span className="flex flex-col gap-0.5" data-testid="prazos">
      {lista.map((i, n) => (
        <span key={i.rotulo} className={n === 0 ? `text-sm font-medium ${TOM_TEXTO[i.tom]}` : "text-xs text-apagado"}>
          {i.rotulo} — {i.texto} <span className="font-mono text-xs font-normal">({formatarDia(i.data)})</span>
        </span>
      ))}
    </span>
  );
}

function Cartao({ p, c }: { p: ControleItem; c: Contexto }) {
  const novo = !p.recebida_em;
  const parado = p.papel === "providencias" ? diasParado(p.parado_desde, c.hoje) : 0;
  const anotacao = c.anotacoes.get(p.id);
  return (
    // Cartão inteiro clicável: o link do NUP se estende sobre o cartão (um só ponto de foco por
    // cartão no teclado). prefetch={false}: abrir registra o recebimento; passar o mouse ou rolar
    // a tela não pode tirar o "Novo na área".
    <li
      className="relative px-5 py-3 focus-within:bg-marca-suave/40 hover:bg-papel"
      data-nup={p.nup}
      data-recebido={novo ? "nao" : "sim"}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={c.href(p.id)}
          prefetch={false}
          className={`font-mono after:absolute after:inset-0 after:content-[''] focus-visible:outline-none ${novo ? "font-semibold text-tinta" : "text-info"}`}
          aria-label={`Abrir processo ${p.nup}: ${p.assunto}${novo ? " (novo na área)" : ""}`}
        >
          {p.nup}
        </Link>
        {novo && <Selo tom="info">Novo na área</Selo>}
        {p.papel === "conhecimento" && <Selo>Conhecimento</Selo>}
        {anotacao?.prioridade && (
          <span className="relative z-10" title={anotacao.texto}>
            <Selo tom="alerta">Anotação prioritária</Selo>
          </span>
        )}
        {(c.marcacoes.get(p.id) ?? []).map((m) => (
          <SeloMarcador key={m.marcador_id} nome={m.nome} cor={m.cor} />
        ))}
      </div>
      <p className="mt-0.5 font-medium">{p.assunto}</p>
      <p className="mt-0.5 text-xs text-apagado">{[p.tipo, p.orgao_sigla, p.numero_documento].filter(Boolean).join(" · ")}</p>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <Prazos p={p} hoje={c.hoje} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
          <dt className="text-apagado">Com quem está</dt>
          <dd className="flex flex-wrap gap-1" data-testid="cartao-com-quem-esta">
            {p.providencias_abertas.length
              ? p.providencias_abertas.map((cam) => (
                  <span key={cam} className="font-mono" title={c.nomeDe(cam)}>
                    {cam}
                  </span>
                ))
              : "—"}
          </dd>
          {p.papel === "providencias" && (
            <>
              <dt className="text-apagado">Responsável</dt>
              <dd data-testid="atribuido">{p.atribuida_nome ?? <span className="text-alerta">Sem responsável</span>}</dd>
            </>
          )}
          {parado >= LIMIAR_PARADO && (
            <>
              <dt className="text-apagado">Parado</dt>
              <dd data-testid="parado">há {parado} dias na área</dd>
            </>
          )}
        </dl>
      </div>
    </li>
  );
}

function Cab({ o, ordem, linkOrdem, children }: {
  o?: OrdemControle;
  ordem: OrdemControle;
  linkOrdem: (o: OrdemControle) => string;
  children: ReactNode;
}) {
  return (
    <th className="px-4 py-2 font-medium" aria-sort={o && o === ordem ? "ascending" : undefined}>
      {o ? (
        <Link href={linkOrdem(o)} className="hover:underline aria-[current=true]:text-tinta" aria-current={o === ordem ? "true" : undefined}>
          {children}
          {o === ordem && " ↓"}
        </Link>
      ) : (
        children
      )}
    </th>
  );
}

function Tabela({ itens, c, ordem, linkOrdem }: { itens: ControleItem[]; c: Contexto; ordem: OrdemControle; linkOrdem: (o: OrdemControle) => string }) {
  const k = { ordem, linkOrdem };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-linha-2 text-left text-xs uppercase tracking-wider text-apagado">
          <tr>
            <Cab o="nup" {...k}>
              Processo
            </Cab>
            <Cab {...k}>Assunto</Cab>
            <Cab {...k}>Com quem está</Cab>
            <Cab {...k}>Responsável</Cab>
            <Cab o="prazo" {...k}>
              Prazo
            </Cab>
            <Cab o="recebimento" {...k}>
              Recebido na área
            </Cab>
          </tr>
        </thead>
        <tbody className="divide-y divide-linha-2">
          {itens.map((p) => (
            <tr key={p.id} className="align-top" data-nup={p.nup} data-recebido={p.recebida_em ? "sim" : "nao"}>
              <td className="px-4 py-2">
                <Link href={c.href(p.id)} prefetch={false} className="font-mono text-info hover:underline">
                  {p.nup}
                </Link>
              </td>
              <td className="px-4 py-2">{p.assunto}</td>
              <td className="px-4 py-2 font-mono text-xs">{p.providencias_abertas.join(", ") || "—"}</td>
              <td className="px-4 py-2 text-xs">{p.papel === "providencias" ? (p.atribuida_nome ?? "Sem responsável") : "Conhecimento"}</td>
              <td className="px-4 py-2">
                <Prazos p={p} hoje={c.hoje} />
              </td>
              <td className="whitespace-nowrap px-4 py-2 text-xs">
                {p.recebida_em ? formatarData(p.recebida_em) : <Selo tom="info">Novo na área</Selo>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Grupo({ titulo, descricao, testid, dados, lista, ordem, linkOrdem, link, c, vazio }: {
  titulo: string;
  descricao: string;
  testid: string;
  dados: { itens: ControleItem[]; total: number; pagina: number };
  lista: boolean;
  ordem: OrdemControle;
  linkOrdem: (o: OrdemControle) => string;
  link: (pagina: number) => string;
  c: Contexto;
  vazio: ReactNode;
}) {
  const { itens, total, pagina } = dados;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  return (
    <section className="min-w-0 rounded-cartao border border-linha bg-cartao" aria-labelledby={`${testid}-titulo`} data-testid={testid}>
      <header className="flex items-baseline justify-between gap-3 border-b border-linha-2 px-5 py-3">
        <h2 id={`${testid}-titulo`} className="text-[13px] font-semibold uppercase tracking-wide text-tinta-2">
          {titulo} <span className="font-mono text-apagado">({total})</span>
        </h2>
        <p className="text-xs text-apagado">{descricao}</p>
      </header>
      {itens.length === 0 ? (
        vazio
      ) : lista ? (
        <Tabela itens={itens} c={c} ordem={ordem} linkOrdem={linkOrdem} />
      ) : (
        <ul className="divide-y divide-linha-2">
          {itens.map((p) => (
            <Cartao key={p.id} p={p} c={c} />
          ))}
        </ul>
      )}
      {total > POR_PAGINA && (
        <nav aria-label={`Páginas de ${titulo}`} className="flex items-center justify-between border-t border-linha-2 px-5 py-3 text-sm">
          <span className="text-apagado" data-testid="paginacao">
            {(pagina - 1) * POR_PAGINA + 1}–{Math.min(pagina * POR_PAGINA, total)} de {total}
          </span>
          <span className="flex gap-2">
            {pagina > 1 && <Link href={link(pagina - 1)} className="rounded-md border border-linha px-3 py-1">Anterior</Link>}
            {pagina < paginas && <Link href={link(pagina + 1)} className="rounded-md border border-linha px-3 py-1">Próxima</Link>}
          </span>
        </nav>
      )}
    </section>
  );
}

const estiloFiltro =
  "rounded-full border border-linha bg-cartao px-3 py-1.5 text-sm aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white";

async function Controle({ busca }: { busca: Promise<BuscaBruta> }) {
  const b = await busca;
  const como = primeiro(b.como);
  const meus = primeiro(b.ver) === "meus";
  const marcadorFiltro = primeiro(b.marcador) ?? null;
  const prazo = FILTROS_PRAZO.find((f) => f === primeiro(b.prazo)) ?? null;
  const lista = primeiro(b.visao) === "lista";
  const ordem: OrdemControle = ORDENS_CONTROLE.find((o) => o === primeiro(b.ordem)) ?? "recebimento";
  const pr = numeroPagina(primeiro(b.pr));
  const pg = numeroPagina(primeiro(b.pg));
  // Fase 2.5a: troca de área pelo menu estando num processo. O Controle mostra o aviso; abrir o
  // processo aqui é decisão da pessoa (clique), e só então registra o recebimento.
  const trocou = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(primeiro(b.trocou) ?? "") ? primeiro(b.trocou)! : null;
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const atuantes = perfisAtuantes(s);

  if (!perfil?.area_id) {
    return (
      <>
        <Cabecalho titulo="Controle de Processos" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Você não está em nenhuma área. O Controle de Processos mostra o que está aberto na área em que você está. Para
          consultar os processos da entidade, use a{" "}
          <Link href={perfil ? `/pesquisa?como=${perfil.id}` : "/pesquisa"} className="underline">
            Pesquisa
          </Link>
          .
        </p>
      </>
    );
  }

  const hoje = hojeISO();
  const atribuidosA = meus ? s.userId : null;
  // Marcadores da área (só ela vê) para o filtro; o filtro por marcador, a contagem e a paginação
  // ficam no banco. Selos e anotações só dos processos da página que está na tela.
  const marcadores = await listarMarcadores(perfil.id);
  const filtroValido = marcadores.find((m) => m.id === marcadorFiltro) ? marcadorFiltro : null;
  const base = { perfilId: perfil.id, areaId: perfil.area_id, atribuidosA, marcadorId: filtroValido, prazo, ordem, hoje };
  const [aqui, recebidos, gerados, alertas, prioritarias, { areas }] = await Promise.all([
    trocou
      ? criarClienteServidor(perfil.id).then((c) =>
          c.from("vw_controle").select("id, nup").eq("id", trocou).eq("area_id", perfil.area_id!).limit(1).maybeSingle(),
        )
      : Promise.resolve({ data: null }),
    listarControle(s.entidade.id, { ...base, origem: "recebido", pagina: pr }),
    listarControle(s.entidade.id, { ...base, origem: "gerado", pagina: pg }),
    contarAlertasArea(s.entidade.id, perfil.id, perfil.area_id, hoje),
    contarAnotacoesPrioritarias(perfil.id),
    carregarEstrutura(s.entidade.id),
  ]);
  const naPagina = [...new Set([...recebidos.itens, ...gerados.itens].map((i) => i.id))];
  const [marcacoes, anotacoes] = await Promise.all([listarMarcacoes(perfil.id, naPagina), listarAnotacoes(perfil.id, naPagina)]);
  const porProcesso = new Map<string, Marcacao[]>();
  for (const m of marcacoes) porProcesso.set(m.processo_id, [...(porProcesso.get(m.processo_id) ?? []), m]);
  const anotacaoDe = new Map<string, Anotacao>(anotacoes.map((a) => [a.processo_id, a]));
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;
  const nomePorCaminho = new Map(areas.map((a) => [a.caminho, a.nome]));
  const alerta = alertaPrazo(alertas);

  type Mudar = {
    como?: string;
    meus?: boolean;
    pr?: number;
    pg?: number;
    marcador?: string | null;
    prazo?: FiltroPrazo | null;
    lista?: boolean;
    ordem?: OrdemControle;
  };
  const link = (mudar: Mudar) => {
    // O perfil resolvido vai sempre no link: navegar não troca a área em que a pessoa está.
    const final = { como: perfil.id, meus, pr: 1, pg: 1, marcador: filtroValido, prazo, lista, ordem, ...mudar };
    const u = new URLSearchParams();
    if (final.como) u.set("como", final.como);
    if (final.meus) u.set("ver", "meus");
    if (final.marcador) u.set("marcador", final.marcador);
    if (final.prazo) u.set("prazo", final.prazo);
    if (final.lista) u.set("visao", "lista");
    if (final.ordem !== "recebimento") u.set("ordem", final.ordem);
    if (final.pr > 1) u.set("pr", String(final.pr));
    if (final.pg > 1) u.set("pg", String(final.pg));
    const qs = u.toString();
    return qs ? `/processos?${qs}` : "/processos";
  };
  // Voltar do processo para este mesmo Controle (área, filtros, visão, ordem e páginas).
  const volta = link({ pr, pg });
  const contexto: Contexto = {
    hoje,
    marcacoes: porProcesso,
    anotacoes: anotacaoDe,
    nomeDe: (c) => nomePorCaminho.get(c),
    href: (id) => `/processos/${id}?${new URLSearchParams({ como: perfil.id, volta })}`,
  };
  const filtrando = meus || !!filtroValido || !!prazo;
  const limpar = (
    <Link href={link({ meus: false, marcador: null, prazo: null })} className="text-marca hover:underline">
      Limpar filtros
    </Link>
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Cabecalho
          contexto={caminhoDe(perfil)}
          titulo="Controle de Processos"
          descricao="Processos abertos na sua área. Os marcados como “Novo na área” ninguém da área abriu ainda: abrir registra o recebimento."
        />
        <Link href={`/processos/novo?como=${perfil.id}`} className={estiloBotao}>
          Iniciar processo
        </Link>
      </div>
      <RegistrarPerfil id={perfil.id} />
      {trocou && (
        <p role="status" className="mb-5 rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="aviso-troca">
          {aqui.data ? (
            <>
              Você trocou para <span className="font-mono">{caminhoDe(perfil)}</span>.{" "}
              <Link href={contexto.href(aqui.data.id)} prefetch={false} className="font-medium underline">
                Abrir {aqui.data.nup} nesta área?
              </Link>
            </>
          ) : (
            <>
              Você trocou para <span className="font-mono">{caminhoDe(perfil)}</span>. Este processo não está disponível na área escolhida.
            </>
          )}
        </p>
      )}
      <SeletorAtuacao perfis={atuantes} atual={perfil} caminhoDe={caminhoDe} href={(id) => link({ como: id, marcador: null })} />

      {(alerta || alertas.retornosVencidos > 0 || prioritarias > 0) && (
        <div className="mb-5 space-y-2">
          {alerta && (
            <p
              role="status"
              className={`rounded-lg px-4 py-3 text-sm ${alerta.tom === "perigo" ? "bg-perigo-suave text-perigo" : "bg-alerta-suave text-alerta"}`}
              data-testid="alerta-prazo"
            >
              <strong>{alerta.destaque}</strong>
              {alerta.complemento && ` ${alerta.complemento}`}
            </p>
          )}
          {alertas.retornosVencidos > 0 && (
            <p role="status" className="rounded-lg bg-perigo-suave px-4 py-3 text-sm text-perigo" data-testid="alerta-retorno">
              <strong>
                {alertas.retornosVencidos === 1
                  ? "1 retorno programado vencido."
                  : `${alertas.retornosVencidos} retornos programados vencidos.`}
              </strong>{" "}
              <Link href={`/retornos?como=${perfil.id}`} className="underline">Ver retornos</Link>
            </p>
          )}
          {prioritarias > 0 && (
            <p role="status" className="rounded-lg bg-alerta-suave px-4 py-3 text-sm text-alerta" data-testid="alerta-anotacao">
              <strong>
                {prioritarias === 1 ? "1 processo aberto na área com anotação prioritária." : `${prioritarias} processos abertos na área com anotação prioritária.`}
              </strong>
            </p>
          )}
        </div>
      )}

      <nav aria-label="Filtros" className="mb-3 flex flex-wrap items-center gap-2">
        {[
          { rotulo: "Todos os processos", ativo: !meus, href: link({ meus: false }) },
          { rotulo: "Atribuídos a mim", ativo: meus, href: link({ meus: true }) },
        ].map((f) => (
          <Link key={f.rotulo} href={f.href} aria-current={f.ativo ? "true" : undefined} className={estiloFiltro}>
            {f.rotulo}
          </Link>
        ))}
        <span className="ml-2 flex flex-wrap items-center gap-2" data-testid="filtro-prazo">
          <span className="text-xs text-apagado">Prazo do órgão:</span>
          {FILTROS_PRAZO.map((f) => (
            <Link
              key={f}
              href={link({ prazo: prazo === f ? null : f })}
              aria-current={prazo === f ? "true" : undefined}
              className={estiloFiltro}
            >
              {ROTULO_PRAZO[f]}
            </Link>
          ))}
        </span>
      </nav>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {marcadores.length > 0 && (
          <span className="flex flex-wrap items-center gap-2" data-testid="filtro-marcador">
            <span className="text-xs text-apagado">Marcador:</span>
            {marcadores.map((m) => (
              <Link
                key={m.id}
                href={link({ marcador: filtroValido === m.id ? null : m.id })}
                aria-current={filtroValido === m.id ? "true" : undefined}
                className="rounded-full aria-[current=true]:ring-2 aria-[current=true]:ring-tinta"
              >
                <SeloMarcador nome={`${m.nome} (${m.em_uso})`} cor={m.cor} />
              </Link>
            ))}
          </span>
        )}
        <nav aria-label="Visão" className="ml-auto flex items-center gap-2 text-sm">
          <Link href={link({ lista: false })} aria-current={!lista ? "true" : undefined} className={estiloFiltro}>
            Cartões
          </Link>
          <Link href={link({ lista: true })} aria-current={lista ? "true" : undefined} className={estiloFiltro}>
            Lista
          </Link>
          {lista && (
            <span className="ml-2 text-xs text-apagado" data-testid="ordem">
              Ordem: {ROTULO_ORDEM[ordem]}
            </span>
          )}
        </nav>
      </div>

      <div className={`grid gap-6 ${lista ? "" : "xl:grid-cols-2"}`}>
        <Grupo
          titulo="Recebidos"
          descricao="Vieram de outras áreas"
          testid="recebidos"
          dados={recebidos}
          lista={lista}
          ordem={ordem}
          linkOrdem={(o) => link({ ordem: o })}
          c={contexto}
          link={(n) => link({ pr: n, pg })}
          vazio={
            <Vazio testid="vazio-recebidos" acao={filtrando ? limpar : undefined}>
              {filtrando
                ? "Nenhum processo recebido neste filtro."
                : "Nenhum processo recebido de outras áreas está aberto aqui. Quando outra área encaminhar um processo para a sua, ele aparece nesta lista como “Novo na área”."}
            </Vazio>
          }
        />
        <Grupo
          titulo="Gerados"
          descricao="Iniciados pela sua área"
          testid="gerados"
          dados={gerados}
          lista={lista}
          ordem={ordem}
          linkOrdem={(o) => link({ ordem: o })}
          c={contexto}
          link={(n) => link({ pr, pg: n })}
          vazio={
            <Vazio
              testid="vazio-gerados"
              acao={
                filtrando ? (
                  limpar
                ) : (
                  <Link href={`/processos/novo?como=${perfil.id}`} className="text-marca hover:underline">
                    Iniciar processo
                  </Link>
                )
              }
            >
              {filtrando
                ? "Nenhum processo gerado neste filtro."
                : "Nenhum processo iniciado pela sua área está aberto aqui. Ao receber um ofício de um órgão, inicie o processo para controlar o prazo."}
            </Vazio>
          }
        />
      </div>
    </>
  );
}

export default function PaginaControle({ searchParams }: PageProps<"/processos">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Controle busca={searchParams} />
    </Suspense>
  );
}
