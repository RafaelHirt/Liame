import Link from "next/link";
import { Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { Cabecalho, Caminho, Carregando, Cartao, Selo, Vazio } from "@/components/ui";
import { perfilDeLeitura, perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { POR_PAGINA } from "@/lib/caixa";
import { carregarEstrutura } from "@/lib/estrutura";
import { formatarData, ROTULO_PAPEL } from "@/lib/formato";
import { formatarDia, hojeISO, indicadoresDePrazo, restante, resumoAguardando } from "@/lib/prazo";
import {
  contarAlertas,
  contarPendencias,
  FILTROS_PENDENCIA,
  type FiltroPendencia,
  listarPendencias,
  type PendenciaItem,
} from "@/lib/processos";
import { obterSessao, type Perfil, type Sessao } from "@/lib/sessao";

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const CONTADORES: { grupo: string; itens: { chave: FiltroPendencia; rotulo: string; ajuda: string }[] }[] = [
  {
    grupo: "Prazos",
    itens: [
      { chave: "vencidos", rotulo: "Vencidos", ajuda: "Prazo do órgão antes de hoje" },
      { chave: "vence_hoje", rotulo: "Vencem hoje", ajuda: "Prazo do órgão hoje" },
      { chave: "proximos", rotulo: "Próximos 3 dias", ajuda: "Prazo do órgão de amanhã até daqui a 3 dias" },
      { chave: "para_devolver", rotulo: "Para devolver", ajuda: "Retorno programado que a sua área deve" },
    ],
  },
  {
    grupo: "Organização da área",
    itens: [
      { chave: "novos", rotulo: "Novos na área", ajuda: "Ninguém da área abriu ainda" },
      { chave: "sem_responsavel", rotulo: "Sem responsável", ajuda: "Providências sem pessoa atribuída" },
      { chave: "parados", rotulo: "Parados", ajuda: "Sem ato da área há 4 dias ou mais" },
      { chave: "aguardando", rotulo: "Aguardando retorno", ajuda: "Retorno que a sua área pediu a outra" },
    ],
  },
];
const ROTULO_FILTRO = Object.fromEntries(CONTADORES.flatMap((g) => g.itens.map((i) => [i.chave, i.rotulo]))) as Record<
  FiltroPendencia,
  string
>;
const TOM_CONTADOR: Partial<Record<FiltroPendencia, string>> = {
  vencidos: "text-perigo",
  vence_hoje: "text-alerta",
  proximos: "text-alerta",
  para_devolver: "text-alerta",
};
const TOM_TEXTO = { perigo: "text-perigo", alerta: "text-alerta", marca: "text-marca", neutro: "text-tinta-2" } as const;

function caminhoDoPerfil(s: Sessao, areas: { id: string; caminho: string }[], unidades: { id: string; sigla: string }[]) {
  return (p: Perfil) =>
    areas.find((a) => a.id === p.area_id)?.caminho ??
    (p.unidade_id ? `${s.entidade.sigla}/${unidades.find((u) => u.id === p.unidade_id)?.sigla ?? "?"}` : s.entidade.sigla);
}

function ItemPendencia({ p, hoje, href }: { p: PendenciaItem; hoje: string; href: string }) {
  const aguardo = resumoAguardando(p.aguardando_total, p.aguardando_apos_prazo);
  const prazos = indicadoresDePrazo(
    p.prazo,
    p.devolver_para && p.devolver_data ? { para: p.devolver_para, data: p.devolver_data } : null,
    hoje,
  );
  return (
    <li className="relative px-5 py-3 focus-within:bg-marca-suave/40 hover:bg-papel" data-nup={p.nup}>
      <div className="flex flex-wrap items-center gap-2">
        {/* Item inteiro clicável (link estendido); sem pré-carregamento: abrir registra o recebimento. */}
        <Link
          href={href}
          prefetch={false}
          className="font-mono text-info after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          aria-label={`Abrir processo ${p.nup}: ${p.assunto}`}
        >
          {p.nup}
        </Link>
        {p.novo && <Selo tom="info">Novo na área</Selo>}
        {p.sem_responsavel && <Selo tom="alerta">Sem responsável</Selo>}
        {p.parado && <Selo>Parado</Selo>}
        {p.papel === "conhecimento" && <Selo>Conhecimento</Selo>}
      </div>
      <p className="mt-0.5 font-medium">{p.assunto}</p>
      <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {/* O prazo do órgão aparece sempre, inclusive quando a área só aguarda retorno de outra. */}
        <span className="flex flex-col gap-0.5" data-testid="prazos">
          {prazos.map((i, n) => (
            <span key={i.rotulo} className={n === 0 ? `text-sm font-medium ${TOM_TEXTO[i.tom]}` : "text-apagado"}>
              {i.rotulo} — {i.texto} <span className="font-mono text-xs font-normal">({formatarDia(i.data)})</span>
            </span>
          ))}
        </span>
        {p.aguardando && p.aguardando_de && p.aguardando_data && (
          <span className="text-tinta-2" data-testid="aguardando">
            {/* O mais próximo em destaque; o aviso de prazo considera todos os retornos pendentes. */}
            Aguardando {p.aguardando_de}
            {aguardo.mais && <span className="text-apagado"> ({aguardo.mais})</span>} — {restante(p.aguardando_data, hoje).texto} (
            {formatarDia(p.aguardando_data)})
            {aguardo.aviso && (
              <strong className="block text-alerta" data-testid="retorno-depois-do-prazo">
                {aguardo.aviso}
              </strong>
            )}
          </span>
        )}
        {p.papel === "providencias" && (
          <span className="text-apagado">
            Responsável: <span className="text-tinta-2">{p.atribuida_nome ?? "ninguém"}</span>
          </span>
        )}
        {p.providencias_abertas.length > 0 && (
          <span className="text-apagado">
            Com quem está: <span className="font-mono text-tinta-2">{p.providencias_abertas.join(", ")}</span>
          </span>
        )}
      </div>
    </li>
  );
}

async function PendenciasDaArea({ s, perfil, filtro, pagina, caminho }: {
  s: Sessao;
  perfil: Perfil;
  filtro: FiltroPendencia | null;
  pagina: number;
  caminho: (p: Perfil) => string;
}) {
  const hoje = hojeISO();
  const [contagem, lista] = await Promise.all([contarPendencias(perfil.id), listarPendencias(perfil.id, { filtro, pagina })]);
  const link = (m: { filtro?: FiltroPendencia | null; pagina?: number; como?: string }) => {
    const f = { como: perfil.id, filtro, pagina: 1, ...m };
    const u = new URLSearchParams({ como: f.como });
    if (f.filtro) u.set("filtro", f.filtro);
    if (f.pagina > 1) u.set("pagina", String(f.pagina));
    return `/?${u}`;
  };
  // Voltar do processo para o Início com o mesmo contador e página.
  const volta = link({ pagina: lista.pagina });
  const hrefProcesso = (id: string) => `/processos/${id}?${new URLSearchParams({ como: perfil.id, volta })}`;
  const paginas = Math.max(1, Math.ceil(lista.total / POR_PAGINA));

  return (
    <>
      <RegistrarPerfil id={perfil.id} />
      <SeletorAtuacao perfis={perfisAtuantes(s)} atual={perfil} caminhoDe={caminho} href={(id) => link({ como: id, filtro: null })} />
      <section aria-labelledby="pendencias-titulo" className="mb-6">
        <h2 id="pendencias-titulo" className="mb-3 text-lg font-semibold">
          Pendências da minha área <span className="font-mono text-sm font-normal text-apagado">{caminho(perfil)}</span>
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {CONTADORES.map((g) => (
            <nav key={g.grupo} aria-label={g.grupo} className="rounded-cartao border border-linha bg-cartao p-4">
              <p className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-tinta-2">{g.grupo}</p>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {g.itens.map((c) => {
                  const n = contagem[c.chave];
                  const ativo = filtro === c.chave;
                  return (
                    <li key={c.chave}>
                      <Link
                        href={link({ filtro: ativo ? null : c.chave })}
                        aria-current={ativo ? "true" : undefined}
                        aria-label={`${c.rotulo}: ${n}. ${c.ajuda}`}
                        title={c.ajuda}
                        data-contador={c.chave}
                        className="flex h-full min-h-20 flex-col justify-between rounded-lg border border-linha-2 bg-papel px-3 py-2 hover:border-marca aria-[current=true]:border-tinta aria-[current=true]:bg-cartao aria-[current=true]:ring-1 aria-[current=true]:ring-tinta"
                      >
                        <span className="text-xs text-tinta-2">{c.rotulo}</span>
                        <span
                          className={`text-2xl font-semibold ${n > 0 ? (TOM_CONTADOR[c.chave] ?? "text-tinta") : "text-apagado"}`}
                          data-testid={`contador-${c.chave}`}
                        >
                          {n}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ))}
        </div>
      </section>

      <section className="rounded-cartao border border-linha bg-cartao" aria-labelledby="lista-titulo" data-testid="lista-pendencias">
        <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-linha-2 px-5 py-3">
          <h2 id="lista-titulo" className="text-[13px] font-semibold uppercase tracking-wide text-tinta-2">
            {filtro ? ROTULO_FILTRO[filtro] : "Tudo da área"} <span className="font-mono text-apagado">({lista.total})</span>
          </h2>
          <span className="flex gap-3 text-sm">
            {filtro && (
              <Link href={link({ filtro: null })} className="text-marca hover:underline">
                Ver tudo da área
              </Link>
            )}
            <Link href={`/processos?como=${perfil.id}`} className="text-marca hover:underline">
              Controle de Processos
            </Link>
          </span>
        </header>
        {lista.itens.length ? (
          <ul className="divide-y divide-linha-2">
            {lista.itens.map((p) => (
              <ItemPendencia key={p.id} p={p} hoje={hoje} href={hrefProcesso(p.id)} />
            ))}
          </ul>
        ) : (
          <Vazio
            testid="pendencias-vazio"
            acao={
              <Link href={`/processos/novo?como=${perfil.id}`} className="text-marca hover:underline">
                Iniciar processo
              </Link>
            }
          >
            {filtro
              ? `Nada em “${ROTULO_FILTRO[filtro]}” na sua área agora.`
              : "Nenhuma pendência na sua área agora."}
          </Vazio>
        )}
        {lista.total > POR_PAGINA && (
          <nav aria-label="Páginas das pendências" className="flex items-center justify-between border-t border-linha-2 px-5 py-3 text-sm">
            <span className="text-apagado" data-testid="paginacao">
              {(lista.pagina - 1) * POR_PAGINA + 1}–{Math.min(lista.pagina * POR_PAGINA, lista.total)} de {lista.total}
            </span>
            <span className="flex gap-2">
              {lista.pagina > 1 && (
                <Link href={link({ pagina: lista.pagina - 1 })} className="rounded-md border border-linha px-3 py-1">
                  Anterior
                </Link>
              )}
              {lista.pagina < paginas && (
                <Link href={link({ pagina: lista.pagina + 1 })} className="rounded-md border border-linha px-3 py-1">
                  Próxima
                </Link>
              )}
            </span>
          </nav>
        )}
      </section>
    </>
  );
}

/**
 * Sem área (administração sem área, monitoria): os prazos do que o perfil de consulta vê, no
 * mesmo formato de contadores da área (Pacote Cliente, item 1.10: o Início é igual para todos).
 */
async function ResumoConsulta({ s, perfil, caminho }: { s: Sessao; perfil: Perfil; caminho: (p: Perfil) => string }) {
  const hoje = hojeISO();
  const c = await contarAlertas(s.entidade.id, perfil.id, hoje);
  const pesquisa = (filtro?: string) => `/pesquisa?${new URLSearchParams({ como: perfil.id, ...(filtro ? { filtro } : {}) })}`;
  const numeros: { rotulo: string; n: number; tom: string; ajuda: string }[] = [
    { rotulo: "Vencidos", n: c.vencidos, tom: "text-perigo", ajuda: "Prazo do órgão antes de hoje" },
    { rotulo: "Vencem hoje", n: c.venceHoje, tom: "text-alerta", ajuda: "Prazo do órgão hoje" },
    { rotulo: "Próximos 3 dias", n: c.proximos, tom: "text-alerta", ajuda: "Prazo do órgão de amanhã até daqui a 3 dias" },
  ];
  return (
    <section aria-labelledby="pendencias-titulo" className="mb-6" data-testid="resumo-consulta">
      <RegistrarPerfil id={perfil.id} />
      <h2 id="pendencias-titulo" className="mb-3 text-lg font-semibold">
        Prazos <span className="font-mono text-sm font-normal text-apagado">{caminho(perfil)} · {ROTULO_PAPEL[perfil.papel]}</span>
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <nav aria-label="Prazos" className="rounded-cartao border border-linha bg-cartao p-4">
          <p className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-tinta-2">Prazos</p>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {numeros.map((x) => (
              <li key={x.rotulo}>
                <Link
                  href={pesquisa("risco")}
                  aria-label={`${x.rotulo}: ${x.n}. ${x.ajuda}`}
                  title={x.ajuda}
                  className="flex h-full min-h-20 flex-col justify-between rounded-lg border border-linha-2 bg-papel px-3 py-2 hover:border-marca"
                >
                  <span className="text-xs text-tinta-2">{x.rotulo}</span>
                  <span className={`text-2xl font-semibold ${x.n > 0 ? x.tom : "text-apagado"}`}>{x.n}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link
                href={pesquisa()}
                className="flex h-full min-h-20 flex-col justify-between rounded-lg border border-linha-2 bg-papel px-3 py-2 hover:border-marca"
              >
                <span className="text-xs text-tinta-2">Pesquisa</span>
                <span className="text-sm font-semibold text-marca">Abrir ›</span>
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </section>
  );
}

async function Conteudo({ busca }: { busca: Promise<BuscaBruta> }) {
  const b = await busca;
  const como = primeiro(b.como);
  const filtro = FILTROS_PENDENCIA.find((f) => f === primeiro(b.filtro)) ?? null;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(primeiro(b.pagina) ?? "1", 10) || 1));
  const s = await obterSessao();
  const { unidades, areas, orgaos } = await carregarEstrutura(s.entidade.id);
  const caminho = caminhoDoPerfil(s, areas, unidades);
  const orgaoDe = (id: string | null) => orgaos.find((o) => o.id === id)?.sigla;
  // Com área, as pendências da área em uso; sem área, o resumo do perfil de consulta.
  const atuante = perfilEmUso(s, como);
  const leitura = atuante ? null : perfilDeLeitura(s, como);

  return (
    <>
      <Cabecalho
        contexto={`${s.entidade.sigla} · ${formatarData(new Date())}`}
        titulo={`Olá, ${s.nome.split(" ")[0]}`}
      />
      {atuante ? (
        <PendenciasDaArea s={s} perfil={atuante} filtro={filtro} pagina={pagina} caminho={caminho} />
      ) : (
        leitura && <ResumoConsulta s={s} perfil={leitura} caminho={caminho} />
      )}
      <Cartao titulo="Seus perfis" className="mt-6">
        <ul className="divide-y divide-linha-2" data-testid="perfis">
          {s.perfisNaEntidade.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
              <div>
                <p className="font-medium">{ROTULO_PAPEL[p.papel]}</p>
                <p className="text-sm text-apagado">
                  {p.papel === "ente_publico"
                    ? `Envia demandas como ${orgaoDe(p.orgao_id) ?? "órgão externo"}`
                    : p.papel === "monitor_liame"
                      ? "Acompanha as unidades atribuídas pela Liame"
                      : p.papel === "admin_entidade"
                        ? "Gerencia unidades, áreas e perfis"
                        : "Recebe e trata processos"}
                </p>
              </div>
              <Caminho nome={areas.find((a) => a.id === p.area_id)?.nome}>{caminho(p)}</Caminho>
            </li>
          ))}
        </ul>
      </Cartao>
    </>
  );
}

export default function PaginaInicio({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
