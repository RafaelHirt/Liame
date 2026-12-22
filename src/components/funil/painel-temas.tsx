"use client";

import { useState } from "react";
import { criarTema, definirTema } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { codigoLivre } from "@/lib/funil";
import type { Tema } from "@/lib/implantacao";
import { botaoMini, campo, cartao, dica, rotuloCampo, useAcao } from "./comum";
import type { ContextoQuadro } from "./quadro";

function LinhaTema({ ctx, tema }: { ctx: ContextoQuadro; tema: Tema }) {
  const { dados, ativas, unidadeId } = ctx;
  const { executar, pendente } = useAcao();
  const destino = dados.destinos.find((d) => d.unidade_id === unidadeId && d.especialidade_id === tema.id)?.area_id ?? "";
  const acompanham = dados.acompanham.filter((d) => d.unidade_id === unidadeId && d.especialidade_id === tema.id).map((d) => d.area_id);
  // A especialidade antiga da caixa vira só sugestão (A6): a pessoa confirma.
  const sugestao = !destino ? ativas.find((a) => a.especialidade_id === tema.id) : undefined;
  const gravar = (novoDestino: string | null, novos: string[]) =>
    executar(() =>
      definirTema({ entidade_id: dados.entidade.id, unidade_id: unidadeId, tema: tema.id, destino: novoDestino, acompanham: novos.filter((x) => x !== novoDestino) }),
    );
  const sigla = (id: string) => ativas.find((a) => a.id === id)?.sigla ?? "?";

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-linha-2 p-3" data-tema={tema.nome}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-28 flex-1 text-sm font-semibold">{tema.nome}</span>
        <select
          value={destino}
          disabled={pendente}
          onChange={(e) => gravar(e.target.value || null, acompanham)}
          aria-label={`Caixa que recebe ${tema.nome}`}
          className={`${campo} w-auto min-w-44 flex-1 py-2 text-sm`}
        >
          <option value="">Nenhuma caixa recebe</option>
          {ativas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.sigla} · {a.nome}
            </option>
          ))}
        </select>
      </div>
      {sugestao && (
        <button type="button" className={`${botaoMini} self-start`} disabled={pendente} onClick={() => gravar(sugestao.id, acompanham)}>
          Usar sugestão: {sugestao.sigla} (tema cadastrado na caixa)
        </button>
      )}
      <details>
        <summary className="cursor-pointer text-[13px] text-marca">
          Acompanham: {acompanham.length ? acompanham.map(sigla).join(", ") : "nenhuma"} ▾
        </summary>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ativas
            .filter((a) => a.id !== destino)
            .map((a) => {
              const marcada = acompanham.includes(a.id);
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={marcada}
                  disabled={pendente}
                  onClick={() => gravar(destino || null, marcada ? acompanham.filter((x) => x !== a.id) : [...acompanham, a.id])}
                  className={`rounded-lg border px-2 py-1 text-xs font-semibold ${marcada ? "border-alerta bg-alerta-suave text-alerta" : "border-linha bg-cartao text-tinta-2 hover:bg-papel"}`}
                >
                  {marcada ? "✓ " : ""}
                  {a.sigla}
                </button>
              );
            })}
        </div>
      </details>
    </div>
  );
}

/** Painel de temas (etapa 5): uma caixa recebe cada tema; outras podem acompanhar. */
export function PainelTemas({ ctx }: { ctx: ContextoQuadro }) {
  const { executar, pendente } = useAcao();
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [codigoManual, setCodigoManual] = useState(false);
  return (
    <section className={`${cartao} flex flex-col gap-3 p-[18px]`} data-testid="painel-temas">
      <div>
        <p className="text-[17px] font-bold">Temas de {ctx.siglaQuadro}</p>
        <p className="text-[13px] text-apagado">
          Cada tema tem <b>uma</b> caixa que recebe. Outras caixas podem <b>acompanhar</b>: veem os processos do tema, mas não são as responsáveis.
        </p>
      </div>
      {ctx.dados.temas.map((t) => (
        <LinhaTema key={t.id} ctx={ctx} tema={t} />
      ))}
      {!ctx.dados.temas.length && <p className={dica}>Nenhum tema no catálogo ainda. Crie o primeiro abaixo.</p>}
      <form
        className="flex flex-wrap items-end gap-2 border-t border-linha-2 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          // Código não mexido = automático: o banco escolhe o livre na hora (I1 da reauditoria).
          executar(() => criarTema({ nome, codigo: codigoManual ? codigo : "" }), {
            aoConcluir: () => {
              setNome("");
              setCodigo("");
              setCodigoManual(false);
            },
          });
        }}
      >
        <label className={`${rotuloCampo} flex-[3_1_160px]`}>
          Novo tema
          <input
            value={nome}
            onChange={(e) => {
              setNome(e.target.value);
              if (!codigoManual) setCodigo(codigoLivre(e.target.value, ctx.dados.codigosTemas));
            }}
            maxLength={80}
            placeholder="Ex.: Residência médica"
            className={campo}
          />
        </label>
        <label className={`${rotuloCampo} flex-[1_1_80px]`}>
          Código
          <input
            value={codigo}
            onChange={(e) => {
              setCodigo(e.target.value.toUpperCase());
              setCodigoManual(true);
            }}
            maxLength={6}
            className={`${campo} font-mono uppercase`}
          />
        </label>
        <button type="submit" className={botaoMini} disabled={pendente || nome.trim().length < 2}>
          Criar
        </button>
      </form>
      <p className={dica}>
        O tema vale para todas as entidades (catálogo do Liame). Se nenhuma caixa da unidade recebe o tema, o ofício vai para a caixa do Corporativo; se nem o Corporativo
        tiver, vai para a diretoria da unidade.
      </p>
    </section>
  );
}
