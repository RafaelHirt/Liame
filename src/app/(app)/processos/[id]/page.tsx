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
import { formatarData, formatarDataHora } from "@/lib/formato";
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
import { AcoesProcesso } from "./acoes";
import type { AreaDestino } from "./destinos";
import { FerramentasDaArea } from "./ferramentas";
import { ArvoreProcesso } from "./arvore";
import { CopiarLink } from "./copiar-link";

export const metadata: Metadata = { title: "Processo" };

type Busca = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Texto do documento aberto. O acesso é registrado (LGPD) antes de mostrar o conteúdo. */
async function Documento({ processoId, doc, perfilId }: { processoId: string; doc: DocumentoItem; perfilId: string | null }) {
  const aberto = await abrirDocumento(processoId, doc.id, perfilId);
  if (aberto === null) return <p className="p-5 text-sm text-apagado">Documento não encontrado.</p>;
  if ("restrito" in aberto) {
    return (
      <p className="p-5 text-sm text-apagado" data-testid="conteudo-restrito">
        Como no SEI, o conteúdo dos documentos é só das áreas por onde o processo passou, e vale a área em que você está.
        Daqui você vê os dados e o andamento.
      </p>
    );
  }
  return (
    <article className="px-6 py-5" aria-label={`${ROTULO_DOCUMENTO[doc.tipo]}: ${doc.titulo}`}>
      <p className="mb-4 font-mono text-xs text-apagado">
        {ROTULO_DOCUMENTO[doc.tipo]} · {doc.titulo} · {doc.autor_caminho} · {formatarData(doc.criado_em)}
      </p>
      <div className="whitespace-pre-wrap text-[15px] leading-relaxed" data-testid="texto-documento">
        {aberto.texto}
      </div>
      <p className="mt-6 text-[11px] text-apagado">Seu acesso a este documento foi registrado.</p>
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
  const minuta = (tipo: "despacho" | "oficio_resposta") => rascunhos.find((x) => x.tipo === tipo) ?? null;
  // Pendências que a resposta encerraria (o banco exige justificativa se houver alguma).
  const caminhoArea = (id: string) => areas.find((a) => a.id === id)?.caminho ?? "?";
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
  const [pessoas, paradoDesde] = await Promise.all([
    linha?.recebida_em && perfil ? pessoasDaArea(perfil.id) : null,
    linha && perfil?.area_id ? paradoNaArea(perfil.id, p.id, perfil.area_id) : null,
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
  const respostaPadrao = `Senhor(a),\n\nEm atenção ao ${p.numero_documento ?? "documento recebido"}, encaminhamos as informações solicitadas referentes a: ${p.assunto.toLowerCase()}.\n\nColocamo-nos à disposição.\n\n${perfil?.nome_exibicao ?? s.nome} · ${caminhoAtual}`;
  const parado = p.ultima_movimentacao ? diasEntre(hojeISO(new Date(p.ultima_movimentacao)), hoje) : null;
  const TOM = { perigo: "text-perigo", alerta: "text-alerta", marca: "text-marca", neutro: "text-tinta" } as const;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={volta} className="text-sm text-marca hover:underline" data-testid="voltar">
            ← {rotuloVolta(volta)}
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{p.assunto}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-apagado">
            <span className="font-mono text-info" data-testid="nup">{p.nup}</span>
            <Selo tom="info">{p.orgao_sigla}</Selo>
            {p.numero_documento && <span>{p.numero_documento}</span>}
          </p>
          {origem && (
            <p className="mt-1 text-xs text-apagado" data-testid="origem-processo">
              Iniciado a partir da{" "}
              <Link href={`/entrada/${origem.id}?como=${leitura.id}`} prefetch={false} className="text-marca underline">
                mensagem de {origem.remetente_nome}
              </Link>{" "}
              recebida em {formatarDataHora(origem.recebida_em)}.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <CopiarLink processoId={p.id} />
          <Selo tom={sit.tom}>{sit.rotulo}</Selo>
        </div>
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
      {perfil && !linha && !p.concluido_em && (
        <p className="mb-4 text-sm text-apagado" data-testid="fora-da-area">
          {minhaLinha
            ? "O processo já foi concluído na sua área. Se precisar agir de novo, reabra-o."
            : "O processo não está na sua área."}
        </p>
      )}
      {linha && (
        <p className="mb-4 text-sm text-apagado" data-testid="minha-area">
          Aberto na sua área para {linha.papel === "providencias" ? "providências" : "conhecimento"}
          {!linha.recebida_em && " · novo na área"}.
        </p>
      )}

      <section className="mb-6 rounded-cartao border border-linha bg-cartao p-5" aria-label="Resumo do processo" data-testid="resumo-processo">
        {p.objeto && (
          <details className="group mb-4 text-sm">
            <summary className="cursor-pointer list-none">
              <span className="text-xs uppercase tracking-wider text-apagado">O que o órgão pede</span>
              <span className="mt-1 line-clamp-2 block text-tinta group-open:line-clamp-none">{p.objeto}</span>
              <span className="text-xs text-marca group-open:hidden">ver mais</span>
            </summary>
          </details>
        )}
        {p.concluido_em ? (
          <p className="text-sm text-marca-escura">Resposta registrada em {formatarDia(p.concluido_em)}. Processo concluído.</p>
        ) : (
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs text-apagado">Prazo do órgão</dt>
              <dd className={`font-medium ${TOM[prazoOrgao.tom]}`} data-testid="prazo-orgao">
                {formatarDia(p.prazo)} — {prazoOrgao.texto}
                <span className="block text-xs font-normal text-apagado">{rotuloPrazo(p.prazo_tipo, p.prazo_dias)}</span>
              </dd>
            </div>
            {devolverMaisUrgente && (
              <div>
                <dt className="text-xs text-apagado">Devolver para {devolver.map((r) => r.origem_caminho).join(", ")}</dt>
                <dd className={`font-medium ${TOM[restante(devolverMaisUrgente.data, hoje).tom]}`} data-testid="prazo-devolver">
                  {formatarDia(devolverMaisUrgente.data)} — {restante(devolverMaisUrgente.data, hoje).texto}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-apagado">Com quem está</dt>
              <dd className="flex flex-wrap gap-1" data-testid="providencias">
                {providenciasAbertas.length
                  ? providenciasAbertas.map((l) => (
                      <Caminho key={l.area_id} nome={nomeArea(l.caminho)}>
                        {l.caminho}
                      </Caminho>
                    ))
                  : "nenhuma área"}
              </dd>
            </div>
            {conhecimentoAberto.length > 0 && (
              <div>
                <dt className="text-xs text-apagado">Para conhecimento</dt>
                <dd className="flex flex-wrap gap-1">
                  {conhecimentoAberto.map((l) => (
                    <Caminho key={l.area_id} nome={nomeArea(l.caminho)}>
                      {l.caminho}
                    </Caminho>
                  ))}
                </dd>
              </div>
            )}
            {linha?.papel === "providencias" && (
              <div>
                <dt className="text-xs text-apagado">Responsável na sua área</dt>
                <dd className="font-medium">
                  {linha.atribuida_nome ? <span data-testid="atribuido">{linha.atribuida_nome}</span> : <span className="text-alerta">Sem responsável</span>}
                </dd>
              </div>
            )}
            {diasParadoArea !== null && linha?.papel === "providencias" ? (
              <div>
                <dt className="text-xs text-apagado">Parado na sua área</dt>
                <dd data-testid="parado-area">{diasParadoArea === 0 ? "movimentado hoje" : `há ${diasParadoArea} ${diasParadoArea === 1 ? "dia" : "dias"}`}</dd>
              </div>
            ) : (
              parado !== null && (
                <div>
                  <dt className="text-xs text-apagado">Última movimentação</dt>
                  <dd>{parado === 0 ? "hoje" : `há ${parado} ${parado === 1 ? "dia" : "dias"}`}</dd>
                </div>
              )
            )}
          </dl>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-6">
          <ArvoreProcesso nup={p.nup} documentos={documentos} selecionado={raiz ? "raiz" : (docAtual?.id ?? "")} href={(doc) => qs({ doc })} />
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

        <div className="min-w-0 space-y-6">
          <section className="rounded-cartao border border-linha bg-cartao">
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
                      ? "Só a sua caixa está com o processo: conclua respondendo ao órgão."
                      : "Só a diretoria está com o processo: conclua respondendo ao órgão."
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
                orgao={p.orgao_sigla}
                respostaPadrao={respostaPadrao}
                modelosDespacho={(ferramentas?.[6] ?? []).map(({ id, nome, institucional }) => ({ id, nome, institucional }))}
                modelosResposta={(ferramentas?.[7] ?? []).map(({ id, nome, institucional }) => ({ id, nome, institucional }))}
                minutaDespacho={podeComandar || linha ? minuta("despacho") : null}
                minutaResposta={podeResponder ? minuta("oficio_resposta") : null}
                minutaSemCompetencia={
                  !podeResponder && linha && minuta("oficio_resposta")
                    ? { minuta: minuta("oficio_resposta")!, quemResponde: competencia?.area_id ? caminhoArea(competencia.area_id) : null }
                    : null
                }
                pendencias={pendencias}
                atribuicao={pessoas ? { pessoas, atual: linha?.atribuida_a ?? null } : null}
                acao={acao}
              />
            )}
            {raiz ? (
              <div className="px-6 py-5 text-sm" data-testid="raiz-processo">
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
                <Documento processoId={p.id} doc={docAtual} perfilId={perfil?.id ?? null} />
              </Suspense>
            ) : (
              <p className="p-5 text-sm text-apagado">Sem documentos.</p>
            )}
          </section>

          <div id="andamento" className="scroll-mt-6">
            <Cartao titulo="Andamento">
              <ol className="space-y-4" data-testid="andamento">
                {andamento.map((a) => (
                  <li key={a.id} className="relative border-l-2 border-linha pl-4">
                    <p className="text-xs text-apagado">
                      {formatarDataHora(a.criado_em)} · <Caminho>{a.ator === "ia" ? "Liame (IA)" : a.ator_rotulo}</Caminho>
                      {a.usuario_nome && <> · {a.usuario_nome}</>}
                    </p>
                    <p className="mt-1 text-sm">{textoAndamento(a.acao, a.detalhe)}</p>
                  </li>
                ))}
              </ol>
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
