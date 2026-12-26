import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { SeloMarcador } from "@/components/marcador";
import { Cabecalho, Carregando, estiloBotao, Selo, Vazio } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { POR_PAGINA } from "@/lib/caixa";
import { carregarEstrutura } from "@/lib/estrutura";
import { type Anotacao, contarAnotacoesPrioritarias, listarAnotacoes, listarMarcacoes, listarMarcadores, type Marcacao } from "@/lib/ferramentas";
import { formatarData } from "@/lib/formato";
import { ABAS_CAIXA, type AbaConsulta, abaAberta, comQuemEsta, enderecoAntigo, FILTROS_RAPIDOS, type FiltroConsulta, lerConsulta } from "@/lib/caixa-abas";
import {
  contarAlertasArea,
  contarCaixa,
  type ItemCaixa,
  listarCaixa,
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

const TESTID_ABA: Record<AbaConsulta, string> = { entrada: "recebidos", gerados: "gerados", encaminhados: "encaminhados", todos: "todos", abertos: "abertos" };
const ROTULO_ORDEM: Record<OrdemControle, string> = { recebimento: "Recebimento", prazo: "Prazo do órgão", nup: "NUP" };
const TOM_TEXTO = { perigo: "text-perigo", alerta: "text-alerta", marca: "text-marca", neutro: "text-tinta-2" } as const;
const diasParado = (desde: string, hoje: string) => diasEntre(hojeISO(new Date(desde)), hoje);
const LIMIAR_PARADO = 4;

type Contexto = {
  hoje: string;
  /** Caminho da área em uso: não se repete em "Com quem está". */
  propria: string;
  marcacoes: Map<string, Marcacao[]>;
  anotacoes: Map<string, Anotacao>;
  nomeDe: (caminho: string) => string | undefined;
  href: (id: string) => string;
};

/** Prazos da área no cartão: o mais urgente primeiro; o órgão e a devolução nunca se misturam. */
function Prazos({ p, hoje }: { p: ItemCaixa; hoje: string }) {
  // Respondido: o prazo do órgão já foi cumprido; nada de vermelho (vermelho só para atraso).
  if (p.concluido_em) {
    return (
      <span className="text-sm text-apagado" data-testid="prazos">
        {/* concluido_em é date, gravado com o dia de São Paulo (privado.hoje()): sem conversão de fuso. */}
        Respondido em {formatarDia(p.concluido_em)}
      </span>
    );
  }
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

function Cartao({ p, c, aba }: { p: ItemCaixa; c: Contexto; aba: AbaConsulta }) {
  const naArea = p.aberta ?? true;
  const novo = naArea && !p.recebida_em;
  const parado = naArea && p.papel === "providencias" && p.parado_desde ? diasParado(p.parado_desde, c.hoje) : 0;
  const anotacao = c.anotacoes.get(p.id);
  const comQuem = comQuemEsta(p.providencias_abertas, c.propria);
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
        {(aba === "todos" || aba === "abertos") && <Selo>{naArea ? (p.origem === "gerado" ? "Gerado" : "Entrada") : p.encaminhado ? "Encaminhado" : "Concluído na área"}</Selo>}
        {p.concluido_em && <Selo>Respondido</Selo>}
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
      {/* Só o órgão e o número do documento: a própria área não se repete na linha. */}
      <p className="mt-0.5 text-xs text-apagado" data-testid="cartao-origem">
        {[p.orgao_sigla, p.numero_documento].filter(Boolean).join(" · ")}
      </p>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <Prazos p={p} hoje={c.hoje} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs">
          {p.encaminhado && p.enviado_para && (
            <>
              <dt className="text-apagado">Enviado para</dt>
              <dd className="font-mono" data-testid="enviado-para">
                {p.enviado_para.join(", ")}
                {p.enviado_em && <span className="font-sans text-apagado"> · {formatarData(p.enviado_em)}</span>}
              </dd>
            </>
          )}
          {p.aguardando_data && p.aguardando_de && (
            <>
              <dt className="text-apagado">Aguardando</dt>
              <dd>
                <span className="font-mono">{p.aguardando_de}</span> até {formatarDia(p.aguardando_data)}
              </dd>
            </>
          )}
          {comQuem.length > 0 && (
            <>
              <dt className="text-apagado">Com quem está</dt>
              <dd className="flex flex-wrap gap-1" data-testid="cartao-com-quem-esta">
                {comQuem.map((cam) => (
                  <span key={cam} className="font-mono" title={c.nomeDe(cam)}>
                    {cam}
                  </span>
                ))}
              </dd>
            </>
          )}
          {naArea && p.papel === "providencias" && (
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

function Tabela({ itens, c, ordem, linkOrdem, aba }: { itens: ItemCaixa[]; c: Contexto; ordem: OrdemControle; linkOrdem: (o: OrdemControle) => string; aba: AbaConsulta }) {
  const k = { ordem, linkOrdem };
  const enviados = aba === "encaminhados";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-linha-2 text-left text-xs uppercase tracking-wider text-apagado">
          <tr>
            <Cab o="nup" {...k}>
              Processo
            </Cab>
            <Cab {...k}>Assunto</Cab>
            <Cab {...k}>{enviados ? "Enviado para" : "Com quem está"}</Cab>
            <Cab {...k}>Responsável</Cab>
            <Cab o="prazo" {...k}>
              Prazo
            </Cab>
            <Cab o="recebimento" {...k}>
              {enviados ? "Enviado em" : "Recebido na área"}
            </Cab>
          </tr>
        </thead>
        <tbody className="divide-y divide-linha-2">
          {itens.map((p) => {
            const naArea = p.aberta ?? true;
            return (
              <tr key={p.id} className="align-top" data-nup={p.nup} data-recebido={!naArea || p.recebida_em ? "sim" : "nao"}>
                <td className="px-4 py-2">
                  <Link href={c.href(p.id)} prefetch={false} className="font-mono text-info hover:underline">
                    {p.nup}
                  </Link>
                </td>
                <td className="px-4 py-2">{p.assunto}</td>
                <td className="px-4 py-2 font-mono text-xs">
                  {(enviados ? (p.enviado_para ?? []) : comQuemEsta(p.providencias_abertas, c.propria)).join(", ") || "—"}
                </td>
                <td className="px-4 py-2 text-xs">
                  {!naArea ? "—" : p.papel === "providencias" ? (p.atribuida_nome ?? "Sem responsável") : "Conhecimento"}
                </td>
                <td className="px-4 py-2">
                  <Prazos p={p} hoje={c.hoje} />
                </td>
                <td className="whitespace-nowrap px-4 py-2 text-xs">
                  {enviados ? (
                    p.enviado_em ? formatarData(p.enviado_em) : "—"
                  ) : p.recebida_em || !naArea ? (
                    p.recebida_em ? formatarData(p.recebida_em) : "—"
                  ) : (
                    <Selo tom="info">Novo na área</Selo>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const estiloFiltro =
  "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-linha bg-cartao px-3 text-sm font-semibold text-tinta-2 hover:bg-papel aria-[current=true]:border-marca aria-[current=true]:bg-marca-suave aria-[current=true]:text-marca-escura";
const estiloContagem = "rounded bg-papel px-1.5 font-mono text-xs font-bold text-apagado";

async function Controle({ busca }: { busca: Promise<BuscaBruta> }) {
  const bruta = await busca;
  const b = Object.fromEntries(Object.entries(bruta).map(([k, v]) => [k, primeiro(v)]));
  const como = b.como;
  const { aba, filtro, meus } = lerConsulta(b);
  // Endereço antigo do Controle: abas, filtros e "Limpar filtros" levam ao endereço atual.
  const abaNova = aba === "abertos" ? "entrada" : aba;
  const marcadorFiltro = b.marcador ?? null;
  const lista = b.visao === "lista";
  const ordem: OrdemControle = ORDENS_CONTROLE.find((o) => o === b.ordem) ?? "recebimento";
  const pagina = numeroPagina(b.pagina);
  // Fase 2.5a: troca de área pelo menu estando num processo. O Controle mostra o aviso; abrir o
  // processo aqui é decisão da pessoa (clique), e só então registra o recebimento.
  const trocou = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.trocou ?? "") ? b.trocou! : null;
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const atuantes = perfisAtuantes(s);

  if (!perfil?.area_id) {
    return (
      <>
        <Cabecalho titulo="Controle de Processos" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Sem área em uso.{" "}
          <Link href={perfil ? `/pesquisa?como=${perfil.id}` : "/pesquisa"} className="underline">
            Abrir a Pesquisa
          </Link>
        </p>
      </>
    );
  }

  const hoje = hojeISO();
  // Marcadores são da caixa: o filtro por marcador só vale na Entrada e em Gerados (o que está aberto na área).
  const marcadores = abaAberta(aba) ? await listarMarcadores(perfil.id) : [];
  const filtroMarcador = marcadores.find((m) => m.id === marcadorFiltro) ? marcadorFiltro : null;
  const opcoes = { perfilId: perfil.id, areaId: perfil.area_id, userId: s.userId, aba, filtro, meus, marcadorId: filtroMarcador, hoje };
  const [aqui, dados, contagem, alertas, prioritarias, { areas }] = await Promise.all([
    trocou
      ? criarClienteServidor(perfil.id).then((c) =>
          c.from("vw_controle").select("id, nup").eq("id", trocou).eq("area_id", perfil.area_id!).limit(1).maybeSingle(),
        )
      : Promise.resolve({ data: null }),
    listarCaixa(s.entidade.id, { ...opcoes, pagina, ordem }),
    contarCaixa(s.entidade.id, opcoes),
    contarAlertasArea(s.entidade.id, perfil.id, perfil.area_id, hoje),
    contarAnotacoesPrioritarias(perfil.id),
    carregarEstrutura(s.entidade.id),
  ]);
  const naPagina = dados.itens.map((i) => i.id);
  const [marcacoes, anotacoes] = await Promise.all([
    abaAberta(aba) ? listarMarcacoes(perfil.id, naPagina) : Promise.resolve([]),
    listarAnotacoes(perfil.id, naPagina),
  ]);
  const porProcesso = new Map<string, Marcacao[]>();
  for (const m of marcacoes) porProcesso.set(m.processo_id, [...(porProcesso.get(m.processo_id) ?? []), m]);
  const anotacaoDe = new Map<string, Anotacao>(anotacoes.map((a) => [a.processo_id, a]));
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;
  const nomePorCaminho = new Map(areas.map((a) => [a.caminho, a.nome]));

  type Mudar = { como?: string; aba?: AbaConsulta; filtro?: FiltroConsulta | null; marcador?: string | null; lista?: boolean; ordem?: OrdemControle; pagina?: number };
  const link = (mudar: Mudar) => {
    // O perfil resolvido vai sempre no link: navegar não troca a área em que a pessoa está.
    const f = { como: perfil.id, aba, filtro, marcador: filtroMarcador, lista, ordem, pagina: 1, ...mudar };
    const u = new URLSearchParams();
    if (f.como) u.set("como", f.como);
    if (f.aba === "abertos") for (const [k, v] of Object.entries(enderecoAntigo({ aba: f.aba, filtro: f.filtro, meus }))) u.set(k, v);
    else {
      if (f.aba !== "entrada") u.set("caixa", f.aba);
      if (f.filtro) u.set("filtro", f.filtro);
    }
    if (f.marcador) u.set("marcador", f.marcador);
    if (f.lista) u.set("visao", "lista");
    if (f.ordem !== "recebimento") u.set("ordem", f.ordem);
    if (f.pagina > 1) u.set("pagina", String(f.pagina));
    const qs = u.toString();
    return qs ? `/processos?${qs}` : "/processos";
  };
  // Voltar do processo para esta mesma caixa (aba, filtro, visão, ordem e página).
  const volta = link({ pagina: dados.pagina });
  const contexto: Contexto = {
    hoje,
    propria: caminhoDe(perfil),
    marcacoes: porProcesso,
    anotacoes: anotacaoDe,
    nomeDe: (c) => nomePorCaminho.get(c),
    href: (id) => `/processos/${id}?${new URLSearchParams({ como: perfil.id, volta })}`,
  };
  const filtrando = !!filtro || meus || !!filtroMarcador;
  const rotuloAba = aba === "abertos" ? "Na área" : ABAS_CAIXA.find((a) => a.chave === aba)!.rotulo;
  const paginas = Math.max(1, Math.ceil(dados.total / POR_PAGINA));

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Cabecalho contexto={caminhoDe(perfil)} titulo="Controle de Processos" />
        <Link href={`/processos/novo?como=${perfil.id}`} className={estiloBotao} data-testid="iniciar-processo">
          + Iniciar processo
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

      <div className="mb-5 rounded-cartao border border-linha bg-cartao">
        <nav aria-label="Caixa" className="flex flex-wrap gap-1 border-b border-linha-2 bg-papel/60 p-2" data-testid="abas-caixa">
          {ABAS_CAIXA.map((a) => (
            <Link
              key={a.chave}
              href={link({ aba: a.chave, filtro: aba === "abertos" ? null : filtro, marcador: abaAberta(a.chave) ? filtroMarcador : null })}
              aria-current={a.chave === aba ? "page" : undefined}
              data-aba={a.chave}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold text-tinta-2 hover:bg-cartao aria-[current=page]:bg-cartao aria-[current=page]:text-tinta aria-[current=page]:shadow-[0_1px_2px_#142c2818] aria-[current=page]:ring-1 aria-[current=page]:ring-linha"
            >
              {a.rotulo}
              <span className={estiloContagem} data-testid={`contagem-aba-${a.chave}`}>
                {contagem.abas[a.chave]}
              </span>
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2 p-3">
          <nav aria-label="Filtros" className="flex flex-wrap items-center gap-2" data-testid="filtros-caixa">
            {FILTROS_RAPIDOS.map((f) => (
              <Link
                key={f.chave}
                href={link({ aba: abaNova, filtro: aba !== "abertos" && filtro === f.chave ? null : f.chave })}
                aria-current={aba !== "abertos" && filtro === f.chave ? "true" : undefined}
                className={estiloFiltro}
              >
                {f.rotulo}
                <span
                  className={`${estiloContagem} ${f.chave === "vencidos" && contagem.filtros.vencidos > 0 ? "bg-perigo-suave text-perigo" : ""}`}
                  data-testid={`contagem-${f.chave}`}
                >
                  {contagem.filtros[f.chave]}
                </span>
              </Link>
            ))}
            {/* Avisos como contadores, sem faixas de texto (pacote UX: menos frases soltas). */}
            {alertas.retornosVencidos > 0 && (
              <Link href={`/retornos?como=${perfil.id}`} className={`${estiloFiltro} border-perigo/30 text-perigo`} data-testid="alerta-retorno">
                Retornos vencidos <span className="rounded bg-perigo px-1.5 text-xs font-bold text-sobre-forte">{alertas.retornosVencidos}</span>
              </Link>
            )}
            {prioritarias > 0 && (
              <span className="rounded-lg bg-alerta-suave px-3 py-1.5 text-sm text-alerta" data-testid="alerta-anotacao" title="Processos da área com anotação prioritária">
                Anotação prioritária <span className="ml-1 font-bold">{prioritarias}</span>
              </span>
            )}
          </nav>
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
          {marcadores.length > 0 && (
            <span className="flex w-full flex-wrap items-center gap-2" data-testid="filtro-marcador">
              <span className="text-xs text-apagado">Marcador:</span>
              {marcadores.map((m) => (
                <Link
                  key={m.id}
                  href={link({ marcador: filtroMarcador === m.id ? null : m.id })}
                  aria-current={filtroMarcador === m.id ? "true" : undefined}
                  className="rounded-full aria-[current=true]:ring-2 aria-[current=true]:ring-tinta"
                >
                  <SeloMarcador nome={`${m.nome} (${m.em_uso})`} cor={m.cor} />
                </Link>
              ))}
            </span>
          )}
        </div>
      </div>

      <section className="min-w-0 rounded-cartao border border-linha bg-cartao" aria-labelledby="caixa-titulo" data-testid={TESTID_ABA[aba]}>
        <header className="flex items-baseline justify-between gap-3 border-b border-linha-2 px-5 py-3">
          <h2 id="caixa-titulo" className="font-bold">
            {rotuloAba}
          </h2>
          <span className={estiloContagem}>
            {dados.total} {dados.total === 1 ? "processo" : "processos"}
          </span>
        </header>
        {dados.itens.length === 0 ? (
          <Vazio
            testid={`vazio-${TESTID_ABA[aba]}`}
            acao={
              filtrando ? (
                <Link href={link({ aba: abaNova, filtro: null, marcador: null })} className="text-marca hover:underline">
                  Limpar filtros
                </Link>
              ) : undefined
            }
          >
            {filtrando ? "Nenhum processo neste filtro." : "Nenhum processo."}
          </Vazio>
        ) : lista ? (
          <Tabela itens={dados.itens} c={contexto} ordem={ordem} linkOrdem={(o) => link({ ordem: o })} aba={aba} />
        ) : (
          <ul className="divide-y divide-linha-2">
            {dados.itens.map((p) => (
              <Cartao key={p.id} p={p} c={contexto} aba={aba} />
            ))}
          </ul>
        )}
        {dados.total > POR_PAGINA && (
          <nav aria-label={`Páginas de ${rotuloAba}`} className="flex items-center justify-between border-t border-linha-2 px-5 py-3 text-sm">
            <span className="text-apagado" data-testid="paginacao">
              {(dados.pagina - 1) * POR_PAGINA + 1}–{Math.min(dados.pagina * POR_PAGINA, dados.total)} de {dados.total}
            </span>
            <span className="flex gap-2">
              {dados.pagina > 1 && <Link href={link({ pagina: dados.pagina - 1 })} className="rounded-md border border-linha px-3 py-1">Anterior</Link>}
              {dados.pagina < paginas && <Link href={link({ pagina: dados.pagina + 1 })} className="rounded-md border border-linha px-3 py-1">Próxima</Link>}
            </span>
          </nav>
        )}
      </section>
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
