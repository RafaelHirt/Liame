"use client";

import Link from "next/link";
import { CORPORATIVO } from "@/lib/funil";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  aplicarImportacao,
  descartarImportacao,
  lerImportacao,
  situacaoImportacao,
  reaproveitarLeitura,
  salvarConferencia,
} from "@/app/liame/(painel)/entidades/[id]/importacao-acoes";
import {
  type AreaRef,
  type CaixaConferida,
  type CargoConferido,
  type Conferencia,
  conferenciaInicial,
  type Destino,
  type FalhaLeitura,
  itensParaAplicar,
  MOTIVO_CONFLITO,
  MENSAGEM_INICIO,
  MOTIVO_FALHA,
  niveis,
  ordemDaArvore,
  type Pendencia,
  pendencias,
  type SituacaoImportacao,
  situacaoNaTela,
} from "@/lib/importacao";
import type { Proposta } from "../../../supabase/functions/_shared/importacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, botaoSecundario, campo, cartao, chip, dica, Erro, rotuloCampo, useAcao, useAvisar } from "./comum";

export type DadosConferencia = {
  /** Motivo de a leitura não ter começado logo depois do envio (S2), vindo da janela de envio. */
  motivo?: string | null;
  entidade: { id: string; sigla: string; nome: string; situacao: string };
  importacao: {
    id: string;
    situacao: SituacaoImportacao;
    destino: Destino;
    proposta: Proposta | null;
    conferencia: Conferencia | null;
    estruturaMudou: boolean;
    reaproveitada: boolean;
    anterior: string | null;
  };
  tentativa: { situacao: string; prazo: string; falha_tipo: FalhaLeitura | null } | null;
  unidades: { id: string; sigla: string; nome: string }[];
  areas: AreaRef[];
  arquivos: {
    id: string;
    papel: "organograma" | "cargos";
    nome: string;
    tipo: string;
    url: string;
    paginasOriginais?: number | null;
    paginasRetiradas?: number[];
  }[];
};

const CONSELHO = /conselho|assembleia|comit[eê]|ouvidoria|auditoria|consultori/i;

/** Importação: acompanha a leitura e, com a proposta pronta, a conferência lado a lado com o documento. */
export function ConferenciaImportacao({ dados }: { dados: DadosConferencia }) {
  const { importacao: imp, tentativa } = dados;
  const tela = situacaoNaTela(imp.situacao, tentativa);
  const titulo =
    imp.destino.tipo === "nova_unidade"
      ? "Unidade nova"
      : imp.destino.tipo === "corporativo"
        ? "Corporativo"
        : (dados.unidades.find((u) => u.id === imp.destino.unidade_id)?.sigla ?? "Unidade");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-mono text-xs uppercase tracking-wider text-apagado">Importar de documento · {dados.entidade.sigla}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        <p className="text-sm text-apagado" data-testid="destino-importacao">
          {imp.destino.tipo === "corporativo"
            ? "Destino: Corporativo. As caixas e os cargos entram na sede da entidade, não numa unidade."
            : imp.destino.tipo === "nova_unidade"
              ? "Destino: unidade nova, criada com o nome lido no documento."
              : `Destino: unidade ${titulo}. As caixas e os cargos entram nela, não no Corporativo.`}
        </p>
      </div>
      {imp.situacao === "proposta" && imp.proposta ? (
        <>
          {tela.falha && <Erro texto={`A nova leitura não deu certo: ${MOTIVO_FALHA[tela.falha]} A leitura anterior continua abaixo.`} />}
          <Editor dados={dados} proposta={imp.proposta} />
        </>
      ) : (
        <Andamento dados={dados} tipo={tela.tipo} falha={tela.falha} />
      )}
    </div>
  );
}

function Andamento({ dados, tipo, falha }: { dados: DadosConferencia; tipo: SituacaoImportacao | "interrompida"; falha: FalhaLeitura | "interrompida" | null }) {
  const router = useRouter();
  const { executar, pendente } = useAcao();
  const imp = dados.importacao;
  // B3: enquanto lê, a tela acompanha sozinha; com o prazo vencido, aparece "interrompida".
  // I6 da auditoria do PR #13: consulta só a situação; a página (e o documento) recarrega uma vez,
  // quando a leitura termina.
  useEffect(() => {
    if (tipo !== "lendo") return;
    let ativo = true;
    const t = setInterval(async () => {
      const { situacao } = await situacaoImportacao({ importacao_id: imp.id });
      if (ativo && situacao && situacao !== "lendo") router.refresh();
    }, 3000);
    const prazo = dados.tentativa ? new Date(dados.tentativa.prazo).getTime() - Date.now() : 0;
    const fim = prazo > 0 ? setTimeout(() => router.refresh(), prazo + 1000) : undefined;
    return () => {
      ativo = false;
      clearInterval(t);
      if (fim) clearTimeout(fim);
    };
  }, [tipo, router, dados.tentativa, imp.id]);

  const ler = () => executar(() => lerImportacao({ importacao_id: imp.id }), { aoConcluir: () => router.refresh() });
  const descartar = () => executar(() => descartarImportacao({ importacao_id: imp.id }), { aoConcluir: () => router.push(`/liame/entidades/${dados.entidade.id}?etapa=2`) });

  if (tipo === "aplicada" || tipo === "descartada") {
    return (
      <section className={`${cartao} p-[22px]`}>
        <p className="font-semibold">{tipo === "aplicada" ? "Importação aplicada." : "Importação descartada."}</p>
        {tipo === "descartada" && dados.arquivos.length === 0 && <p className={dica}>{MENSAGEM_INICIO.importacao_expirada}</p>}
        <Link href={`/liame/entidades/${dados.entidade.id}?etapa=${tipo === "aplicada" ? 4 : 2}`} className="text-sm text-marca hover:underline">
          {tipo === "aplicada" ? "Ver o organograma" : "Voltar às unidades"}
        </Link>
      </section>
    );
  }
  return (
    <section className={`${cartao} flex flex-col gap-3 p-[22px]`} aria-live="polite" data-testid="andamento-importacao">
      {tipo === "lendo" && (
        <>
          <p className="flex items-center gap-2 font-semibold">
            <span className="size-2.5 animate-pulse rounded-full bg-marca" aria-hidden /> Lendo o documento…
          </p>
          <p className={dica}>Costuma levar de 1 a 3 minutos. Pode sair desta tela: a leitura continua.</p>
        </>
      )}
      {tipo === "enviando" && <p className={dica}>O envio dos arquivos não terminou. Comece de novo pela etapa Unidades.</p>}
      {(tipo === "enviado" || tipo === "erro" || tipo === "interrompida") && (
        <>
          {falha && <Erro texto={MOTIVO_FALHA[falha]} />}
          {!falha && tipo === "enviado" && dados.motivo && (
            <Erro texto={MENSAGEM_INICIO[dados.motivo] ?? "O serviço de leitura não respondeu. Tente de novo em instantes."} />
          )}
          {imp.anterior && !falha && (
            <p className="rounded-lg bg-marca-suave px-3 py-2 text-sm">Estes arquivos já foram lidos nesta entidade. Dá para usar a leitura anterior, sem esperar de novo.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {imp.anterior && (
              <button
                type="button"
                className={botaoPrimario}
                disabled={pendente}
                onClick={() => executar(() => reaproveitarLeitura({ importacao_id: imp.id, anterior: imp.anterior! }), { aoConcluir: () => router.refresh() })}
              >
                Usar a leitura anterior
              </button>
            )}
            <button type="button" className={imp.anterior ? botaoSecundario : botaoPrimario} disabled={pendente} onClick={ler}>
              {tipo === "enviado" && !falha ? "Ler agora" : "Ler de novo"}
            </button>
          </div>
        </>
      )}
      {tipo !== "lendo" && (
        <button type="button" className={`${botaoMiniPerigo} self-start`} disabled={pendente} onClick={descartar}>
          Descartar importação
        </button>
      )}
    </section>
  );
}

function Documento({ arquivos }: { arquivos: DadosConferencia["arquivos"] }) {
  const [atual, setAtual] = useState(0);
  const [zoom, setZoom] = useState(1);
  // Tela cheia para ler o documento com folga (pedido do Rafael: aproveitar a tela).
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    if (!cheia) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setCheia(false);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [cheia]);
  // I6 da auditoria do PR #13: cada carga do documento registra um acesso. O Next mantém a tela
  // anterior montada e oculta; os efeitos dela param ao ocultar, e o documento sai junto, para não
  // ser buscado de novo sem ninguém ver.
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const quadro = requestAnimationFrame(() => setVisivel(true));
    return () => {
      cancelAnimationFrame(quadro);
      setVisivel(false);
    };
  }, []);
  const a = arquivos[atual];
  if (!a) return <p className={dica}>O documento original não está mais disponível.</p>;
  return (
    <div className={`flex flex-col gap-2 ${cheia ? "fixed inset-0 z-40 bg-papel p-4" : ""}`} data-testid={cheia ? "documento-tela-cheia" : undefined}>
      <div className="flex flex-wrap items-center gap-1.5">
        {arquivos.length > 1 &&
          arquivos.map((x, n) => (
            <button key={x.id} type="button" className={`${botaoMini} ${n === atual ? "border-marca text-marca" : ""}`} onClick={() => setAtual(n)}>
              {x.papel === "cargos" ? "Cargos" : "Organograma"} {n + 1}
            </button>
          ))}
        {a.tipo !== "application/pdf" && (
          <span className="ml-auto flex gap-1">
            <button type="button" className={botaoMini} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Diminuir">
              −
            </button>
            <button type="button" className={botaoMini} onClick={() => setZoom(1)} aria-label="Tamanho original">
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" className={botaoMini} onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="Aumentar">
              +
            </button>
          </span>
        )}
        <button type="button" className={`${botaoMini} ${a.tipo === "application/pdf" ? "ml-auto" : ""}`} onClick={() => setCheia(!cheia)} aria-pressed={cheia}>
          {cheia ? "Sair da tela cheia" : "Tela cheia"}
        </button>
      </div>
      {!!a.paginasRetiradas?.length && a.paginasOriginais && (
        // S1 da auditoria do PR #14: quais páginas saíram no navegador, sem botão nem confirmação.
        <p className={dica} data-testid="paginas-retiradas">
          {a.paginasRetiradas.length === 1 ? "Página" : "Páginas"} {a.paginasRetiradas.join(", ")}{" "}
          {a.paginasRetiradas.length === 1 ? "retirada" : "retiradas"} automaticamente por conter dados pessoais.{" "}
          {a.paginasOriginais - a.paginasRetiradas.length} de {a.paginasOriginais} páginas usadas na leitura.
        </p>
      )}
      <div className={`${cheia ? "min-h-0 flex-1" : "h-[70vh]"} overflow-auto rounded-lg border border-linha bg-papel`}>
        {!visivel ? null : a.tipo === "application/pdf" ? (
          <iframe src={a.url} title={a.nome} className="size-full" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.url} alt={a.nome} style={{ width: `${zoom * 100}%`, maxWidth: "none" }} />
        )}
      </div>
    </div>
  );
}

function Editor({ dados, proposta }: { dados: DadosConferencia; proposta: Proposta }) {
  const router = useRouter();
  const avisar = useAvisar();
  const { executar, pendente } = useAcao();
  const imp = dados.importacao;
  const destino = imp.destino;
  const [conf, setConf] = useState<Conferencia>(() => imp.conferencia ?? conferenciaInicial(proposta, destino, dados.areas));
  const [conflitos, setConflitos] = useState<Pendencia[]>([]);
  const [salvo, setSalvo] = useState<"salvo" | "salvando" | "erro">("salvo");
  const primeira = useRef(true);

  // Autossalvamento da conferência (sem botão "salvar").
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    setSalvo("salvando");
    const t = setTimeout(async () => {
      try {
        const r = await salvarConferencia({ importacao_id: imp.id, conferencia: conf });
        setSalvo(r.ok ? "salvo" : "erro");
      } catch {
        setSalvo("erro");
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [conf, imp.id]);

  const ordem = useMemo(() => ordemDaArvore(conf.caixas), [conf.caixas]);
  const nivel = useMemo(() => niveis(conf.caixas), [conf.caixas]);
  const locais = useMemo(() => pendencias(conf, destino, dados.areas), [conf, destino, dados.areas]);
  const motivoDe = (ref: string) => conflitos.find((c) => c.ref === ref)?.motivo ?? locais.find((c) => c.ref === ref)?.motivo;
  const porSigla = useMemo(() => new Map(dados.areas.map((a) => [a.sigla, a])), [dados.areas]);
  const diretoriaExistente = destino.tipo === "nova_unidade" ? null : (dados.areas.find((a) => a.diretoria) ?? null);

  const mudarCaixa = (ref: string, m: Partial<CaixaConferida>) => {
    setConflitos((c) => c.filter((x) => x.ref !== ref));
    setConf((c) => ({
      ...c,
      caixas: c.caixas.map((x) => (x.ref === ref ? { ...x, ...m } : m.diretoria ? { ...x, diretoria: false } : x)),
    }));
  };
  const mudarCargo = (n: number, m: Partial<CargoConferido>) => {
    setConflitos([]);
    setConf((c) => ({ ...c, cargos: c.cargos.map((x, k) => (k === n ? { ...x, ...m } : x)) }));
  };
  const novaCaixa = () => {
    const ref = `n${Date.now().toString(36)}`;
    const dir = conf.caixas.find((c) => c.diretoria && c.incluir);
    setConf((c) => ({
      ...c,
      caixas: [...c.caixas, { ref, incluir: true, nome: "", sigla: "", ligada_a: dir ? `ref:${dir.ref}` : null, diretoria: false, existente: null, conferir: false, motivo: "", adicionada: true }],
    }));
  };

  const aplicar = async () => {
    if (locais.length) {
      setConflitos(locais);
      avisar("Há itens para corrigir antes de aplicar (marcados em vermelho).", { erro: true });
      return;
    }
    const r = await aplicarImportacao({ importacao_id: imp.id, itens: itensParaAplicar(conf, destino) });
    if (!r.ok) {
      if (r.conflitos?.length) setConflitos(r.conflitos);
      avisar(r.mensagem, { erro: true });
      return;
    }
    avisar(r.mensagem ?? "Aplicado.");
    router.push(`/liame/entidades/${dados.entidade.id}?etapa=4${r.id ? `&quadro=${r.id}` : destino.tipo === "corporativo" ? `&quadro=${CORPORATIVO}` : destino.unidade_id ? `&quadro=${destino.unidade_id}` : ""}`);
  };

  const opcoesLigacao = (ref: string) => [
    ...conf.caixas.filter((c) => c.ref !== ref && c.incluir).map((c) => ({ valor: `ref:${c.ref}`, rotulo: `${c.sigla || "?"} · ${c.nome || "(sem nome)"}` })),
    ...dados.areas.map((a) => ({ valor: `id:${a.id}`, rotulo: `${a.sigla} · ${a.nome} (já existe)` })),
  ];
  const nomeDe = (ref: string) => proposta.caixas.find((c) => c.ref === ref)?.nome ?? ref;

  return (
    <div className="flex flex-col gap-4">
      {imp.estruturaMudou && (
        <p className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta" role="status">
          A estrutura desta entidade mudou desde a leitura. Ao aplicar, só as linhas afetadas aparecem para corrigir.
        </p>
      )}
      {imp.reaproveitada && <p className={dica}>Leitura reaproveitada de uma importação anterior com os mesmos arquivos.</p>}
      <div className="flex flex-wrap items-start gap-5">
        <section className={`${cartao} flex min-w-0 flex-[1_1_480px] flex-col gap-3 p-4 lg:sticky lg:top-4`} aria-label="Documento original">
          <p className="text-sm font-semibold">Documento original</p>
          <Documento arquivos={dados.arquivos} />
        </section>

        <section className={`${cartao} flex min-w-0 flex-[1.4_1_520px] flex-col gap-4 p-[22px]`} aria-label="Conferência">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xl font-bold">Confira antes de gravar</p>
            <span className="text-xs text-apagado" aria-live="polite">
              {salvo === "salvando" ? "Salvando…" : salvo === "erro" ? "Não salvou: confira a conexão" : "Conferência salva"}
            </span>
          </div>
          <p className={dica}>
            Desmarque o que não deve entrar, corrija nomes e siglas e confira as ligações. Itens com <span className={`${chip} bg-alerta-suave text-alerta`}>conferir</span> são
            os que a IA leu com dúvida. Nada é gravado até você aplicar.
          </p>

          {conf.unidade && (
            <div className={`flex flex-wrap gap-2.5 rounded-lg border p-3 ${motivoDe("unidade") ? "border-perigo" : "border-linha"}`} data-linha="unidade">
              <label className={`${rotuloCampo} flex-[2_1_220px]`}>
                Nome da unidade nova
                <input value={conf.unidade.nome} maxLength={200} onChange={(e) => setConf({ ...conf, unidade: { ...conf.unidade!, nome: e.target.value } })} className={campo} />
              </label>
              <label className={`${rotuloCampo} flex-[1_1_120px]`}>
                Sigla
                <input
                  value={conf.unidade.sigla}
                  maxLength={12}
                  onChange={(e) => setConf({ ...conf, unidade: { ...conf.unidade!, sigla: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") } })}
                  className={`${campo} font-mono uppercase`}
                />
              </label>
              {motivoDe("unidade") && <p className="w-full text-xs text-perigo">{MOTIVO_CONFLITO[motivoDe("unidade")!]}</p>}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">Caixas</p>
            {diretoriaExistente && destino.tipo !== "nova_unidade" && (
              <p className="text-xs text-apagado">A caixa marcada como diretoria vira a {diretoriaExistente.sigla} que já existe (o nome dela não muda).</p>
            )}
            <ul className="flex flex-col gap-1.5" aria-label="Caixas lidas">
              {ordem.map((c) => {
                const motivo = motivoDe(c.ref);
                const igual = !c.diretoria && destino.tipo !== "nova_unidade" ? porSigla.get(c.sigla) : undefined;
                return (
                  <li
                    key={c.ref}
                    data-linha={c.ref}
                    style={{ marginLeft: `${(nivel.get(c.ref) ?? 0) * 18}px` }}
                    className={`flex flex-col gap-2 rounded-lg border px-3 py-2 ${motivo ? "border-perigo bg-perigo-suave/30" : "border-linha"} ${c.incluir ? "" : "opacity-55"}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <input type="checkbox" checked={c.incluir} onChange={(e) => mudarCaixa(c.ref, { incluir: e.target.checked })} aria-label={`Incluir ${c.nome}`} className="size-4" />
                      <input
                        value={c.sigla}
                        maxLength={12}
                        disabled={!!c.existente}
                        onChange={(e) => mudarCaixa(c.ref, { sigla: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""), existente: null })}
                        aria-label={`Sigla de ${c.nome}`}
                        className={`${campo} w-28! py-1 font-mono uppercase`}
                      />
                      <input
                        value={c.nome}
                        maxLength={200}
                        disabled={!!c.existente}
                        onChange={(e) => mudarCaixa(c.ref, { nome: e.target.value })}
                        aria-label={`Nome da caixa ${c.sigla}`}
                        placeholder="Nome da caixa"
                        className={`${campo} w-auto! min-w-40 flex-1 py-1`}
                      />
                      {c.conferir && <span className={`${chip} bg-alerta-suave text-alerta`} title={c.motivo || undefined}>conferir</span>}
                      {CONSELHO.test(c.nome) && !c.ligada_a && <span className={`${chip} bg-papel text-tinta-2`}>órgão no topo</span>}
                    </div>
                    {c.incluir && (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <label className="flex items-center gap-1.5">
                          <input type="radio" name="diretoria" checked={c.diretoria} onChange={() => mudarCaixa(c.ref, { diretoria: true, existente: null, ligada_a: null })} />
                          Diretoria
                        </label>
                        {!c.diretoria && (
                          <label className="flex items-center gap-1.5">
                            Ligada a
                            <select
                              value={c.ligada_a ?? ""}
                              onChange={(e) => mudarCaixa(c.ref, { ligada_a: e.target.value || null })}
                              aria-label={`Caixa superior de ${c.sigla}`}
                              className={`${campo} w-auto! max-w-64 py-0.5 text-xs`}
                            >
                              <option value="">(no topo)</option>
                              {opcoesLigacao(c.ref).map((o) => (
                                <option key={o.valor} value={o.valor}>
                                  {o.rotulo}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {igual && (
                          <label className="flex items-center gap-1.5">
                            <select
                              value={c.existente ? "usar" : "criar"}
                              onChange={(e) => mudarCaixa(c.ref, { existente: e.target.value === "usar" ? igual.id : null })}
                              aria-label={`${c.sigla} já existe`}
                              className={`${campo} w-auto! py-0.5 text-xs`}
                            >
                              <option value="usar">Usar a {igual.sigla} existente</option>
                              <option value="criar">Criar com outra sigla</option>
                            </select>
                          </label>
                        )}
                        {c.adicionada && (
                          <button type="button" className={botaoMini} onClick={() => setConf({ ...conf, caixas: conf.caixas.filter((x) => x.ref !== c.ref) })}>
                            Tirar
                          </button>
                        )}
                      </div>
                    )}
                    {motivo && <p className="text-xs text-perigo">{MOTIVO_CONFLITO[motivo] ?? motivo}</p>}
                  </li>
                );
              })}
            </ul>
            <button type="button" className={`${botaoMini} mt-1 self-start`} onClick={novaCaixa}>
              + Caixa que a IA não leu
            </button>
          </div>

          {proposta.ligacoes_consultivas.length > 0 && (
            <div className="rounded-lg bg-papel px-3 py-2 text-xs text-tinta-2">
              <p className="font-semibold">Ligações tracejadas no documento (não viram ligação):</p>
              <ul className="list-disc pl-4">
                {proposta.ligacoes_consultivas.map((l) => (
                  <li key={`${l.de_ref}-${l.para_ref}`}>
                    {nomeDe(l.de_ref)} ↔ {nomeDe(l.para_ref)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {conf.cargos.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-semibold">Cargos</p>
              <ul className="flex flex-col gap-1.5" aria-label="Cargos lidos">
                {conf.cargos.map((g, n) => {
                  const motivo = conflitos.find((x) => x.ref === `cargo:${g.nome.trim()}`)?.motivo ?? locais.find((x) => x.ref === `cargo:${g.nome}`)?.motivo;
                  return (
                    <li key={n} data-cargo={g.nome} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs ${motivo ? "border-perigo" : "border-linha"} ${g.incluir ? "" : "opacity-55"}`}>
                      <input type="checkbox" checked={g.incluir} onChange={(e) => mudarCargo(n, { incluir: e.target.checked })} aria-label={`Incluir cargo ${g.nome}`} className="size-4" />
                      <input value={g.nome} maxLength={80} onChange={(e) => mudarCargo(n, { nome: e.target.value })} aria-label="Nome do cargo" className={`${campo} w-auto! min-w-40 flex-1 py-1 text-sm`} />
                      {g.conferir && <span className={`${chip} bg-alerta-suave text-alerta`}>conferir</span>}
                      {g.incluir && (
                        <span className="flex flex-wrap items-center gap-2.5">
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={g.todos} onChange={(e) => mudarCargo(n, { todos: e.target.checked })} /> Todas as unidades
                          </label>
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={g.corporativo} onChange={(e) => mudarCargo(n, { corporativo: e.target.checked })} /> Corporativo
                          </label>
                          {destino.tipo === "nova_unidade" && (
                            <label className="flex items-center gap-1">
                              <input type="checkbox" checked={g.nova_unidade} onChange={(e) => mudarCargo(n, { nova_unidade: e.target.checked })} /> Unidade nova
                            </label>
                          )}
                          {!g.todos &&
                            dados.unidades.map((u) => (
                              <label key={u.id} className="flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={g.unidades.includes(u.id)}
                                  onChange={(e) => mudarCargo(n, { unidades: e.target.checked ? [...g.unidades, u.id] : g.unidades.filter((x) => x !== u.id) })}
                                />
                                {u.sigla}
                              </label>
                            ))}
                        </span>
                      )}
                      {motivo && <p className="w-full text-perigo">{MOTIVO_CONFLITO[motivo] ?? motivo}</p>}
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-apagado">Cargo que já existe no mesmo lugar não é duplicado.</p>
            </div>
          )}

          {proposta.observacoes.length > 0 && (
            <div className="rounded-lg bg-papel px-3 py-2 text-xs text-tinta-2">
              <p className="font-semibold">Observações da leitura</p>
              <ul className="list-disc pl-4">
                {proposta.observacoes.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-linha pt-4">
            <button type="button" className={botaoPrimario} disabled={pendente} onClick={() => executar(async () => (await aplicar(), { ok: true }), { silencioso: true })}>
              Aplicar
            </button>
            <button type="button" className={botaoSecundario} disabled={pendente} onClick={() => executar(() => lerImportacao({ importacao_id: imp.id }), { aoConcluir: () => router.refresh() })}>
              Ler de novo
            </button>
            <button
              type="button"
              className={`${botaoMiniPerigo} ml-auto`}
              disabled={pendente}
              onClick={() => executar(() => descartarImportacao({ importacao_id: imp.id }), { aoConcluir: () => router.push(`/liame/entidades/${dados.entidade.id}?etapa=2`) })}
            >
              Descartar
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
