"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { marcarEtapa } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { ETAPAS, type NumeroEtapa } from "@/lib/funil";
import type { DadosImplantacao } from "@/lib/implantacao";
import { botaoPrimario, botaoSecundario, ProvedorAviso } from "./comum";
import { EtapaCargos } from "./etapa-cargos";
import { EtapaEntidade } from "./etapa-entidade";
import { EtapaLiberar } from "./etapa-liberar";
import { EtapaUnidades } from "./etapa-unidades";
import { Quadro } from "./quadro";

const n = (v: number, um: string, varios: string) => `${v} ${v === 1 ? um : varios}`;

/**
 * Passo a passo da implantação (Fase 2.5b1), fiel ao protótipo validado: 7 etapas em abas, cada
 * ação grava na hora, e a etapa em uso fica guardada para retomar dali (S1). Nada trava a
 * navegação entre as etapas: só a ativação confere os obrigatórios (no banco).
 */
export function Funil({ dados, etapa, quadro, administradores }: { dados: DadosImplantacao; etapa: NumeroEtapa; quadro: string; administradores: ReactNode }) {
  const { entidade, unidades, areas, cargos, pessoas, temas } = dados;

  useEffect(() => {
    if (entidade.implantacao_etapa !== etapa) void marcarEtapa(entidade.id, etapa);
  }, [entidade.id, entidade.implantacao_etapa, etapa]);

  const ativas = unidades.filter((u) => u.ativa).length;
  const aConvidar = pessoas.filter((p) => p.situacao === "a_convidar").length;
  const resumos: Record<NumeroEtapa, string> = {
    1: entidade.sigla,
    2: n(ativas, "unidade", "unidades"),
    3: n(cargos.filter((c) => c.ativo).length, "cargo", "cargos"),
    4: `${n(areas.filter((a) => a.ativa).length, "caixa", "caixas")} · ${n(pessoas.filter((p) => p.situacao !== "desligada").length, "pessoa", "pessoas")}`,
    5: n(temas.length, "tema", "temas"),
    6: "para onde vai cada ofício",
    7: `${aConvidar} a convidar`,
  };
  const href = (e: number) => (e >= 4 && e <= 6 ? `?etapa=${e}&quadro=${quadro}` : `?etapa=${e}`);
  const anterior = ETAPAS.find((x) => x.n === etapa - 1);
  const proxima = ETAPAS.find((x) => x.n === etapa + 1);

  return (
    <ProvedorAviso>
      <nav aria-label="Etapas da implantação" className="-mx-1 mb-5 overflow-x-auto rounded-[14px] border border-linha bg-cartao px-3 py-2.5">
        <ol className="flex min-w-max items-center gap-1.5">
          {ETAPAS.map((e, i) => {
            const atual = e.n === etapa;
            return (
              <li key={e.n} className="flex items-center gap-1.5">
                <Link
                  href={href(e.n)}
                  scroll={false}
                  aria-current={atual ? "step" : undefined}
                  className={`flex min-h-12 items-center gap-2.5 rounded-[10px] py-2 pl-2 pr-3 text-left ${atual ? "bg-marca-suave" : "hover:bg-papel"}`}
                  data-etapa-link={e.n}
                >
                  <span className={`inline-flex size-[30px] items-center justify-center rounded-full text-sm font-bold ${atual ? "bg-marca text-white" : "bg-linha-2 text-tinta-2"}`}>{e.n}</span>
                  <span className="flex flex-col leading-tight">
                    <span className="text-sm font-bold text-tinta">{e.rotulo}</span>
                    <span className="text-xs text-apagado">{resumos[e.n]}</span>
                  </span>
                </Link>
                {i < ETAPAS.length - 1 && (
                  <span aria-hidden className="px-0.5 text-lg text-[#b9b2a2]">
                    ›
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <h2 className="sr-only">
        Etapa {etapa}: {ETAPAS[etapa - 1]!.rotulo}
      </h2>
      {etapa === 1 && <EtapaEntidade key={`${entidade.nome}-${entidade.cnpj}`} entidade={entidade} />}
      {etapa === 2 && <EtapaUnidades entidade={entidade} unidades={unidades} areas={areas} pessoas={pessoas} importacoes={dados.importacoes} />}
      {etapa === 3 && <EtapaCargos entidade={entidade} unidades={unidades} padroes={dados.padroes} cargos={cargos} pessoas={pessoas} />}
      {(etapa === 4 || etapa === 5 || etapa === 6) && <Quadro key={`${etapa}-${quadro}`} etapa={etapa} dados={dados} quadro={quadro} />}
      {etapa === 7 && <EtapaLiberar dados={dados} administradores={administradores} />}

      {/* C7: barra de ações presa ao rodapé, na largura do conteúdo, igual em todas as etapas. */}
      <div className="sticky bottom-0 z-10 mt-6 flex items-center justify-between gap-3 border-t border-linha bg-papel/95 py-3 backdrop-blur" data-testid="barra-etapa">
        {anterior ? (
          <Link href={href(anterior.n)} scroll={false} className={botaoSecundario}>
            ‹ {anterior.rotulo}
          </Link>
        ) : (
          <span />
        )}
        {proxima && (
          <Link href={href(proxima.n)} scroll={false} className={botaoPrimario} data-testid="continuar">
            Continuar: {proxima.rotulo} ›
          </Link>
        )}
      </div>
    </ProvedorAviso>
  );
}

