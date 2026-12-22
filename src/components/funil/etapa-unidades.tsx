"use client";

import Link from "next/link";
import { useState } from "react";
import { ativarUnidade, criarUnidade, excluirUnidade, renomearUnidade } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { CORPORATIVO } from "@/lib/funil";
import type { AreaFunil, EntidadeFunil, PessoaFunil, UnidadeFunil } from "@/lib/implantacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, campo, cartao, chip, dica, Erro, rotuloCampo, useAcao } from "./comum";

function plural(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`;
}

/** Formulário de unidade nova (etapa 2 e botão "+ Unidade" do organograma). */
export function FormNovaUnidade({ entidadeId, aoCriar, compacto = false }: { entidadeId: string; aoCriar?: (id: string) => void; compacto?: boolean }) {
  const [sigla, setSigla] = useState("");
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const { executar, pendente } = useAcao();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setErro(null);
        if (!sigla.trim() || !nome.trim()) return setErro("Informe a sigla e o nome.");
        await executar(() => criarUnidade({ entidade_id: entidadeId, sigla, nome }), {
          aoConcluir: (r) => {
            setSigla("");
            setNome("");
            if (r.id) aoCriar?.(r.id);
          },
        });
      }}
    >
      <div className="flex flex-wrap gap-2.5">
        <label className={`${rotuloCampo} flex-[1_1_100px]`}>
          Sigla
          <input value={sigla} onChange={(e) => setSigla(e.target.value.toUpperCase())} maxLength={12} placeholder="HXX" autoComplete="off" className={`${campo} font-mono uppercase`} />
        </label>
        <label className={`${rotuloCampo} flex-[3_1_200px]`}>
          Nome
          <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} placeholder="Hospital ..." autoComplete="off" className={campo} />
        </label>
      </div>
      <Erro texto={erro} />
      <div>
        <button type="submit" className={botaoPrimario} disabled={pendente}>
          {pendente ? "Criando…" : "Criar unidade"}
        </button>
      </div>
      {!compacto && <p className={dica}>A unidade já nasce com a caixa da Diretoria. Só dá para excluir uma unidade que ainda não tem pessoas, processos nem caixas além da Diretoria.</p>}
    </form>
  );
}

function LinhaUnidade({ entidade, u, caixas, pessoas }: { entidade: EntidadeFunil; u: UnidadeFunil; caixas: number; pessoas: number }) {
  const [nome, setNome] = useState(u.nome);
  const { executar, pendente } = useAcao();
  const podeExcluir = entidade.situacao === "implantacao" && caixas <= 1 && pessoas === 0;
  const salvarNome = () => {
    if (nome.trim() && nome.trim() !== u.nome) executar(() => renomearUnidade({ entidade_id: entidade.id, id: u.id, nome }));
  };
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border border-linha px-3.5 py-3 ${u.ativa ? "" : "opacity-60"}`} data-unidade={u.sigla}>
      <span className={`${chip} bg-lateral font-mono text-white`}>{u.sigla}</span>
      <span className="min-w-48 flex-1">
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          onBlur={salvarNome}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), salvarNome())}
          aria-label={`Nome da unidade ${u.sigla}`}
          className={`${campo} py-2`}
        />
      </span>
      <span className="text-[13px] text-apagado">
        {plural(caixas, "caixa", "caixas")} · {plural(pessoas, "pessoa", "pessoas")}
        {!u.ativa && " · desativada"}
      </span>
      {u.ativa && (
        <Link href={`?etapa=4&quadro=${u.id}`} className={botaoMini}>
          Montar organograma
        </Link>
      )}
      {podeExcluir ? (
        <button type="button" className={botaoMiniPerigo} disabled={pendente} onClick={() => executar(() => excluirUnidade({ id: u.id }))} aria-label={`Excluir ${u.sigla}`}>
          Excluir
        </button>
      ) : (
        <button
          type="button"
          className={botaoMini}
          disabled={pendente}
          onClick={() => executar(() => ativarUnidade({ entidade_id: entidade.id, id: u.id, ativa: !u.ativa }))}
          aria-label={`${u.ativa ? "Desativar" : "Reativar"} ${u.sigla}`}
        >
          {u.ativa ? "Desativar" : "Reativar"}
        </button>
      )}
    </div>
  );
}

/** Etapa 2 · Unidades: cada uma nasce com a Diretoria; o Corporativo veio com a entidade. */
export function EtapaUnidades({ entidade, unidades, areas, pessoas }: { entidade: EntidadeFunil; unidades: UnidadeFunil[]; areas: AreaFunil[]; pessoas: PessoaFunil[] }) {
  const caixasDe = (u: string | null) => areas.filter((a) => a.unidade_id === u && a.ativa).length;
  const areaUnidade = new Map(areas.map((a) => [a.id, a.unidade_id]));
  const pessoasDe = (u: string | null) => pessoas.filter((p) => p.situacao !== "desligada" && p.area_id && areaUnidade.get(p.area_id) === u).length;
  return (
    <div className="flex flex-wrap items-start gap-5">
      <section className={`${cartao} flex flex-[999_1_560px] flex-col gap-3 p-[22px]`}>
        <div>
          <p className="text-xl font-bold">Unidades de {entidade.sigla}</p>
          <p className="text-[13px] text-apagado">Cada unidade já nasce com a caixa da Diretoria. O Corporativo veio com a entidade.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-linha bg-papel px-3.5 py-3">
          <span className={`${chip} bg-lateral font-mono text-white`}>CORP</span>
          <span className="min-w-48 flex-1 text-sm font-medium">Corporativo</span>
          <span className="text-[13px] text-apagado">
            {plural(caixasDe(null), "caixa", "caixas")} · {plural(pessoasDe(null), "pessoa", "pessoas")}
          </span>
          <Link href={`?etapa=4&quadro=${CORPORATIVO}`} className={botaoMini}>
            Montar organograma
          </Link>
        </div>
        {unidades.map((u) => (
          <LinhaUnidade key={`${u.id}-${u.nome}`} entidade={entidade} u={u} caixas={caixasDe(u.id)} pessoas={pessoasDe(u.id)} />
        ))}
        {!unidades.length && <p className={dica}>Nenhuma unidade ainda. Cadastre a primeira ao lado (hospital, UPA…).</p>}
      </section>
      <aside className={`${cartao} flex flex-[1_1_300px] flex-col gap-3 p-[22px]`}>
        <p className="text-[17px] font-bold">Nova unidade</p>
        <FormNovaUnidade entidadeId={entidade.id} />
      </aside>
    </div>
  );
}
