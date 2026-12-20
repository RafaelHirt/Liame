import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeletorAtuacao } from "@/components/atuacao";
import { SeloMarcador } from "@/components/marcador";
import { Cabecalho, Carregando, estiloBotao, Selo } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { alertaPrazo, POR_PAGINA, tomRetorno } from "@/lib/caixa";
import { carregarEstrutura } from "@/lib/estrutura";
import { type Anotacao, contarAnotacoesPrioritarias, listarAnotacoes, listarMarcacoes, listarMarcadores, type Marcacao } from "@/lib/ferramentas";
import { type ControleItem, contarAlertasArea, listarControle } from "@/lib/processos";
import { formatarDia, hojeISO, situacao } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";

export const metadata: Metadata = { title: "Controle de Processos" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const numeroPagina = (v: string | undefined) => Math.max(1, Math.min(10_000, Number.parseInt(v ?? "1", 10) || 1));

function Grupo({ titulo, descricao, testid, dados, hoje, href, link, marcacoes, anotacoes }: {
  titulo: string;
  descricao: string;
  testid: string;
  dados: { itens: ControleItem[]; total: number; pagina: number };
  hoje: string;
  marcacoes: Map<string, Marcacao[]>;
  anotacoes: Map<string, Anotacao>;
  href: (id: string) => string;
  link: (pagina: number) => string;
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
      {itens.length ? (
        <ul className="divide-y divide-linha-2">
          {itens.map((p) => {
            const naoVisto = !p.recebida_em;
            const sit = situacao(p.prazo, null, hoje);
            return (
              <li key={p.id} className="px-5 py-3" data-nup={p.nup} data-recebido={naoVisto ? "nao" : "sim"}>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={href(p.id)}
                    prefetch={false}
                    className={`font-mono hover:underline ${naoVisto ? "font-semibold text-perigo" : "text-info"}`}
                    title={naoVisto ? "Não visualizado na área" : undefined}
                  >
                    {p.nup}
                  </Link>
                  {naoVisto && <Selo tom="perigo">Não visualizado</Selo>}
                  {p.papel === "conhecimento" && <Selo>Conhecimento</Selo>}
                  {p.atribuida_nome && (
                    <span className="text-xs text-tinta-2" data-testid="atribuido">
                      ({p.atribuida_nome})
                    </span>
                  )}
                  {anotacoes.get(p.id)?.prioridade && (
                    <Selo tom="alerta">
                      <span title={anotacoes.get(p.id)?.texto}>Anotação prioritária</span>
                    </Selo>
                  )}
                  {(marcacoes.get(p.id) ?? []).map((m) => (
                    <SeloMarcador key={m.marcador_id} nome={m.nome} cor={m.cor} />
                  ))}
                </div>
                <p className="mt-0.5 text-sm font-medium">{p.assunto}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-apagado">
                  <span>{[p.tipo, p.orgao_sigla, p.numero_documento].filter(Boolean).join(" · ")}</span>
                  <Selo tom={sit.tom}>Prazo do órgão {formatarDia(p.prazo)}</Selo>
                  {p.retorno_data && (
                    <Selo tom={tomRetorno(p.retorno_data, hoje)}>
                      Devolver a {p.retorno_origem} até {formatarDia(p.retorno_data)}
                    </Selo>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-apagado">Nenhum processo.</p>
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

async function Controle({ busca }: { busca: Promise<BuscaBruta> }) {
  const b = await busca;
  const como = primeiro(b.como);
  const meus = primeiro(b.ver) === "meus";
  const marcadorFiltro = primeiro(b.marcador) ?? null;
  const pr = numeroPagina(primeiro(b.pr));
  const pg = numeroPagina(primeiro(b.pg));
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const atuantes = perfisAtuantes(s);

  if (!perfil?.area_id) {
    return (
      <>
        <Cabecalho titulo="Controle de Processos" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Você não está em nenhuma área. O Controle de Processos mostra o que está aberto na área em que você está. Para
          consultar os processos da entidade, use a <Link href="/pesquisa" className="underline">Pesquisa</Link>.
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
  const base = { perfilId: perfil.id, areaId: perfil.area_id, atribuidosA, marcadorId: filtroValido };
  const [recebidos, gerados, alertas, prioritarias, { areas }] = await Promise.all([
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
  const alerta = alertaPrazo(alertas.vencidos, alertas.emRisco);

  const link = (mudar: { como?: string; meus?: boolean; pr?: number; pg?: number; marcador?: string | null }) => {
    // O perfil resolvido vai sempre no link: navegar não troca a área em que a pessoa está.
    const final = { como: perfil.id, meus, pr: 1, pg: 1, marcador: filtroValido, ...mudar };
    const u = new URLSearchParams();
    if (final.como) u.set("como", final.como);
    if (final.meus) u.set("ver", "meus");
    if (final.marcador) u.set("marcador", final.marcador);
    if (final.pr > 1) u.set("pr", String(final.pr));
    if (final.pg > 1) u.set("pg", String(final.pg));
    const qs = u.toString();
    return qs ? `/processos?${qs}` : "/processos";
  };
  const hrefProcesso = (id: string) => `/processos/${id}?como=${perfil.id}`;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Cabecalho
          contexto={caminhoDe(perfil)}
          titulo="Controle de Processos"
          descricao="Processos abertos na sua área. Em vermelho, os que ninguém da área abriu ainda: abrir registra o recebimento."
        />
        <Link href={`/processos/novo?como=${perfil.id}`} className={estiloBotao}>
          Iniciar processo
        </Link>
      </div>
      <SeletorAtuacao perfis={atuantes} atual={perfil} caminhoDe={caminhoDe} href={(id) => link({ como: id, meus, marcador: null })} />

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

      <nav aria-label="Filtros" className="mb-4 flex flex-wrap gap-2">
        {[
          { rotulo: "Todos os processos", ativo: !meus, href: link({ meus: false }) },
          { rotulo: "Atribuídos a mim", ativo: meus, href: link({ meus: true }) },
        ].map((f) => (
          <Link
            key={f.rotulo}
            href={f.href}
            aria-current={f.ativo ? "true" : undefined}
            className="rounded-full border border-linha bg-cartao px-3 py-1.5 text-sm aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white"
          >
            {f.rotulo}
          </Link>
        ))}
        {marcadores.length > 0 && (
          <span className="ml-2 flex flex-wrap items-center gap-2" data-testid="filtro-marcador">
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
      </nav>

      <div className="grid gap-6 xl:grid-cols-2">
        <Grupo
          titulo="Recebidos"
          descricao="Vieram de outras áreas"
          testid="recebidos"
          dados={recebidos}
          hoje={hoje}
          href={hrefProcesso}
          marcacoes={porProcesso}
          anotacoes={anotacaoDe}
          link={(n) => link({ pr: n, pg })}
        />
        <Grupo
          titulo="Gerados"
          descricao="Iniciados pela sua área"
          testid="gerados"
          dados={gerados}
          hoje={hoje}
          href={hrefProcesso}
          marcacoes={porProcesso}
          anotacoes={anotacaoDe}
          link={(n) => link({ pr, pg: n })}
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
