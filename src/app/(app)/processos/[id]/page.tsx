import { todasAsLinhas } from "@/lib/paginacao";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { destinoDaTroca } from "@/lib/troca-area";
import { Caminho, Carregando, Cartao, Selo } from "@/components/ui";
import { textoAndamento } from "@/lib/andamento";
import { eAtuante, perfilDeLeitura } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { carregarRecebimento, competenciaResposta } from "@/lib/recebimento";
import {
  historicoMarcadores,
  acompanhamentoDoProcesso,
  listarAnotacoes,
  listarGrupos,
  listarMarcacoes,
  listarMarcadores,
  listarModelos,
  listarRelacionados,
} from "@/lib/ferramentas";
import { formatarDataHora } from "@/lib/formato";
import { tomRetorno, somarDias } from "@/lib/caixa";
import { proximaAcao } from "@/lib/proxima-acao";
import { rotuloVolta, voltaDoProcesso } from "@/lib/redirecionamento";
import {
  abrirDocumento,
  carregarProcesso,
  type DocumentoItem,
  paradoNaArea,
  pessoasDaArea,
  receberNaArea,
  ROTULO_DOCUMENTO,
} from "@/lib/processos";
import { diasEntre, formatarDia, hojeISO, restante, rotuloPrazo, situacao } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { DocumentoLido } from "@/components/documento-lido";
import { AcoesProcesso } from "./acoes";
import { DocumentosDoProcesso } from "./documentos";
import type { AreaDestino } from "./destinos";
import { FerramentasDaArea } from "./ferramentas";
import { ArvoreProcesso } from "./arvore";
import { Compartilhar } from "./compartilhar";
import { DocumentoAmpliavel } from "./documento-ampliavel";

export const metadata: Metadata = { title: "Processo" };

type Busca = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const formatarDataExtenso = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Texto do documento aberto, em folha (pacote UX). O acesso é registrado (LGPD) antes de mostrar o conteúdo. */
async function Documento({ processoId, doc, perfilId, nup, numero, assunto }: {
  processoId: string;
  doc: DocumentoItem;
  perfilId: string | null;
  nup: string;
  numero: number;
  assunto: string;
}) {
  const aberto = await abrirDocumento(processoId, doc.id, perfilId);
  if (aberto === null) return <p className="p-6 text-sm text-apagado">Documento não encontrado.</p>;
  if ("restrito" in aberto) {
    return (
      <p className="p-6 text-sm text-apagado" data-testid="conteudo-restrito">
        Como no SEI, o conteúdo dos documentos é só das áreas por onde o processo passou, e vale a área em que você está.
        Daqui você vê os dados e o andamento.
      </p>
    );
  }
  const recebido = doc.tipo === "oficio_recebido";
  return (
    <article id="folha-documento" className="px-6 py-6 sm:px-10 sm:py-8" aria-label={`${ROTULO_DOCUMENTO[doc.tipo]}: ${doc.titulo}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-marca pb-4">
        <div>
          <p className="font-bold">{doc.autor_caminho}</p>
          <p className="text-sm text-apagado">{recebido ? "Documento recebido" : (doc.autor_nome ?? ROTULO_DOCUMENTO[doc.tipo])}</p>
        </div>
        <p className="text-sm text-apagado">{formatarDataExtenso(doc.criado_em)}</p>
      </div>
      <h2 className="mt-6 text-xl font-extrabold tracking-[-.02em]">{doc.titulo || ROTULO_DOCUMENTO[doc.tipo]}</h2>
      <dl className="mt-4 grid grid-cols-[80px_1fr] gap-x-4 gap-y-1.5 rounded-lg border border-linha bg-linha-2 px-4 py-3 text-sm">
        <dt className="text-apagado">De</dt>
        <dd className="font-semibold">{doc.autor_caminho}</dd>
        <dt className="text-apagado">Assunto</dt>
        <dd className="font-semibold">{assunto}</dd>
      </dl>
      <div className="mt-6 whitespace-pre-wrap text-[15px] leading-relaxed" data-testid="texto-documento">
        {aberto.conteudo ? <DocumentoLido conteudo={aberto.conteudo} texto={aberto.texto} /> : aberto.texto}
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-linha pt-3 text-sm text-apagado">
        <span data-testid="rodape-documento">
          Processo nº <strong className="font-mono text-tinta">{nup}</strong> · Documento nº {numero}
        </span>
        <span className="text-xs">Seu acesso a este documento foi registrado.</span>
      </div>
    </article>
  );
}

async function Conteudo({ parametros, busca }: { parametros: Promise<{ id: string }>; busca: Promise<Busca> }) {
  const [{ id }, b] = await Promise.all([parametros, busca]);
  if (!UUID.test(id)) notFound();
  const como = primeiro(b.como);
  const s = await obterSessao();
  // Perfil em uso (Fase 2.2): o banco mostra só o que ele vê. Quem age é o perfil com área;
  // os de consulta (administração ou diretoria sem área, monitoria) só veem.
  const leitura = perfilDeLeitura(s, como);
  if (!leitura) notFound();
  const perfil: Perfil | null = eAtuante(leitura) ? leitura : null;
  // Abrir o processo na área em que se está é recebê-lo (tira o vermelho do Controle, como no SEI).
  if (perfil) await receberNaArea(perfil.id, id);
  const [dados, { areas, unidades }, recebimento, competencia] = await Promise.all([
    carregarProcesso(id, s.entidade.id, { id: leitura.id, atuante: !!perfil }),
    carregarEstrutura(s.entidade.id),
    carregarRecebimento(s.entidade.id),
    competenciaResposta(id),
  ]);
  if (!dados) notFound();
  // Ferramentas da área (só a área vê); relacionados aparecem para qualquer perfil que vê o processo.
  // Entrada simulada: a mensagem de origem aparece só para quem confere a Entrada (o banco decide).
  const supabaseOrigem = await criarClienteServidor(leitura.id); // perfil em uso (B2 do PR #20)
  const [relacionados, ferramentas, origem] = await Promise.all([
    listarRelacionados(leitura.id, id),
    perfil
      ? Promise.all([
          listarMarcadores(perfil.id),
          listarMarcacoes(perfil.id, [id]),
          historicoMarcadores(perfil.id, id),
          listarAnotacoes(perfil.id, [id]),
          acompanhamentoDoProcesso(perfil.id, id),
          listarGrupos(perfil.id),
          listarModelos(perfil.id, { tipo: "despacho" }),
          listarModelos(perfil.id, { tipo: "oficio_resposta" }),
        ])
      : null,
    supabaseOrigem
      .rpc("mensagem_do_processo", { p_processo: id })
      .then(({ data }) => (data as { id: string; remetente_nome: string; recebida_em: string } | null) ?? null),
  ]);
  const { processo: p, documentos, andamento, linhas, retornos, rascunhos } = dados;

  const hoje = hojeISO();
  const sit = situacao(p.prazo, p.concluido_em, hoje);
  const caminhoDe = (pf: Perfil) =>
    areas.find((a) => a.id === pf.area_id)?.caminho ??
    (pf.unidade_id ? `${s.entidade.sigla}/${unidades.find((u) => u.id === pf.unidade_id)?.sigla ?? "?"}` : s.entidade.sigla);
  // Na árvore (pacote D), "raiz" é o número do processo: mostra em que áreas ele está aberto.
  const raiz = primeiro(b.doc) === "raiz";
  const docAtual = raiz ? undefined : (documentos.find((d) => d.id === primeiro(b.doc)) ?? documentos.at(-1));
  // Voltar preservando o contexto de origem (só caminhos internos conhecidos; senão, o Controle).
  const volta = voltaDoProcesso(primeiro(b.volta), leitura.id);
  const qs = (extra: Record<string, string>) => {
    // O perfil resolvido vai sempre no link: navegar não troca a área em que a pessoa está.
    const u = new URLSearchParams({ como: leitura.id, ...(primeiro(b.volta) ? { volta } : {}), ...extra });
    return `/processos/${p.id}?${u}`;
  };

  // Permissões para mostrar as ações (o banco revalida cada uma).
  // Como no SEI, quem age é a área em que se está, e só com o processo aberto nela.
  const minhaLinha = perfil?.area_id ? linhas.find((l) => l.area_id === perfil.area_id) : undefined;
  const linha = minhaLinha?.aberta ? minhaLinha : undefined;
  const podeComandar = linha?.papel === "providencias";
  // Competência de resposta (seção 9 do plano): a diretoria ou, sem ninguém nela, a caixa máxima.
  // A regra é do banco; a tela só decide os botões a partir dela.
  const respondePor = competencia?.area_id ?? null;
  const ehQuemResponde = !!perfil?.area_id && perfil.area_id === respondePor;
  const emSubstituicao = ehQuemResponde && competencia?.motivo === "caixa_maxima";
  const outrasProvidencias = linhas.some((l) => l.aberta && l.papel === "providencias" && l.area_id !== perfil?.area_id);
  const diretoriaSozinha = linha?.papel === "providencias" && ehQuemResponde && !outrasProvidencias;
  const rotuloConcluir = !linha || diretoriaSozinha ? null : linha.papel === "conhecimento" ? "Registrar ciência" : "Concluir nesta área";
  const podeResponder = podeComandar && ehQuemResponde;
  // Recebido no lugar de outra caixa, que agora já recebe: destaca "Encaminhar para ..." (sem etapa nova).
  const substituida = minhaLinha?.aberta ? minhaLinha.substitui_area_id : null;
  const voltaPara = substituida ? recebimento.get(substituida)?.efetiva_id : null;
  const encaminharDeVolta = voltaPara && voltaPara !== perfil?.area_id ? areas.find((a) => a.id === voltaPara) ?? null : null;
  const devolver = retornos.filter((r) => r.area_destino_id === perfil?.area_id);
  const pedidos = new Set(devolver.map((r) => r.area_origem_id));
  const abertasProv = new Set(linhas.filter((l) => l.aberta && l.papel === "providencias").map((l) => l.area_id));
  const grupos = new Map<string, AreaDestino[]>();
  for (const a of areas) {
    // Quem pediu o retorno sempre aparece (a devolução vale mesmo com o processo aberto lá).
    if (!a.disponivel || a.id === perfil?.area_id || (abertasProv.has(a.id) && !pedidos.has(a.id))) continue;
    const grupo = a.caminho.split("/").slice(0, -1).join("/");
    // Caixa sem ninguém aparece, com "Vai para" (S1): o banco encaminha para a caixa efetiva.
    const r = recebimento.get(a.id);
    const semPessoas = !!r && r.habilitadas === 0;
    const vaiPara = semPessoas ? (r.efetiva_id ? (areas.find((x) => x.id === r.efetiva_id)?.caminho ?? null) : null) : undefined;
    grupos.set(grupo, [
      ...(grupos.get(grupo) ?? []),
      { id: a.id, caminho: a.caminho, nome: a.nome, devolver: pedidos.has(a.id), semPessoas, vaiPara },
    ]);
  }
  // Pendências que a resposta encerraria (o banco exige justificativa se houver alguma).
  const caminhoArea = (id: string) => areas.find((a) => a.id === id)?.caminho ?? "?";
  const linhaGerada = linhas.find((l) => l.origem === "gerado");
  const geradoEm = linhaGerada ? caminhoArea(linhaGerada.area_id) : null;
  const pendencias = podeResponder
    ? [
        ...linhas
          .filter((l) => l.aberta && l.papel === "providencias" && l.area_id !== perfil?.area_id)
          .map((l) => `Providências abertas em ${caminhoArea(l.area_id)}`)
          .sort(),
        ...retornos.map((r) => `Retorno de ${r.destino_caminho} para ${r.origem_caminho} até ${formatarDia(r.data)}`),
      ]
    : [];
  const comQuem = linhas
    .filter((l) => l.aberta)
    .map((l) => ({ ...l, caminho: caminhoArea(l.area_id) }))
    .sort((a, b) => (a.papel === b.papel ? a.caminho.localeCompare(b.caminho) : a.papel === "providencias" ? -1 : 1));
  // Documentos (Para do ofício: setores do ente da unidade; quem pode assinar): só com a área aberta.
  const [pessoas, paradoDesde, setoresEnte, assinantes] = await Promise.all([
    linha?.recebida_em && perfil ? pessoasDaArea(perfil.id) : null,
    linha && perfil?.area_id ? paradoNaArea(perfil.id, p.id, perfil.area_id) : null,
    // Listas inteiras, página a página (o PostgREST corta em 1.000); falha vira null (≠ lista vazia).
    linha && p.unidade_id
      ? todasAsLinhas<{ id: string; sigla: string; nome: string; caminho: string }>((de, ate) =>
          supabaseOrigem.rpc("setores_do_ente", { p_unidade: p.unidade_id }).order("caminho").order("id").range(de, ate),
        ).catch(() => null)
      : [],
    linha && perfil
      ? todasAsLinhas<{ perfil_id: string; nome: string; caminho: string; mesma_area: boolean }>((de, ate) =>
          supabaseOrigem
            .rpc("pessoas_para_assinar", { p_perfil: perfil.id })
            .order("mesma_area", { ascending: false })
            .order("nome")
            .order("perfil_id")
            .range(de, ate),
        ).catch(() => null)
      : [],
  ]);
  // Próxima ação (seção 1 do PLANO): uma regra pura; aqui só o destaque do botão.
  const acao = proximaAcao({
    concluido: !!p.concluido_em,
    atuante: !!perfil,
    linha: minhaLinha ?? null,
    usuarioId: s.userId,
    devolverPara: devolver.map((r) => r.origem_caminho),
    diretoriaCompetente: ehQuemResponde,
    outrasProvidencias,
    retornosPendentes: retornos.length > 0,
  });
  const nomeArea = (caminho: string) => areas.find((a) => a.caminho === caminho)?.nome;
  const providenciasAbertas = comQuem.filter((l) => l.papel === "providencias");
  const conhecimentoAberto = comQuem.filter((l) => l.papel === "conhecimento");
  const diasParadoArea = paradoDesde ? diasEntre(hojeISO(new Date(paradoDesde)), hoje) : null;
  const prazoOrgao = restante(p.prazo, hoje);
  const devolverMaisUrgente = devolver[0] ?? null;
  const caminhoAtual = perfil ? caminhoDe(perfil) : s.entidade.sigla;
  const parado = p.ultima_movimentacao ? diasEntre(hojeISO(new Date(p.ultima_movimentacao)), hoje) : null;
  const TOM = { perigo: "text-perigo", alerta: "text-alerta", marca: "text-marca", neutro: "text-tinta" } as const;

  const DOT: Record<string, string> = { perigo: "bg-perigo", alerta: "bg-alerta", marca: "bg-marca", info: "bg-info", neutro: "bg-apagado" };
  const CHIP = { perigo: "bg-perigo-suave text-perigo", alerta: "bg-alerta-suave text-alerta", marca: "bg-marca-suave text-marca-escura", neutro: "bg-linha-2 text-tinta-2" } as const;
  const rotuloDado = "mb-1.5 flex items-center gap-2 text-sm text-apagado";
  const cartao = "rounded-xl border border-linha bg-cartao shadow-[0_1px_2px_#142c2810]";

  // Layout do protótipo do Figma (pacote UX): navegação, número e situação, título grande, cartão
  // com os quatro dados, ações soltas, árvore à esquerda e documento em folha, andamento embaixo.
  return (
    <>
      <nav aria-label="Localização" className="mb-2 flex min-h-11 flex-wrap items-center gap-2 text-sm text-apagado">
        <Link href={volta} className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-marca-escura hover:underline" data-testid="voltar">
          ← {rotuloVolta(volta)}
        </Link>
        <span aria-hidden>›</span>
        <span className="font-semibold text-tinta" aria-current="page">{p.numero}</span>
      </nav>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-sm font-bold text-marca" data-testid="nup">{p.numero}</span>
            {p.numero_ente && (
              <span className="font-mono text-xs text-apagado" data-testid="nup-liame" title="Número interno do Liame">
                {p.nup}
              </span>
            )}
            <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-bold ${sit.tom === "neutro" ? "bg-linha-2 text-tinta-2" : sit.tom === "marca" ? "bg-marca-suave text-marca-escura" : sit.tom === "alerta" ? "bg-alerta-suave text-alerta" : sit.tom === "perigo" ? "bg-perigo-suave text-perigo" : "bg-info-suave text-info"}`}>
              <span className={`size-1.5 rounded-full ${DOT[sit.tom] ?? "bg-marca"}`} />
              {sit.rotulo}
            </span>
            {p.numero_documento && <span className="text-sm text-apagado">{p.numero_documento}</span>}
          </div>
          <h1 className="text-[27px] leading-[1.15] font-extrabold tracking-[-.04em] sm:text-[34px]">{p.assunto}</h1>
          {origem && (
            <p className="mt-2 text-sm text-apagado" data-testid="origem-processo">
              Iniciado a partir da{" "}
              <Link href={`/entrada/${origem.id}?como=${leitura.id}`} prefetch={false} className="text-marca underline">
                mensagem de {origem.remetente_nome}
              </Link>{" "}
              recebida em {formatarDataHora(origem.recebida_em)}.
            </p>
          )}
        </div>
        <Compartilhar processoId={p.id} />
      </div>

      <RegistrarPerfil id={leitura.id} />
      {/* Mesma regra do menu no nome: trocar para outra área leva ao Controle dela (não recebe);
          um perfil só de consulta consulta o mesmo processo. */}
      <SeletorAtuacao
        perfis={s.perfisNaEntidade}
        atual={leitura}
        caminhoDe={caminhoDe}
        href={(pid, pf) => destinoDaTroca(`/processos/${p.id}`, pid, { consulta: !eAtuante(pf) })}
      />

      {!perfil && (
        <p className="mb-4 rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          {s.perfisNaEntidade.some(eAtuante)
            ? "Você está consultando sem área: vê os dados e o andamento. Para agir, escolha a área em que está."
            : "Você não está lotado em nenhuma área: vê os dados e o andamento, mas não age no processo."}
        </p>
      )}

      <section className={`${cartao} mb-4`} aria-label="Resumo do processo" data-testid="resumo-processo">
        {p.concluido_em ? (
          <p className="px-4 py-3.5 text-sm font-semibold text-marca-escura">Processo concluído em {formatarDia(p.concluido_em)}.</p>
        ) : (
          <dl className="grid gap-y-3 px-4 py-3.5 sm:grid-cols-2 sm:px-0 xl:grid-cols-[1.05fr_1.5fr_1fr_1fr] xl:divide-x xl:divide-linha">
            <div className="min-w-0 sm:px-4">
              <dt className={rotuloDado}>{p.orgao_sigla ? "Prazo do órgão" : "Prazo"}</dt>
              <dd className="text-sm font-bold" data-testid="prazo-orgao">
                {p.prazo ? (
                  <>
                    <span className="flex flex-wrap items-center gap-2">
                      <span>{formatarDia(p.prazo)}</span>
                      <span className={`inline-flex w-fit items-center rounded-md px-2 py-1 text-xs font-bold ${CHIP[prazoOrgao.tom]}`}>{prazoOrgao.texto}</span>
                    </span>
                    <span className="mt-1 block text-xs font-medium text-apagado">{rotuloPrazo(p.prazo_tipo, p.prazo_dias)}</span>
                  </>
                ) : (
                  <span className="text-apagado">Sem prazo</span>
                )}
              </dd>
            </div>
            <div className="min-w-0 sm:px-4">
              <dt className={rotuloDado}>Origem</dt>
              <dd className="text-sm font-bold wrap-anywhere" data-testid="origem">{p.orgao_sigla ?? "Processo interno"}</dd>
            </div>
            <div className="min-w-0 sm:px-4">
              <dt className={rotuloDado}>Área atual</dt>
              <dd className="flex flex-wrap gap-1 text-sm font-bold" data-testid="providencias">
                {providenciasAbertas.length
                  ? providenciasAbertas.map((l) => (
                      <Caminho key={l.area_id} nome={nomeArea(l.caminho)}>
                        {l.caminho}
                      </Caminho>
                    ))
                  : "nenhuma área"}
              </dd>
            </div>
            <div className="min-w-0 sm:px-4">
              <dt className={rotuloDado}>Responsável</dt>
              <dd className="text-sm font-bold">
                {linha?.papel === "providencias" ? (
                  linha.atribuida_nome ? <span data-testid="atribuido">{linha.atribuida_nome}</span> : <span className="text-alerta">Sem responsável</span>
                ) : providenciasAbertas.length === 1 && providenciasAbertas[0].atribuida_nome ? (
                  providenciasAbertas[0].atribuida_nome
                ) : (
                  <span className="text-apagado">—</span>
                )}
              </dd>
            </div>
          </dl>
        )}
        {/* Dados que só aparecem quando existem: ficam numa linha discreta, sem cartão a mais. */}
        {!p.concluido_em && (devolverMaisUrgente || conhecimentoAberto.length > 0 || diasParadoArea !== null || parado !== null || p.objeto || linha) && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-linha px-4 py-2.5 text-sm text-apagado">
            {linha && (
              <span data-testid="minha-area">
                Aberto na sua área para {linha.papel === "providencias" ? "providências" : "conhecimento"}
                {!linha.recebida_em && " · novo na área"}.
              </span>
            )}
            {devolverMaisUrgente && (
              <span>
                Devolver para {devolver.map((r) => r.origem_caminho).join(", ")}:{" "}
                <strong className={TOM[restante(devolverMaisUrgente.data, hoje).tom]} data-testid="prazo-devolver">
                  {formatarDia(devolverMaisUrgente.data)} — {restante(devolverMaisUrgente.data, hoje).texto}
                </strong>
              </span>
            )}
            {conhecimentoAberto.length > 0 && (
              <span className="flex flex-wrap items-center gap-1">
                Para conhecimento:
                {conhecimentoAberto.map((l) => (
                  <Caminho key={l.area_id} nome={nomeArea(l.caminho)}>
                    {l.caminho}
                  </Caminho>
                ))}
              </span>
            )}
            {diasParadoArea !== null && linha?.papel === "providencias" ? (
              <span>
                Parado na sua área:{" "}
                <strong className="text-tinta" data-testid="parado-area">
                  {diasParadoArea === 0 ? "movimentado hoje" : `há ${diasParadoArea} ${diasParadoArea === 1 ? "dia" : "dias"}`}
                </strong>
              </span>
            ) : (
              parado !== null && <span>Última movimentação: {parado === 0 ? "hoje" : `há ${parado} ${parado === 1 ? "dia" : "dias"}`}</span>
            )}
          </div>
        )}
        {p.objeto && (
          <details className="group border-t border-linha px-4 py-2.5 text-sm">
            <summary className="cursor-pointer list-none">
              <span className="text-apagado">O que o órgão pede: </span>
              <span className="line-clamp-1 inline text-tinta group-open:line-clamp-none">{p.objeto}</span>
              <span className="ml-1 text-xs font-semibold text-marca group-open:hidden">ver mais</span>
            </summary>
          </details>
        )}
      </section>

      {perfil && !linha && !p.concluido_em && (
        <p className="mb-4 text-sm text-apagado" data-testid="fora-da-area">
          {minhaLinha
            ? "O processo já foi concluído na sua área. Se precisar agir de novo, reabra-o."
            : "O processo não está na sua área."}
        </p>
      )}

      {!p.concluido_em && perfil && (
        <AcoesProcesso
          // Outra área (ou outro processo) = outro estado de edição: o formulário recomeça.
          key={`${p.id}:${perfil.id}`}
          processoId={p.id}
          perfilId={perfil.id}
          caminhoAtual={caminhoAtual}
          podeComandar={podeComandar}
          aberto={!!linha}
          podeResponder={podeResponder}
          podeReabrir={!!minhaLinha && !minhaLinha.aberta}
          rotuloConcluir={rotuloConcluir}
          avisoConcluir={
            diretoriaSozinha
              ? emSubstituicao
                ? "Só a sua caixa está com o processo: envie o ofício e conclua o processo."
                : "Só a diretoria está com o processo: envie o ofício e conclua o processo."
              : null
          }
          substituicao={
            emSubstituicao
              ? `Respondendo pelo ${competencia?.unidade_sigla ?? "?"} · ${competencia?.diretoria_id ? "diretoria da unidade sem usuários habilitados" : "unidade sem diretoria definida"}`
              : null
          }
          encaminharDeVolta={encaminharDeVolta ? { id: encaminharDeVolta.id, caminho: encaminharDeVolta.caminho } : null}
          destinos={[...grupos].map(([grupo, lista]) => ({ grupo, areas: lista }))}
          devolverPara={devolver.map((r) => ({ caminho: r.origem_caminho, data: formatarDia(r.data) }))}
          minimoRetorno={somarDias(hoje, 1)}
          pendencias={pendencias}
          atribuicao={pessoas ? { pessoas, atual: linha?.atribuida_a ?? null } : null}
          acao={acao}
        />
      )}

      {!p.concluido_em && perfil && (
        <DocumentosDoProcesso
          key={`docs:${p.id}:${perfil.id}`}
          processoId={p.id}
          perfilId={perfil.id}
          numeroProcesso={p.numero}
          timbre={{ entidade: s.entidade.nome, unidade: unidades.find((u) => u.id === p.unidade_id)?.nome ?? null, area: caminhoAtual }}
          minutas={rascunhos}
          podeIncluir={!!linha}
          falhaListas={setoresEnte === null || assinantes === null}
          setores={(setoresEnte ?? []).map((x) => ({ id: x.id, rotulo: `${x.sigla} · ${x.nome}`, grupo: x.caminho.split("/").slice(0, -1).join("/") }))}
          areas={areas
            .filter((a) => a.disponivel && a.id !== perfil.area_id)
            .map((a) => ({ id: a.id, rotulo: a.caminho, grupo: a.caminho.split("/").slice(0, -1).join("/") }))}
          pessoas={assinantes ?? []}
          documentos={documentos.map((d, i) => ({ id: d.id, titulo: d.titulo || ROTULO_DOCUMENTO[d.tipo], numero: i + 1 }))}
          modelos={{
            despacho: (ferramentas?.[6] ?? []).map(({ id, nome, institucional }) => ({ id, nome, institucional })),
            oficio: (ferramentas?.[7] ?? []).map(({ id, nome, institucional }) => ({ id, nome, institucional })),
          }}
        />
      )}

      {/* A árvore ocupa a coluna inteira e acompanha a rolagem; à direita, documento, andamento e ferramentas. */}
      <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="md:self-stretch">
          <ArvoreProcesso nup={p.numero} documentos={documentos} geradoEm={geradoEm} selecionado={raiz ? "raiz" : (docAtual?.id ?? "")} href={(doc) => `${qs({ doc })}#documento`} />
        </div>

        <div className="min-w-0 space-y-4">
        {/* Documento na altura da tela, com rolagem por dentro (como no SEI): clicar na árvore traz
            a tela até aqui; "Ampliar" abre um painel grande com "Fechar". */}
        <DocumentoAmpliavel
          cabecalho={
            !raiz && docAtual ? (
              <>
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-marca-suave text-marca">
                  <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                    <path d="M5 2.5h6.5l3.5 3.5v11a.5.5 0 0 1-.5.5h-9.5a.5.5 0 0 1-.5-.5v-14a.5.5 0 0 1 .5-.5Z" />
                    <path d="M11.5 2.5V6H15M7.5 10h5M7.5 13h5" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <p className="truncate font-bold">{docAtual.titulo || ROTULO_DOCUMENTO[docAtual.tipo]}</p>
                  <p className="text-sm text-apagado">
                    {ROTULO_DOCUMENTO[docAtual.tipo]} · {formatarDia(docAtual.criado_em)}
                  </p>
                </div>
              </>
            ) : null
          }
        >
          <div className="min-h-0 flex-1 overflow-y-auto bg-linha-2 p-3 sm:p-4">
            <div className="rounded-lg border border-linha bg-cartao shadow-[0_1px_2px_#142c2810]">
                {raiz ? (
                  <div className="px-6 py-6 text-sm sm:px-10" data-testid="raiz-processo">
                    <p className="mb-2 font-medium">
                      {comQuem.length ? "Processo aberto nas áreas:" : p.concluido_em ? "Processo concluído." : "Processo sem área aberta."}
                    </p>
                    <ul className="space-y-1">
                      {comQuem.map((l) => (
                        <li key={l.area_id} data-area={l.caminho}>
                          <span className="font-mono">{l.caminho}</span>{" "}
                          <span className="text-apagado">
                            ({l.papel === "conhecimento" ? "para conhecimento" : l.atribuida_nome ? `atribuído para ${l.atribuida_nome}` : "sem responsável"})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : docAtual ? (
                  <Suspense key={docAtual.id} fallback={<div className="p-6"><Carregando texto="Abrindo documento…" /></div>}>
                    <Documento processoId={p.id} doc={docAtual} perfilId={perfil?.id ?? null} nup={p.numero} numero={documentos.indexOf(docAtual) + 1} assunto={p.assunto} />
                  </Suspense>
                ) : (
                  <p className="p-5 text-sm text-apagado">Sem documentos.</p>
                )}
            </div>
          </div>
        </DocumentoAmpliavel>
          <details id="andamento" className={`${cartao} group scroll-mt-6`}>
            <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-4 hover:bg-linha-2/60 group-open:border-b group-open:border-linha [&::-webkit-details-marker]:hidden">
              <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" className="mt-1.5 shrink-0 text-apagado transition-transform group-open:rotate-90">
                <path d="m7 4 6 6-6 6" />
              </svg>
              <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold">Andamento do processo</h2>
                <span className="rounded-md bg-linha-2 px-2 py-0.5 text-xs font-bold text-apagado">
                  {andamento.length} {andamento.length === 1 ? "registro" : "registros"}
                </span>
              </div>
              <p className="mt-1 text-sm text-apagado">Histórico de recebimentos, envios, atribuições e inclusões de documentos. Clique para abrir.</p>
              </div>
            </summary>
            <ol className="px-5 py-4" data-testid="andamento">
              {andamento.map((a, i) => (
                <li key={a.id} className="relative grid grid-cols-[1fr_auto] gap-x-4 border-l border-linha pb-5 pl-6 last:pb-0">
                  <span aria-hidden className={`absolute top-1.5 -left-[5px] size-2.5 rounded-full ${i === 0 ? "bg-marca" : "bg-[#9cb8af]"}`} />
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{textoAndamento(a.acao, a.detalhe)}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-apagado">
                      {a.usuario_nome && <>{a.usuario_nome} ·</>} <Caminho>{a.ator === "ia" ? "Liame (IA)" : a.ator_rotulo}</Caminho>
                    </p>
                  </div>
                  <time className="text-sm text-apagado" dateTime={a.criado_em}>{formatarDataHora(a.criado_em)}</time>
                </li>
              ))}
            </ol>
          </details>

          {/* Ferramentas da área e dados complementares: fora do molde do Figma, ficam depois do andamento. */}
          <div className="grid items-start gap-4 xl:grid-cols-2">
              {/* S3 da auditoria do PR #24: com a raiz selecionada, o mesmo quadro já está à direita. */}
              {comQuem.length > 0 && !raiz && (
                <Cartao titulo="Com quem está">
                  <ul className="space-y-2 text-sm" data-testid="com-quem-esta">
                    {comQuem.map((l) => (
                      <li key={l.area_id} className="flex flex-wrap items-center gap-2" data-area={l.caminho}>
                        <Caminho nome={nomeArea(l.caminho)}>{l.caminho}</Caminho>
                        {l.papel === "conhecimento" && <Selo>Conhecimento</Selo>}
                        {l.recebida_em ? null : <Selo tom="info">Novo na área</Selo>}
                        {l.papel === "providencias" && (
                          <span className="text-xs text-apagado">{l.atribuida_nome ? `responsável: ${l.atribuida_nome}` : "sem responsável"}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </Cartao>
              )}
              {retornos.length > 0 && (
                <Cartao titulo="Retorno programado">
                  <ul className="space-y-2 text-sm" data-testid="retornos">
                    {retornos.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-2">
                        <Caminho>{r.destino_caminho}</Caminho> devolve a <Caminho>{r.origem_caminho}</Caminho>
                        <Selo tom={tomRetorno(r.data, hoje)}>até {formatarDia(r.data)}</Selo>
                      </li>
                    ))}
                  </ul>
                </Cartao>
              )}
              {ferramentas && perfil ? (
                <FerramentasDaArea
                  key={`${p.id}:${perfil.id}`}
                  processoId={p.id}
                  perfilId={perfil.id}
                  como={leitura.id}
                  aberto={!!linha && !p.concluido_em}
                  marcadores={ferramentas[0]}
                  marcacoes={ferramentas[1]}
                  historico={ferramentas[2]}
                  anotacao={ferramentas[3][0] ?? null}
                  acompanhamento={ferramentas[4][0] ?? null}
                  grupos={ferramentas[5]}
                  relacionados={relacionados}
                />
              ) : (
                relacionados.length > 0 && (
                  <Cartao titulo="Processos relacionados">
                    <ul className="space-y-2 text-sm" data-testid="relacionados">
                      {relacionados.map((r) => (
                        <li key={r.id ?? r.nup} data-relacionado={r.nup}>
                          {r.com_acesso && r.outro_id ? (
                            <Link href={`/processos/${r.outro_id}?como=${leitura.id}`} prefetch={false} className="font-mono text-info hover:underline">
                              {r.nup}
                            </Link>
                          ) : (
                            <span className="font-mono text-apagado">{r.nup} (sem acesso)</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Cartao>
                )
              )}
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
        </div>
      </div>
    </>
  );
}

export default function PaginaProcesso({ params, searchParams }: PageProps<"/processos/[id]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo parametros={params} busca={searchParams} />
    </Suspense>
  );
}
