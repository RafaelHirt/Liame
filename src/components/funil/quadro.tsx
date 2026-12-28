"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
} from "react";
import {
  moverCaixa,
  reativarCaixa,
} from "@/app/liame/(painel)/entidades/[id]/acoes";
import {
  abaixoDe,
  CAIXA_A,
  CAIXA_L,
  CORPORATIVO,
  desenharQuadro,
  iniciais,
} from "@/lib/funil";
import type { DadosImplantacao, AreaFunil } from "@/lib/implantacao";
import {
  botaoMini,
  botaoPrimario,
  cartao,
  chip,
  dica,
  Janela,
  useAcao,
  useAvisar,
} from "./comum";
import { CaixaMaximaFunil } from "./caixa-maxima-funil";
import { CaixaProtocoloFunil } from "./caixa-protocolo-funil";
import { FormNovaUnidade } from "./etapa-unidades";
import { ModalCaixa, type PedidoCaixa } from "./modal-caixa";
import { ModalPessoa, type PedidoPessoa } from "./modal-pessoa";
import { PainelCaixa } from "./painel-caixa";
import { PainelTemas } from "./painel-temas";
import { PainelTestar, TabelaRotas } from "./painel-testar";

export type ContextoQuadro = {
  dados: DadosImplantacao;
  unidadeId: string | null;
  siglaQuadro: string;
  doQuadro: AreaFunil[];
  ativas: AreaFunil[];
  rotulo: (id: string | null | undefined) => string;
};

const ZOOM_MIN = 0.3;
const ZOOM_MAX = 1.6;
const MARGEM = 24;
const limitar = (z: number) =>
  Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

/**
 * Zoom, ajuste à tela, tela cheia e arrastar o fundo para navegar (pedido do Rafael: organograma
 * fácil de ampliar, abrir e mudar). Ctrl + roda do mouse (ou pinça no trackpad) também ampliam.
 */
function useVisao(largura: number, altura: number) {
  const area = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [cheia, setCheia] = useState(false);
  const mexeu = useRef(false);
  // S1 da reauditoria do PR #14: cabe na largura E na altura disponíveis (a altura é o limite da
  // área: 72% da tela, ou a tela cheia). Ao abrir, não diminui abaixo de 60% para seguir legível.
  const ajustar = useCallback(
    (minimo = ZOOM_MIN) => {
      const el = area.current;
      if (!el || !largura) return;
      const alturaDisponivel = parseFloat(getComputedStyle(el).maxHeight) || el.clientHeight;
      const z = Math.min(1, (el.clientWidth - 8) / (largura + MARGEM * 2), (alturaDisponivel - 8) / (Math.max(altura, 140) + MARGEM * 2));
      setZoom(limitar(Math.max(minimo, z)));
    },
    [largura, altura],
  );
  useEffect(() => {
    if (!mexeu.current) ajustar(0.6);
  }, [ajustar, cheia]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const roda = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      mexeu.current = true;
      setZoom((z) => limitar(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => el.removeEventListener("wheel", roda);
  }, []);
  useEffect(() => {
    if (!cheia) return;
    const tecla = (e: KeyboardEvent) =>
      e.key === "Escape" &&
      !document.querySelector("dialog[open]") &&
      setCheia(false);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [cheia]);
  // Arrastar o fundo (não as caixas) move a visão.
  const pan = useRef<{ x: number; y: number; l: number; t: number } | null>(
    null,
  );
  const aoApertar = (e: PointerEvent<HTMLDivElement>) => {
    if (
      (e.target as HTMLElement).closest("button, [draggable=true]") ||
      e.button !== 0
    )
      return;
    const el = area.current!;
    pan.current = {
      x: e.clientX,
      y: e.clientY,
      l: el.scrollLeft,
      t: el.scrollTop,
    };
    el.setPointerCapture(e.pointerId);
  };
  const aoMover = (e: PointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p) return;
    area.current!.scrollLeft = p.l - (e.clientX - p.x);
    area.current!.scrollTop = p.t - (e.clientY - p.y);
  };
  const aoSoltar = () => (pan.current = null);
  const mudar = (z: number) => {
    mexeu.current = true;
    setZoom(limitar(z));
  };
  return {
    area,
    zoom,
    mudar,
    ajustar: () => ((mexeu.current = false), ajustar()),
    cheia,
    setCheia,
    arrastarFundo: {
      onPointerDown: aoApertar,
      onPointerMove: aoMover,
      onPointerUp: aoSoltar,
      onPointerCancel: aoSoltar,
    },
  };
}

const ordemCaixa = (a: AreaFunil) =>
  `${a.e_diretoria || a.e_diretoria_executiva ? 0 : 1}${a.sigla}`;

/** Quadro das etapas 4 (organograma e pessoas), 5 (temas) e 6 (testar), por unidade. */
export function Quadro({
  etapa,
  dados,
  quadro,
}: {
  etapa: 4 | 5 | 6;
  dados: DadosImplantacao;
  quadro: string;
}) {
  const router = useRouter();
  const avisar = useAvisar();
  const { executar, pendente } = useAcao();
  const { entidade, unidades, areas, pessoas } = dados;
  const unidadeId = quadro === CORPORATIVO ? null : quadro;
  const siglaQuadro = unidadeId
    ? (unidades.find((u) => u.id === unidadeId)?.sigla ?? "?")
    : "CORP";

  const ctx = useMemo<ContextoQuadro>(() => {
    const siglaUnidade = new Map(unidades.map((u) => [u.id, u.sigla]));
    const porId = new Map(areas.map((a) => [a.id, a]));
    const doQuadro = areas.filter((a) => a.unidade_id === unidadeId);
    return {
      dados,
      unidadeId,
      siglaQuadro,
      doQuadro,
      ativas: doQuadro.filter((a) => a.ativa),
      rotulo: (id) => {
        const a = id ? porId.get(id) : undefined;
        if (!a) return "—";
        return `${a.unidade_id ? (siglaUnidade.get(a.unidade_id) ?? "?") : "CORP"} · ${a.nome}`;
      },
    };
  }, [dados, areas, unidades, unidadeId, siglaQuadro]);
  const { ativas, rotulo } = ctx;

  const inicial =
    ativas.find((a) => a.e_diretoria || a.e_diretoria_executiva)?.id ??
    ativas[0]?.id ??
    null;
  const [sel, setSel] = useState<string | null>(inicial);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [pedidoCaixa, setPedidoCaixa] = useState<PedidoCaixa | null>(null);
  const [pedidoPessoa, setPedidoPessoa] = useState<PedidoPessoa | null>(null);
  const [novaUnidade, setNovaUnidade] = useState(false);
  const [temaTeste, setTemaTeste] = useState<string>(dados.temas[0]?.id ?? "");

  const ids = new Set(ativas.map((a) => a.id));
  // O Protocolo fica no topo ao lado da Diretoria por desenho (I7 do PR #35): não é caixa solta.
  const protocolos = new Set(
    [dados.entidade.caixa_protocolo_id, ...dados.unidades.map((u) => u.caixa_protocolo_id)].filter((x): x is string => !!x),
  );
  const soltas = ativas.filter(
    (a) => !a.ligada_a_id && !a.e_diretoria && !a.e_diretoria_executiva && !protocolos.has(a.id),
  );
  const noQuadro = ativas.filter((a) => !soltas.includes(a));
  const desenho = desenharQuadro(
    noQuadro.map((a) => ({
      id: a.id,
      ligada_a_id: a.ligada_a_id,
      topo:
        a.e_diretoria ||
        a.e_diretoria_executiva ||
        !a.ligada_a_id ||
        !ids.has(a.ligada_a_id),
      ordem: ordemCaixa(a),
    })),
  );
  const porId = new Map(ativas.map((a) => [a.id, a]));
  const visao = useVisao(desenho.largura, desenho.altura);
  const { zoom, area: areaVisao, arrastarFundo } = visao;
  const desativadas = ctx.doQuadro.filter((a) => !a.ativa);
  const pessoasDa = (id: string) =>
    pessoas.filter((p) => p.area_id === id && p.situacao !== "desligada");
  const selecionada = sel ? (porId.get(sel) ?? null) : null;

  // Etapa 5: temas que cada caixa recebe nesta unidade. Etapa 6: destino do tema em teste.
  const temasDaCaixa = (id: string) =>
    dados.destinos
      .filter((d) => d.area_id === id && d.unidade_id === unidadeId)
      .map((d) => dados.temas.find((t) => t.id === d.especialidade_id)?.nome)
      .filter(Boolean) as string[];
  const rota = dados.sugeridos.find(
    (s) => s.unidade_id === unidadeId && s.especialidade_id === temaTeste,
  );
  const acompanhamTeste = new Set(
    dados.acompanham
      .filter(
        (x) => x.unidade_id === unidadeId && x.especialidade_id === temaTeste,
      )
      .map((x) => x.area_id),
  );

  const podeArrastar = (a: AreaFunil) =>
    etapa === 4 && !a.e_diretoria && !a.e_diretoria_executiva;
  const podeReceber = (alvo: string | null) => {
    if (!arrastando) return false;
    if (alvo === null) return true;
    return !abaixoDe(arrastando, ativas).has(alvo);
  };

  const soltar = (alvo: string | null) => {
    const id = arrastando;
    setArrastando(null);
    setSobre(null);
    if (!id) return;
    const caixa = porId.get(id);
    if (!caixa || caixa.ligada_a_id === alvo) return;
    if (alvo && abaixoDe(id, ativas).has(alvo)) {
      avisar("Não dá: a caixa ficaria abaixo dela mesma.", { erro: true });
      return;
    }
    const anterior = caixa.ligada_a_id;
    executar(
      async () => {
        const r = await moverCaixa({
          entidade_id: entidade.id,
          id,
          ligada_a_id: alvo,
        });
        return r.ok
          ? {
              ...r,
              mensagem: alvo
                ? `${caixa.sigla} agora fica abaixo de ${porId.get(alvo)?.sigla ?? rotulo(alvo)}.`
                : `${caixa.sigla} foi para as caixas soltas.`,
            }
          : r;
      },
      {
        desfazer: () =>
          moverCaixa({ entidade_id: entidade.id, id, ligada_a_id: anterior }),
      },
    );
  };

  const alvoDeArraste = (alvo: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (podeReceber(alvo)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }
    },
    onDragEnter: () => podeReceber(alvo) && setSobre(alvo ?? "soltas"),
    onDragLeave: () => setSobre((s) => (s === (alvo ?? "soltas") ? null : s)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      soltar(alvo);
    },
  });

  const arrastavel = (a: AreaFunil) =>
    podeArrastar(a)
      ? {
          draggable: true,
          onDragStart: (e: DragEvent) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", a.id);
            setArrastando(a.id);
          },
          onDragEnd: () => {
            setArrastando(null);
            setSobre(null);
          },
        }
      : {};

  const estiloCaixa = (a: AreaFunil) => {
    const escolhida = etapa === 4 && sel === a.id;
    const destino = etapa === 6 && rota?.area_id === a.id;
    const acompanha = etapa === 6 && acompanhamTeste.has(a.id);
    const topo = a.e_diretoria || a.e_diretoria_executiva;
    if (sobre === a.id)
      return "border-2 border-dashed border-marca bg-marca-suave";
    if (destino)
      return "border-2 border-marca bg-marca-suave shadow-[0_0_0_4px_rgba(13,107,91,.18)]";
    if (acompanha) return "border-2 border-alerta bg-alerta-suave";
    if (topo)
      return `border ${escolhida ? "border-2 border-alerta" : "border-lateral"} bg-lateral text-white`;
    return `border ${escolhida ? "border-2 border-alerta" : "border-linha"} bg-cartao`;
  };

  return (
    <div
      className={`flex flex-wrap items-start gap-5 ${visao.cheia ? "fixed inset-0 z-40 overflow-auto bg-papel p-4" : ""}`}
      data-testid={visao.cheia ? "organograma-tela-cheia" : undefined}
    >
      <section
        className={`${cartao} flex min-w-0 flex-[999_1_640px] flex-col gap-3 p-4`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Unidade"
            className="flex flex-wrap items-center gap-1 rounded-xl bg-papel p-1"
          >
            {[
              { id: CORPORATIVO, sigla: "CORP" },
              ...unidades.filter((u) => u.ativa),
            ].map((u) => {
              const ativo = u.id === quadro;
              return (
                <button
                  key={u.id}
                  type="button"
                  aria-pressed={ativo}
                  onClick={() =>
                    router.push(`?etapa=${etapa}&quadro=${u.id}`, {
                      scroll: false,
                    })
                  }
                  className={`min-h-9 rounded-lg px-3 py-1.5 font-mono text-[13px] font-bold ${ativo ? "bg-cartao text-tinta shadow-sm" : "text-apagado hover:text-tinta"}`}
                >
                  {u.sigla}
                </button>
              );
            })}
            {etapa === 4 && (
              <button
                type="button"
                onClick={() => setNovaUnidade(true)}
                className="min-h-9 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-marca hover:bg-cartao"
              >
                + Unidade
              </button>
            )}
          </div>
          {etapa === 4 ? (
            <button
              type="button"
              className={botaoPrimario}
              onClick={() => setPedidoCaixa({ tipo: "nova", pai: null })}
            >
              + Nova caixa
            </button>
          ) : (
            <p className={dica}>
              {etapa === 5
                ? "As etiquetas mostram os temas que cada caixa recebe."
                : "Em verde, a caixa que recebe; em laranja, as que acompanham."}
            </p>
          )}
        </div>

        {etapa === 4 && (
          <div
            {...alvoDeArraste(null)}
            data-testid="caixas-soltas"
            className={`flex min-h-16 flex-wrap items-center gap-2 rounded-xl border-2 border-dashed px-3 py-2.5 ${sobre === "soltas" ? "border-marca bg-marca-suave" : "border-linha bg-papel"}`}
          >
            <span className="mr-1 text-[13px] text-apagado">
              <b className="text-tinta">Caixas soltas.</b> As novas aparecem
              aqui: arraste cada uma para cima da caixa onde ela fica.
            </span>
            {soltas.map((a) => (
              <button
                key={a.id}
                type="button"
                {...arrastavel(a)}
                onClick={() => setSel(a.id)}
                aria-label={`${a.sigla} · ${a.nome}, solta${rotuloTestes((dados.contasTeste ?? []).filter((t) => t.area_id === a.id).length)}. Arraste para o lugar ou escolha "Fica abaixo de" no painel.`}
                data-caixa={a.sigla}
                className={`flex cursor-grab flex-col rounded-lg border bg-cartao px-2.5 py-1.5 text-left active:cursor-grabbing ${sel === a.id ? "border-2 border-alerta" : "border-linha"}`}
              >
                <span className="text-[11px] font-bold text-apagado">
                  {a.sigla}
                </span>
                <span className="text-[13px] font-semibold">{a.nome}</span>
                <SeloTeste quantos={(dados.contasTeste ?? []).filter((t) => t.area_id === a.id)} />
              </button>
            ))}
            {!soltas.length && (
              <span className="text-[13px] text-apagado">
                Nenhuma caixa solta.
              </span>
            )}
          </div>
        )}

        <div
          className="flex flex-wrap items-center gap-2"
          role="toolbar"
          aria-label="Visão do organograma"
        >
          <button
            type="button"
            className={botaoMini}
            onClick={() => visao.mudar(zoom / 1.2)}
            disabled={zoom <= ZOOM_MIN}
            aria-label="Diminuir"
          >
            −
          </button>
          <span
            className="min-w-12 text-center text-xs font-semibold tabular-nums text-tinta-2"
            data-testid="zoom-organograma"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className={botaoMini}
            onClick={() => visao.mudar(zoom * 1.2)}
            disabled={zoom >= ZOOM_MAX}
            aria-label="Ampliar"
          >
            +
          </button>
          <button type="button" className={botaoMini} onClick={visao.ajustar}>
            Caber na tela
          </button>
          <button
            type="button"
            className={botaoMini}
            onClick={() => visao.mudar(1)}
          >
            100%
          </button>
          <button
            type="button"
            className={`${botaoMini} ml-auto`}
            onClick={() => visao.setCheia(!visao.cheia)}
            aria-pressed={visao.cheia}
          >
            {visao.cheia ? "Sair da tela cheia" : "Tela cheia"}
          </button>
          <span className="hidden text-xs text-apagado lg:inline">
            Ctrl + roda do mouse amplia · arraste o fundo para navegar
          </span>
        </div>

        <div
          ref={areaVisao}
          {...arrastarFundo}
          className={`cursor-grab overflow-auto rounded-xl bg-[#f8f7f3] bg-[radial-gradient(#d9d4c7_1px,transparent_1px)] [background-size:18px_18px] active:cursor-grabbing ${visao.cheia ? "h-[calc(100vh-14rem)]" : "max-h-[72vh]"}`}
          data-testid="organograma-visual"
        >
          <div className="mx-auto"
            style={{
              width: (desenho.largura + MARGEM * 2) * zoom,
              height: Math.max(desenho.altura, 140) * zoom + MARGEM * 2 * zoom,
            }}
          >
            <div
              className="relative origin-top-left"
              style={{
                width: desenho.largura,
                height: desenho.altura,
                minHeight: 140,
                margin: MARGEM,
                transform: `scale(${zoom})`,
                transformOrigin: "0 0",
              }}
            >
              {desenho.segmentos.map((g, i) => (
                <div
                  key={i}
                  aria-hidden
                  className="absolute rounded-[1px] bg-[#b9b2a2]"
                  style={g}
                />
              ))}
              {desenho.posicoes.map((pos) => {
                const a = porId.get(pos.id)!;
                const gente = pessoasDa(a.id);
                const testes = (dados.contasTeste ?? []).filter((t) => t.area_id === a.id);
                const topo = a.e_diretoria || a.e_diretoria_executiva;
                const temas = etapa === 5 ? temasDaCaixa(a.id) : [];
                const foraDaUnidade =
                  a.ligada_a_id && !ids.has(a.ligada_a_id)
                    ? rotulo(a.ligada_a_id)
                    : null;
                return (
                  <div
                    key={a.id}
                    className="group absolute"
                    style={{
                      left: pos.x,
                      top: pos.y,
                      width: CAIXA_L,
                      height: CAIXA_A,
                    }}
                    data-caixa={a.sigla}
                  >
                    <button
                      type="button"
                      {...arrastavel(a)}
                      {...alvoDeArraste(a.id)}
                      onClick={() => etapa === 4 && setSel(a.id)}
                      onDoubleClick={() =>
                        etapa === 4 &&
                        setPedidoCaixa({ tipo: "editar", caixa: a })
                      }
                      aria-label={`${a.sigla} · ${a.nome}${topo ? " (diretoria)" : ""}, ${gente.length} ${gente.length === 1 ? "pessoa cadastrada" : "pessoas cadastradas"}${rotuloTestes(testes.length)}`}
                      aria-pressed={etapa === 4 ? sel === a.id : undefined}
                      className={`flex size-full flex-col gap-1 overflow-hidden rounded-xl px-3 py-2.5 text-left transition-shadow ${estiloCaixa(a)} ${podeArrastar(a) ? "cursor-grab active:cursor-grabbing" : ""}`}
                    >
                      <span className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-[11px] font-bold tracking-wide ${topo && !(etapa === 6 && rota?.area_id === a.id) ? "text-white/70" : "text-apagado"}`}
                        >
                          {a.sigla}
                        </span>
                        {foraDaUnidade && (
                          <span
                            className={`${chip} max-w-24 truncate bg-papel text-apagado`}
                          >
                            ↑ {foraDaUnidade}
                          </span>
                        )}
                      </span>
                      <span
                        className="line-clamp-2 text-sm font-bold leading-tight"
                        title={a.nome}
                      >
                        {a.nome}
                      </span>
                      {etapa === 5 && temas.length ? (
                        <span className="mt-auto flex flex-wrap gap-1 overflow-hidden">
                          {temas.slice(0, 3).map((t) => (
                            <span
                              key={t}
                              className={`${chip} bg-info-suave text-info`}
                            >
                              {t}
                            </span>
                          ))}
                          {temas.length > 3 && (
                            <span className={`${chip} bg-papel text-apagado`}>
                              +{temas.length - 3}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="mt-auto flex items-center gap-1">
                          {gente.slice(0, 4).map((p) => (
                            <span
                              key={p.id}
                              title={p.nome}
                              className="inline-flex size-6 items-center justify-center rounded-full bg-marca-suave text-[10px] font-bold text-marca-escura"
                            >
                              {iniciais(p.nome)}
                            </span>
                          ))}
                          <span
                            className={`text-xs ${topo && !(etapa === 6 && rota?.area_id === a.id) ? "text-white/70" : "text-apagado"}`}
                          >
                            {gente.length
                              ? gente.length > 4
                                ? `+${gente.length - 4}`
                                : ""
                              : testes.length
                                ? ""
                                : "ninguém"}
                          </span>
                          <SeloTeste quantos={testes} />
                        </span>
                      )}
                    </button>
                    {etapa === 4 && (
                      <div className="absolute -bottom-4 left-1/2 z-10 flex -translate-x-1/2 gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          className="min-h-[30px] whitespace-nowrap rounded-md bg-marca px-2 py-1 text-xs font-bold text-sobre-forte shadow"
                          onClick={() =>
                            setPedidoPessoa({ caixa: a, pessoa: null })
                          }
                          aria-label={`Adicionar pessoa em ${a.sigla}`}
                        >
                          + Pessoa
                        </button>
                        <button
                          type="button"
                          className="min-h-[30px] whitespace-nowrap rounded-md bg-marca px-2 py-1 text-xs font-bold text-sobre-forte shadow"
                          onClick={() =>
                            setPedidoCaixa({ tipo: "nova", pai: a })
                          }
                          aria-label={`Nova caixa abaixo de ${a.sigla}`}
                        >
                          + Caixa abaixo
                        </button>
                        <button
                          type="button"
                          className="min-h-[30px] whitespace-nowrap rounded-md border border-marca/30 bg-cartao px-2 py-1 text-xs font-bold text-marca-escura shadow"
                          onClick={() =>
                            setPedidoCaixa({ tipo: "editar", caixa: a })
                          }
                          aria-label={`Editar ${a.sigla}`}
                        >
                          Editar
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {!desenho.posicoes.length && (
                <p className="p-4 text-sm text-apagado">
                  Este quadro ainda não tem caixas. Clique em{" "}
                  <b>+ Nova caixa</b>.
                </p>
              )}
            </div>
          </div>
        </div>

        {dados.contasTeste === null && (
          <p className={dica} data-testid="contas-teste-indisponiveis">
            Contas de teste indisponíveis no momento: as caixas podem ter contas de teste que não aparecem aqui.
          </p>
        )}
        {etapa === 4 && (
          <p className={dica}>
            Clique numa caixa para ver e mudar no painel ao lado; passe o mouse
            para adicionar pessoa, criar caixa abaixo ou editar (ou dê dois
            cliques nela). Para mudar uma caixa de lugar, arraste e solte em
            cima da caixa de cima, ou use &quot;Fica abaixo de&quot; no painel.
            Dá para desfazer.
          </p>
        )}
        {etapa === 4 && desativadas.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-apagado">
            Desativadas:
            {desativadas.map((a) => (
              <button
                key={a.id}
                type="button"
                className={botaoMini}
                disabled={pendente}
                onClick={() =>
                  executar(() =>
                    reativarCaixa({ entidade_id: entidade.id, id: a.id }),
                  )
                }
                aria-label={`Reativar ${a.sigla}`}
              >
                {a.sigla} · Reativar
              </button>
            ))}
          </p>
        )}
        {etapa === 4 && <CaixaMaximaFunil dados={dados} unidadeId={unidadeId} />}
        {etapa === 4 && unidadeId === null && dados.entradaLigada && <CaixaProtocoloFunil dados={dados} />}
        {etapa === 6 && (
          <TabelaRotas ctx={ctx} tema={temaTeste} aoEscolher={setTemaTeste} />
        )}
      </section>

      <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
        {etapa === 4 && (
          <PainelCaixa
            ctx={ctx}
            caixa={selecionada}
            aoEditar={(a) => setPedidoCaixa({ tipo: "editar", caixa: a })}
            aoNovaAbaixo={(a) => setPedidoCaixa({ tipo: "nova", pai: a })}
            aoPessoa={(pedido) => setPedidoPessoa(pedido)}
            aoDesativada={() => setSel(inicial)}
          />
        )}
        {etapa === 5 && <PainelTemas ctx={ctx} />}
        {etapa === 6 && (
          <PainelTestar
            ctx={ctx}
            tema={temaTeste}
            aoTema={setTemaTeste}
            quadro={quadro}
          />
        )}
      </aside>

      <ModalCaixa
        pedido={pedidoCaixa}
        entidadeId={entidade.id}
        unidadeId={unidadeId}
        rotulo={(id) => rotulo(id)}
        aoFechar={() => setPedidoCaixa(null)}
        aoCriar={(id) => setSel(id)}
      />
      <ModalPessoa
        pedido={pedidoPessoa}
        entidadeId={entidade.id}
        cargos={dados.cargos}
        unidades={unidades}
        areas={areas}
        rotulo={(id) => rotulo(id)}
        aoFechar={() => setPedidoPessoa(null)}
      />
      <Janela
        aberta={novaUnidade}
        aoFechar={() => setNovaUnidade(false)}
        titulo="Nova unidade"
        subtitulo="A unidade já nasce com a caixa da Diretoria."
      >
        <FormNovaUnidade
          entidadeId={entidade.id}
          compacto
          aoCriar={(id) => {
            setNovaUnidade(false);
            router.push(`?etapa=4&quadro=${id}`, { scroll: false });
          }}
        />
      </Janela>
    </div>
  );
}

/** Para leitores de tela: ", 3 contas de teste" (S3 da auditoria do PR #34). */
function rotuloTestes(n: number) {
  return n ? `, ${n} ${n === 1 ? "conta de teste" : "contas de teste"}` : "";
}

/** Contas de teste da caixa: não são pessoas do funil; aparecem com o selo, sem contar como pessoa. */
function SeloTeste({ quantos }: { quantos: { nome: string }[] }) {
  if (!quantos.length) return null;
  return (
    <span
      className="w-fit rounded-full border border-dashed border-current px-1.5 text-[0.6875rem] font-semibold"
      title={quantos.map((t) => t.nome).join(", ")}
      data-testid="selo-teste"
    >
      {quantos.length === 1 ? "1 conta de teste" : `${quantos.length} contas de teste`}
    </span>
  );
}
