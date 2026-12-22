"use client";

import { useState } from "react";
import { criarCargo, importarCargos, removerCargo, salvarCargo } from "@/app/liame/(painel)/entidades/[id]/acoes";
import type { CargoFunil, CargoPadrao, EntidadeFunil, PessoaFunil, UnidadeFunil } from "@/lib/implantacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, botaoSecundario, campo, cartao, chip, dica, rotuloCampo, useAcao } from "./comum";

const normal = (s: string) => s.trim().toLocaleLowerCase("pt-BR");
const CORP = "corporativo";
const opcao = "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-linha bg-cartao px-3 py-1.5 text-sm";
const opcaoMarcada = "border-marca bg-marca-suave";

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
  const ativas = unidades.filter((u) => u.ativa);
  // Onde o cargo novo vale: Corporativo e unidades. Tudo marcado = a entidade toda (padrão).
  const [marcados, setMarcados] = useState<Set<string> | null>(null);
  const escopos = [CORP, ...ativas.map((u) => u.id)];
  const sel = marcados ?? new Set(escopos);
  const todos = escopos.every((e) => sel.has(e));
  const alternar = (id: string) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setMarcados(n);
  };
  const naEntidade = new Set(cargos.filter((c) => c.unidade_id === null && !c.corporativo).map((c) => normal(c.nome)));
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
          <p className="text-[13px] text-apagado">É desta lista que você escolhe o cargo ao cadastrar uma pessoa. Um cargo pode valer para a entidade toda, só para o Corporativo ou só para algumas unidades.</p>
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
                  valePara={c.unidade_id ? `Só ${siglaUnidade.get(c.unidade_id) ?? "unidade"}` : c.corporativo ? "Só Corporativo" : "Toda a entidade"}
                  qtd={qtd(c.id)}
                />
              ))}
            </tbody>
          </table>
          {!cargos.length && <p className={`${dica} py-3`}>Nenhum cargo ainda. Importe do catálogo ao lado ou crie abaixo.</p>}
        </div>
        <form
          className="flex flex-col gap-3 border-t border-linha-2 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            executar(
              () =>
                criarCargo({
                  entidade_id: entidade.id,
                  nome: novo,
                  todos,
                  corporativo: sel.has(CORP),
                  unidades: ativas.filter((u) => sel.has(u.id)).map((u) => u.id),
                }),
              { aoConcluir: () => setNovo("") },
            );
          }}
        >
          <label className={rotuloCampo}>
            Novo cargo
            <input value={novo} onChange={(e) => setNovo(e.target.value)} maxLength={80} placeholder="Ex.: Supervisor(a) de hotelaria" className={campo} />
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-[13px] font-medium text-tinta-2">Vale para</legend>
            <div className="flex flex-wrap gap-2">
              <label className={`${opcao} ${todos ? opcaoMarcada : ""}`}>
                <input type="checkbox" checked={todos} onChange={() => setMarcados(todos ? new Set() : new Set(escopos))} className="accent-marca" />
                Marcar todos
              </label>
              <label className={`${opcao} ${sel.has(CORP) ? opcaoMarcada : ""}`}>
                <input type="checkbox" checked={sel.has(CORP)} onChange={() => alternar(CORP)} className="accent-marca" aria-label="Vale para o Corporativo" />
                Corporativo
              </label>
              {ativas.map((u) => (
                <label key={u.id} className={`${opcao} ${sel.has(u.id) ? opcaoMarcada : ""}`}>
                  <input type="checkbox" checked={sel.has(u.id)} onChange={() => alternar(u.id)} className="accent-marca" aria-label={`Vale para ${u.sigla}`} />
                  <span className="font-mono">{u.sigla}</span>
                </label>
              ))}
            </div>
            <span className="text-xs text-apagado">
              {todos ? "Vale para a entidade toda." : sel.size ? "Cria um cargo para cada lugar marcado." : "Marque pelo menos um lugar."}
            </span>
          </fieldset>
          <div>
            <button type="submit" className={botaoSecundario} disabled={pendente || novo.trim().length < 2 || sel.size === 0}>
              Criar cargo
            </button>
          </div>
        </form>
        <p className={dica}>Cargo sem ninguém pode ser excluído. Cargo em uso só pode ser desativado: some da lista de escolha, e quem já tem continua com ele.</p>
      </section>
    </div>
  );
}
