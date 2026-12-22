"use client";

import Link from "next/link";
import { useState } from "react";
import { ativarUnidade, criarUnidade, excluirUnidade, renomearUnidade } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { CORPORATIVO } from "@/lib/funil";
import type { AreaFunil, EntidadeFunil, ImportacaoFunil, PessoaFunil, UnidadeFunil } from "@/lib/implantacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, botaoSecundario, campo, cartao, chip, dica, Erro, rotuloCampo, useAcao } from "./comum";
import { ImportarDocumento } from "./importar";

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
      className="flex flex-col gap-3.5"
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
      <label className={rotuloCampo}>
        Nome
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} placeholder="Ex.: Hospital Regional do Cerrado" autoComplete="off" className={campo} />
      </label>
      <div className="flex flex-col gap-1.5">
        <label className={rotuloCampo}>
          Sigla
          <input
            value={sigla}
            onChange={(e) => setSigla(e.target.value.toUpperCase())}
            maxLength={12}
            placeholder="Ex.: HRC"
            autoComplete="off"
            aria-describedby={compacto ? undefined : "sigla-unidade-dica"}
            className={`${campo} max-w-40 font-mono uppercase`}
          />
        </label>
        {!compacto && (
          <span id="sigla-unidade-dica" className="text-xs text-apagado">
            Aparece no caminho das caixas (ex.: {sigla.trim() || "HRC"}/GEFIN).
          </span>
        )}
      </div>
      <Erro texto={erro} />
      <button type="submit" className={`${botaoPrimario} w-full`} disabled={pendente}>
        {pendente ? "Criando…" : "Criar unidade"}
      </button>
      {!compacto && <p className={dica}>Já nasce com a caixa da Diretoria. Dá para excluir enquanto não tiver pessoas, processos nem outras caixas.</p>}
    </form>
  );
}

const linhaGrade = "grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto_auto]";

function Contagem({ caixas, pessoas }: { caixas: number; pessoas: number }) {
  return (
    <span className="col-start-2 flex gap-1.5 text-xs text-tinta-2 sm:col-start-auto">
      <span className="rounded-full bg-papel px-2 py-0.5">{plural(caixas, "caixa", "caixas")}</span>
      <span className="rounded-full bg-papel px-2 py-0.5">{plural(pessoas, "pessoa", "pessoas")}</span>
    </span>
  );
}

function LinhaUnidade({ entidade, u, caixas, pessoas }: { entidade: EntidadeFunil; u: UnidadeFunil; caixas: number; pessoas: number }) {
  const [nome, setNome] = useState(u.nome);
  const [editando, setEditando] = useState(false);
  const { executar, pendente } = useAcao();
  const podeExcluir = entidade.situacao === "implantacao" && caixas <= 1 && pessoas === 0;
  // I3 da auditoria do PR #12: se a gravação falhar, a lista volta ao nome que está no banco
  // (o aviso de erro explica); nunca mostra como salvo um nome que não foi gravado.
  const salvarNome = async () => {
    setEditando(false);
    if (!nome.trim() || nome.trim() === u.nome) return setNome(u.nome);
    const ok = await executar(() => renomearUnidade({ entidade_id: entidade.id, id: u.id, nome }));
    if (!ok) setNome(u.nome);
  };
  return (
    <li className={`${linhaGrade} ${u.ativa ? "" : "opacity-60"}`} data-unidade={u.sigla}>
      <span className={`${chip} justify-center bg-lateral font-mono text-white`}>{u.sigla}</span>
      <span className="min-w-0">
        {editando ? (
          <input
            autoFocus
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            onBlur={salvarNome}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                salvarNome();
              }
              if (e.key === "Escape") {
                setNome(u.nome);
                setEditando(false);
              }
            }}
            aria-label={`Nome da unidade ${u.sigla}`}
            className={`${campo} py-1.5`}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className="group flex max-w-full items-center gap-2 text-left text-[15px] font-medium"
            aria-label={`Renomear ${u.sigla}: ${nome}`}
            title="Clique para renomear"
          >
            <span className="truncate">{nome}</span>
            <span className="text-xs font-normal text-apagado opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">renomear</span>
          </button>
        )}
        {!u.ativa && <span className="text-xs text-apagado">Desativada</span>}
      </span>
      <Contagem caixas={caixas} pessoas={pessoas} />
      <span className="col-start-2 flex gap-2 sm:col-start-auto">
        {u.ativa && (
          <Link href={`?etapa=4&quadro=${u.id}`} className={botaoMini}>
            Organograma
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
      </span>
    </li>
  );
}

/** Etapa 2 · Unidades: cada uma nasce com a Diretoria; o Corporativo veio com a entidade. */
const ROTULO_IMPORTACAO: Record<string, string> = {
  enviando: "Envio não concluído",
  enviado: "Enviado",
  lendo: "Lendo…",
  proposta: "Pronta para conferir",
  erro: "Leitura com problema",
};

export function EtapaUnidades({
  entidade,
  unidades,
  areas,
  pessoas,
  importacoes = [],
}: {
  entidade: EntidadeFunil;
  unidades: UnidadeFunil[];
  areas: AreaFunil[];
  pessoas: PessoaFunil[];
  importacoes?: ImportacaoFunil[];
}) {
  const [importar, setImportar] = useState(false);
  const lugar = (i: ImportacaoFunil) =>
    i.criar_unidade ? "Unidade nova" : i.unidade_id ? (unidades.find((u) => u.id === i.unidade_id)?.sigla ?? "Unidade") : "Corporativo";
  const caixasDe = (u: string | null) => areas.filter((a) => a.unidade_id === u && a.ativa).length;
  const areaUnidade = new Map(areas.map((a) => [a.id, a.unidade_id]));
  const pessoasDe = (u: string | null) => pessoas.filter((p) => p.situacao !== "desligada" && p.area_id && areaUnidade.get(p.area_id) === u).length;
  return (
    <div className="flex flex-wrap items-start gap-5">
      <section className={`${cartao} flex flex-[999_1_560px] flex-col overflow-hidden`}>
        <div className="border-b border-linha px-[22px] py-4">
          <p className="text-xl font-bold">Unidades de {entidade.sigla}</p>
          <p className="text-[13px] text-apagado">Hospitais, UPAs e demais unidades. Cada uma nasce com a caixa da Diretoria.</p>
        </div>
        {importacoes.length > 0 && (
          <ul className="divide-y divide-linha border-b border-linha bg-marca-suave/40" aria-label="Importações em andamento">
            {importacoes.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 px-[22px] py-2.5 text-sm" data-importacao={i.situacao}>
                <span className="font-medium">Importação · {lugar(i)}</span>
                <span className="text-apagado">{ROTULO_IMPORTACAO[i.situacao] ?? i.situacao}</span>
                <Link href={`/liame/entidades/${entidade.id}/importacao/${i.id}`} className={`${botaoMini} ml-auto`}>
                  {i.situacao === "proposta" ? "Conferir" : "Abrir"}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <ul className="divide-y divide-linha">
          <li className={`${linhaGrade} bg-papel/60`}>
            <span className={`${chip} justify-center bg-tinta-2 font-mono text-white`}>CORP</span>
            <span className="min-w-0">
              <span className="block text-[15px] font-medium">Corporativo</span>
              <span className="text-xs text-apagado">Nasce com a entidade · Diretoria Executiva</span>
            </span>
            <Contagem caixas={caixasDe(null)} pessoas={pessoasDe(null)} />
            <span className="col-start-2 sm:col-start-auto">
              <Link href={`?etapa=4&quadro=${CORPORATIVO}`} className={botaoMini}>
                Organograma
              </Link>
            </span>
          </li>
          {unidades.map((u) => (
            <LinhaUnidade key={`${u.id}-${u.nome}`} entidade={entidade} u={u} caixas={caixasDe(u.id)} pessoas={pessoasDe(u.id)} />
          ))}
        </ul>
        {!unidades.length && <p className={`${dica} border-t border-linha px-[22px] py-4`}>Nenhuma unidade ainda. Cadastre a primeira ao lado.</p>}
      </section>
      <aside className={`${cartao} flex flex-[1_1_300px] flex-col gap-4 p-[22px]`}>
        <p className="text-[17px] font-bold">Nova unidade</p>
        <FormNovaUnidade entidadeId={entidade.id} />
        {entidade.situacao !== "suspensa" && (
          <div className="flex flex-col gap-2 border-t border-linha pt-4">
            <p className="text-sm font-semibold">Tem o organograma em PDF ou imagem?</p>
            <p className={dica}>A IA lê o organograma e o plano de cargos; você confere tudo antes de gravar.</p>
            <button type="button" className={botaoSecundario} onClick={() => setImportar(true)}>
              Importar de documento
            </button>
          </div>
        )}
      </aside>
      <ImportarDocumento entidadeId={entidade.id} unidades={unidades} destinoInicial={null} aberta={importar} aoFechar={() => setImportar(false)} />
    </div>
  );
}
