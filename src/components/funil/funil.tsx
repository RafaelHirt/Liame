"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { marcarEtapa } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { ABAS, abaDaEtapa, etapaDaAba, type Aba, type NumeroEtapa } from "@/lib/funil";
import { progressoPainel } from "@/lib/painel-implantacao";
import type { DadosImplantacao } from "@/lib/implantacao";
import { botaoPrimario, botaoSecundario, ProvedorAviso } from "./comum";
import { EtapaCargos } from "./etapa-cargos";
import { EtapaEntidade } from "./etapa-entidade";
import { EtapaLiberar } from "./etapa-liberar";
import { EtapaUnidades } from "./etapa-unidades";
import { Quadro } from "./quadro";

const n = (v: number, um: string, varios: string) => `${v} ${v === 1 ? um : varios}`;

/**
 * Passo a passo da implantação no molde do UX Pilot (pacote UX): 5 abas (Entidade, Estrutura,
 * Pessoas, Temas e destino, Liberar acesso) sobre as 7 etapas de antes, que seguem valendo por
 * dentro (URL e etapa guardada para retomar, S1). Cada ação grava na hora; nada trava a navegação
 * entre as abas: só a ativação confere os obrigatórios (no banco). Ao lado, "Para liberar" mostra
 * o que falta em qualquer aba.
 */
export function Funil({ dados, etapa, quadro, administradores }: { dados: DadosImplantacao; etapa: NumeroEtapa; quadro: string; administradores: ReactNode }) {
  const { entidade, unidades, areas, cargos, pessoas, temas } = dados;

  useEffect(() => {
    if (entidade.implantacao_etapa !== etapa) void marcarEtapa(entidade.id, etapa);
  }, [entidade.id, entidade.implantacao_etapa, etapa]);

  const aba = abaDaEtapa(etapa);
  const resumos: Record<Aba["n"], string> = {
    1: entidade.sigla,
    2: `${n(unidades.filter((u) => u.ativa).length, "unidade", "unidades")} · ${n(cargos.filter((c) => c.ativo).length, "cargo", "cargos")}`,
    3: `${n(areas.filter((a) => a.ativa).length, "caixa", "caixas")} · ${n(pessoas.filter((p) => p.situacao !== "desligada").length, "pessoa", "pessoas")}`,
    4: n(temas.length, "tema", "temas"),
    5: `${pessoas.filter((p) => p.situacao === "a_convidar").length} a convidar`,
  };
  const href = (e: number) => (e >= 4 && e <= 6 ? `?etapa=${e}&quadro=${quadro}` : `?etapa=${e}`);
  const anterior = ABAS.find((x) => x.n === aba.n - 1);
  const proxima = ABAS.find((x) => x.n === aba.n + 1);
  const progresso = progressoPainel(dados.painel);
  // I2 (auditoria do PR #26): "Para liberar" é da implantação; entidade ativa ou suspensa não
  // ganha quadro de pendências de liberação (os controles de cada aba seguem iguais).
  const mostrarParaLiberar = aba.n !== 5 && entidade.situacao === "implantacao";

  return (
    <ProvedorAviso>
      <nav aria-label="Etapas da implantação" className="-mx-1 mb-5 overflow-x-auto rounded-xl border border-linha bg-cartao p-1.5 shadow-[0_1px_2px_#142c2810]">
        <ol className="grid min-w-max grid-cols-5 gap-1.5">
          {ABAS.map((x) => {
            const atual = x.n === aba.n;
            return (
              <li key={x.n}>
                <Link
                  href={href(etapaDaAba(x))}
                  scroll={false}
                  aria-current={atual ? "step" : undefined}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-lg px-3 py-1.5 text-center ${atual ? "bg-marca text-sobre-forte" : "text-tinta hover:bg-linha-2"}`}
                  data-etapa-link={x.n}
                >
                  <span className="text-sm font-bold">
                    {x.n}. {x.rotulo}
                  </span>
                  <span className={`text-xs ${atual ? "text-sobre-forte/80" : "text-apagado"}`}>{resumos[x.n]}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className={mostrarParaLiberar ? "grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]" : ""}>
        <div className="min-w-0">
          <h2 className="sr-only">
            {aba.n}. {aba.rotulo}
          </h2>
          {aba.n === 1 && <EtapaEntidade key={`${entidade.nome}-${entidade.cnpj}`} entidade={entidade} />}
          {aba.n === 2 && (
            <div className="flex flex-col gap-6">
              <EtapaUnidades entidade={entidade} unidades={unidades} areas={areas} pessoas={pessoas} importacoes={dados.importacoes} />
              <section aria-label="Cargos" id="cargos" className="scroll-mt-4">
                <EtapaCargos entidade={entidade} unidades={unidades} padroes={dados.padroes} cargos={cargos} pessoas={pessoas} />
              </section>
            </div>
          )}
          {aba.n === 3 && <Quadro key={`4-${quadro}`} etapa={4} dados={dados} quadro={quadro} />}
          {aba.n === 4 && (
            <>
              {/* Temas e o destino de cada ofício na mesma aba: escolher a caixa ou conferir para onde vai. */}
              <nav aria-label="Temas e destino" className="mb-3 inline-flex rounded-lg border border-linha bg-cartao p-1">
                {[
                  { e: 5, rotulo: "Caixa de cada tema" },
                  { e: 6, rotulo: "Conferir destino" },
                ].map((v) => (
                  <Link
                    key={v.e}
                    href={href(v.e)}
                    scroll={false}
                    aria-current={etapa === v.e ? "page" : undefined}
                    className="rounded-md px-3.5 py-2 text-sm font-semibold text-apagado hover:text-tinta aria-[current=page]:bg-marca-suave aria-[current=page]:text-marca-escura"
                  >
                    {v.rotulo}
                  </Link>
                ))}
              </nav>
              <Quadro key={`${etapa}-${quadro}`} etapa={etapa === 6 ? 6 : 5} dados={dados} quadro={quadro} />
            </>
          )}
          {aba.n === 5 && <EtapaLiberar dados={dados} administradores={administradores} />}
        </div>

        {mostrarParaLiberar && (
          <aside className="rounded-xl border border-linha bg-cartao p-4 shadow-[0_1px_2px_#142c2810] xl:sticky xl:top-4" aria-label="Para liberar" data-testid="para-liberar">
            <p className="font-bold">Para liberar</p>
            <p className="text-xs text-apagado" data-testid="para-liberar-contagem">
              {progresso.feitos} de {progresso.total} obrigatórios
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-linha-2" aria-hidden>
              <div className="h-full rounded-full bg-marca" style={{ width: `${progresso.percentual}%` }} data-testid="para-liberar-barra" data-percentual={progresso.percentual} />
            </div>
            <ul className="mt-3 space-y-2.5">
              {dados.painel.map((c) => (
                <li key={c.etapa} className="flex items-start gap-2 text-sm" data-pendencia={c.etapa} data-ok={c.ok ? "sim" : "nao"}>
                  <span
                    aria-hidden
                    className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold text-sobre-forte ${c.ok ? "bg-marca" : c.obrigatoria ? "bg-perigo" : "bg-alerta"}`}
                  >
                    {c.ok ? "✓" : "!"}
                  </span>
                  <span className="min-w-0">
                    <span className="font-semibold">{c.rotulo}</span>
                    {!c.obrigatoria && <span className="text-apagado"> (aviso)</span>}
                    {!c.ok && c.detalhe && <span className="block text-xs text-apagado">{c.detalhe}</span>}
                    <span className="sr-only">{c.ok ? " concluído" : " pendente"}</span>
                  </span>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      {/* C7: barra de ações presa ao rodapé, igual em todas as abas. */}
      <div className="sticky bottom-0 z-10 mt-6 flex items-center justify-between gap-3 border-t border-linha bg-papel/95 py-3 backdrop-blur" data-testid="barra-etapa">
        {anterior ? (
          <Link href={href(etapaDaAba(anterior))} scroll={false} className={botaoSecundario}>
            ‹ {anterior.rotulo}
          </Link>
        ) : (
          <span />
        )}
        {proxima && (
          <Link href={href(etapaDaAba(proxima))} scroll={false} className={botaoPrimario} data-testid="continuar">
            Continuar: {proxima.rotulo} ›
          </Link>
        )}
      </div>
    </ProvedorAviso>
  );
}
