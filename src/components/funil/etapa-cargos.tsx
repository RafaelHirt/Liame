"use client";

import { useState } from "react";
import { importarCargos, removerCargo, salvarCargo } from "@/app/liame/(painel)/entidades/[id]/acoes";
import type { CargoFunil, CargoPadrao, EntidadeFunil, PessoaFunil, UnidadeFunil } from "@/lib/implantacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, botaoSecundario, campo, cartao, chip, dica, rotuloCampo, useAcao } from "./comum";

const normal = (s: string) => s.trim().toLocaleLowerCase("pt-BR");

function LinhaCargo({ entidade, c, valePara, qtd }: { entidade: EntidadeFunil; c: CargoFunil; valePara: string; qtd: number }) {
  const [nome, setNome] = useState(c.nome);
  const { executar, pendente } = useAcao();
  const salvar = () => {
    if (nome.trim() && nome.trim() !== c.nome) executar(() => salvarCargo({ entidade_id: entidade.id, id: c.id, unidade_id: c.unidade_id, nome }));
  };
  return (
    <tr className={c.ativo ? "" : "opacity-55"} data-cargo={c.nome}>
      <td className="py-2 pr-3">
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          onBlur={salvar}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), salvar())}
          aria-label={`Nome do cargo ${c.nome}`}
          className={`${campo} py-1.5`}
        />
      </td>
      <td className="py-2 pr-3 text-sm">{valePara}</td>
      <td className="py-2 pr-3">
        <span className={`${chip} ${c.cargo_padrao_id ? "bg-info-suave text-info" : "bg-alerta-suave text-alerta"}`}>{c.cargo_padrao_id ? "Padrão" : "Próprio"}</span>
      </td>
      <td className="py-2 pr-3 text-sm tabular-nums">{qtd}</td>
      <td className="py-2 text-right">
        {!c.ativo ? (
          <button type="button" className={botaoMini} disabled={pendente} onClick={() => executar(() => salvarCargo({ entidade_id: entidade.id, id: c.id, unidade_id: c.unidade_id, nome: c.nome }))}>
            Reativar
          </button>
        ) : (
          <button
            type="button"
            className={qtd ? botaoMini : botaoMiniPerigo}
            disabled={pendente}
            onClick={() => executar(() => removerCargo({ id: c.id }))}
            aria-label={`${qtd ? "Desativar" : "Excluir"} ${c.nome}`}
          >
            {qtd ? "Desativar" : "Excluir"}
          </button>
        )}
      </td>
    </tr>
  );
}

/** Etapa 3 · Cargos: catálogo padrão do Liame e cargos próprios. O cargo não dá permissão. */
export function EtapaCargos({ entidade, unidades, padroes, cargos, pessoas }: {
  entidade: EntidadeFunil;
  unidades: UnidadeFunil[];
  padroes: CargoPadrao[];
  cargos: CargoFunil[];
  pessoas: PessoaFunil[];
}) {
  const { executar, pendente } = useAcao();
  const [novo, setNovo] = useState("");
  const [escopo, setEscopo] = useState("");
  const naEntidade = new Set(cargos.filter((c) => c.unidade_id === null).map((c) => normal(c.nome)));
  const faltam = padroes.filter((p) => !naEntidade.has(normal(p.nome)));
  const siglaUnidade = new Map(unidades.map((u) => [u.id, u.sigla]));
  const qtd = (id: string) => pessoas.filter((p) => p.cargo_id === id && p.situacao !== "desligada").length;
  const ordenados = [...cargos].sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, "pt-BR"));

  return (
    <div className="flex flex-wrap items-start gap-5">
      <section className={`${cartao} flex flex-[1_1_320px] flex-col gap-3 p-[22px]`}>
        <div>
          <p className="text-[17px] font-bold">Catálogo padrão do Liame</p>
          <p className="text-[13px] text-apagado">Cargos comuns em entidades de saúde. Importe os que servem e ajuste os nomes depois.</p>
        </div>
        <ul className="flex flex-col divide-y divide-linha-2">
          {padroes.map((p) => {
            const importado = naEntidade.has(normal(p.nome));
            return (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{p.nome}</span>
                {importado ? (
                  <span className={`${chip} bg-marca-suave text-marca-escura`}>Na entidade</span>
                ) : (
                  <button type="button" className={botaoMini} disabled={pendente} onClick={() => executar(() => importarCargos({ entidade_id: entidade.id, padroes: [p.id] }))} aria-label={`Importar ${p.nome}`}>
                    Importar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <div>
          <button type="button" className={botaoPrimario} disabled={pendente || !faltam.length} onClick={() => executar(() => importarCargos({ entidade_id: entidade.id, padroes: faltam.map((p) => p.id) }))}>
            Importar todos que faltam{faltam.length ? ` (${faltam.length})` : ""}
          </button>
        </div>
      </section>
      <section className={`${cartao} flex flex-[999_1_560px] flex-col gap-3 p-[22px]`}>
        <div>
          <p className="text-[17px] font-bold">Cargos da entidade</p>
          <p className="text-[13px] text-apagado">É desta lista que você escolhe o cargo ao cadastrar uma pessoa. Um cargo pode valer para a entidade toda ou só para uma unidade.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-linha text-xs font-semibold text-apagado">
                <th className="py-2 pr-3">Cargo</th>
                <th className="py-2 pr-3">Vale para</th>
                <th className="py-2 pr-3">Origem</th>
                <th className="py-2 pr-3">Pessoas</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linha-2">
              {ordenados.map((c) => (
                <LinhaCargo
                  key={`${c.id}-${c.nome}`}
                  entidade={entidade}
                  c={c}
                  valePara={c.unidade_id ? `Só ${siglaUnidade.get(c.unidade_id) ?? "unidade"}` : "Toda a entidade"}
                  qtd={qtd(c.id)}
                />
              ))}
            </tbody>
          </table>
          {!cargos.length && <p className={`${dica} py-3`}>Nenhum cargo ainda. Importe do catálogo ao lado ou crie abaixo.</p>}
        </div>
        <form
          className="flex flex-wrap items-end gap-2.5 border-t border-linha-2 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            executar(() => salvarCargo({ entidade_id: entidade.id, id: null, unidade_id: escopo || null, nome: novo }), { aoConcluir: () => setNovo("") });
          }}
        >
          <label className={`${rotuloCampo} flex-[2_1_220px]`}>
            Novo cargo
            <input value={novo} onChange={(e) => setNovo(e.target.value)} maxLength={80} placeholder="Ex.: Supervisor(a) de hotelaria" className={campo} />
          </label>
          <label className={`${rotuloCampo} flex-[1_1_160px]`}>
            Vale para
            <select value={escopo} onChange={(e) => setEscopo(e.target.value)} className={campo}>
              <option value="">Toda a entidade</option>
              {unidades
                .filter((u) => u.ativa)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    Só {u.sigla}
                  </option>
                ))}
            </select>
          </label>
          <button type="submit" className={botaoSecundario} disabled={pendente || novo.trim().length < 2}>
            Criar cargo
          </button>
        </form>
        <p className={dica}>Cargo sem ninguém pode ser excluído. Cargo em uso só pode ser desativado: some da lista de escolha, e quem já tem continua com ele.</p>
      </section>
    </div>
  );
}
