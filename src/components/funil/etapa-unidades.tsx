"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ativarUnidade, criarUnidade, excluirUnidade, renomearUnidade } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { situacaoImportacoes } from "@/app/liame/(painel)/entidades/[id]/importacao-acoes";
import { CORPORATIVO } from "@/lib/funil";
import type { AreaFunil, EntidadeFunil, ImportacaoFunil, PessoaFunil, UnidadeFunil } from "@/lib/implantacao";
import { botaoMini, botaoMiniPerigo, botaoPrimario, botaoSecundario, campo, cartao, chip, dica, Erro, rotuloCampo, useAcao } from "./comum";
import { CORP, ImportarDocumento, NOVA } from "./importar";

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

// Linha que se reorganiza: com pouco espaço, contagem e botões descem para baixo do nome, em vez
// de espremer o nome palavra por palavra (pedido do Rafael: aproveitar a tela).
const linhaGrade = "flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 [&>*:first-child]:w-16 [&>*:first-child]:shrink-0";
const colunaNome = "min-w-0 flex-[1_1_16rem]";

function Contagem({ caixas, pessoas }: { caixas: number; pessoas: number }) {
  return (
    <span className="flex gap-1.5 text-xs text-tinta-2">
      <span className="rounded-full bg-papel px-2 py-0.5">{plural(caixas, "caixa", "caixas")}</span>
      <span className="rounded-full bg-papel px-2 py-0.5">{plural(pessoas, "pessoa", "pessoas")}</span>
    </span>
  );
}

function LinhaUnidade({
  entidade,
  u,
  caixas,
  pessoas,
  aoImportar,
}: {
  entidade: EntidadeFunil;
  u: UnidadeFunil;
  caixas: number;
  pessoas: number;
  aoImportar?: () => void;
}) {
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
      <span className={colunaNome}>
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
            <span className="break-words">{nome}</span>
            <span className="text-xs font-normal text-apagado opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">renomear</span>
          </button>
        )}
        {!u.ativa && <span className="text-xs text-apagado">Desativada</span>}
      </span>
      <Contagem caixas={caixas} pessoas={pessoas} />
      <span className="flex flex-wrap gap-2">
        {u.ativa && aoImportar && (
          <button type="button" className={botaoMini} onClick={aoImportar} aria-label={`Importar documento de ${u.sigla}`}>
            Importar documento
          </button>
        )}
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
  interrompida: "Leitura interrompida",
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
  // Importar a partir da própria linha (Corporativo ou unidade) ou do painel (unidade nova).
  const [importar, setImportar] = useState<string | null>(null);
  const podeImportar = entidade.situacao !== "suspensa";
  // Leitura em andamento: a linha passa para "Pronta para conferir" sozinha, sem recarregar a página.
  // I2 e I1 das reauditorias do PR #14: uma consulta para todas as leituras, nada com a aba oculta.
  // "Leitura interrompida" só depois que o SERVIDOR confirma que a leitura segue pendente com o
  // prazo vencido: ao chegar o prazo (ou ao voltar para a aba), faz uma última consulta, que usa o
  // prazo atualizado devolvido; se já terminou, a página atualiza e mostra o resultado.
  const router = useRouter();
  const [interrompidas, setInterrompidas] = useState<Set<string>>(
    // Dados recém-carregados do banco: lendo com prazo já vencido está interrompida.
    () => new Set(importacoes.filter((i) => i.situacao === "lendo" && !!i.prazo && new Date(i.prazo).getTime() <= Date.now()).map((i) => i.id)),
  );
  const situacaoNaLista = (i: ImportacaoFunil) => (i.situacao === "lendo" && interrompidas.has(i.id) ? "interrompida" : i.situacao);
  const lendo = importacoes
    .filter((i) => i.situacao === "lendo" && !interrompidas.has(i.id))
    .map((i) => `${i.id}|${i.prazo ?? ""}`)
    .join(",");
  useEffect(() => {
    if (!lendo) return;
    const prazos = new Map(
      lendo.split(",").map((x) => {
        const [id, prazo] = x.split("|");
        return [id!, prazo ? new Date(prazo).getTime() : Infinity] as const;
      }),
    );
    let ativo = true;
    let vence: ReturnType<typeof setTimeout> | undefined;
    const agendarVencimento = () => {
      if (vence) clearTimeout(vence);
      const fim = Math.min(...prazos.values());
      if (Number.isFinite(fim)) vence = setTimeout(consultar, Math.max(0, fim - Date.now()) + 500);
    };
    async function consultar() {
      if (document.hidden || !ativo) return;
      const r = await situacaoImportacoes({ ids: [...prazos.keys()] });
      if (!ativo) return;
      if (r.some((x) => x.situacao !== "lendo")) return router.refresh();
      const vencidas: string[] = [];
      for (const x of r) {
        const prazo = x.prazo ? new Date(x.prazo).getTime() : Infinity;
        prazos.set(x.id, prazo);
        if (prazo <= Date.now()) vencidas.push(x.id);
      }
      if (vencidas.length) setInterrompidas((s) => new Set([...s, ...vencidas]));
      else agendarVencimento();
    }
    const t = setInterval(consultar, 4000);
    agendarVencimento();
    const voltou = () => !document.hidden && consultar();
    document.addEventListener("visibilitychange", voltou);
    return () => {
      ativo = false;
      clearInterval(t);
      if (vence) clearTimeout(vence);
      document.removeEventListener("visibilitychange", voltou);
    };
  }, [lendo, router]);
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
              <li key={i.id} className="flex flex-wrap items-center gap-2 px-[22px] py-2.5 text-sm" data-importacao={situacaoNaLista(i)}>
                <span className="font-medium">Importação · {lugar(i)}</span>
                <span className="text-apagado">{ROTULO_IMPORTACAO[situacaoNaLista(i)] ?? i.situacao}</span>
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
            <span className={colunaNome}>
              <span className="block text-[15px] font-medium">Corporativo</span>
              <span className="text-xs text-apagado">Nasce com a entidade · Diretoria Executiva</span>
            </span>
            <Contagem caixas={caixasDe(null)} pessoas={pessoasDe(null)} />
            <span className="flex flex-wrap gap-2">
              {podeImportar && (
                <button type="button" className={botaoMini} onClick={() => setImportar(CORP)} aria-label="Importar documento do Corporativo">
                  Importar documento
                </button>
              )}
              <Link href={`?etapa=4&quadro=${CORPORATIVO}`} className={botaoMini}>
                Organograma
              </Link>
            </span>
          </li>
          {unidades.map((u) => (
            <LinhaUnidade
              key={`${u.id}-${u.nome}`}
              entidade={entidade}
              u={u}
              caixas={caixasDe(u.id)}
              pessoas={pessoasDe(u.id)}
              aoImportar={podeImportar ? () => setImportar(u.id) : undefined}
            />
          ))}
        </ul>
        {!unidades.length && <p className={`${dica} border-t border-linha px-[22px] py-4`}>Nenhuma unidade ainda. Cadastre a primeira ao lado.</p>}
      </section>
      <aside className={`${cartao} flex flex-[1_1_300px] flex-col gap-4 p-[22px]`}>
        <p className="text-[17px] font-bold">Nova unidade</p>
        <FormNovaUnidade entidadeId={entidade.id} />
        {podeImportar && (
          <div className="flex flex-col gap-2 border-t border-linha pt-4">
            <p className="text-sm font-semibold">Unidade nova a partir de documento</p>
            <p className={dica}>
              A IA lê o organograma e o plano de cargos e cria a unidade; você confere tudo antes de gravar. Para o Corporativo ou uma unidade que já
              existe, use &quot;Importar documento&quot; na linha dela.
            </p>
            <button type="button" className={botaoSecundario} onClick={() => setImportar(NOVA)} aria-label="Importar documento para uma unidade nova">
              Importar documento
            </button>
          </div>
        )}
      </aside>
      <ImportarDocumento
        key={importar ?? "fechada"}
        entidadeId={entidade.id}
        unidades={unidades}
        destino={importar ?? CORP}
        aberta={importar !== null}
        aoFechar={() => setImportar(null)}
      />
    </div>
  );
}
