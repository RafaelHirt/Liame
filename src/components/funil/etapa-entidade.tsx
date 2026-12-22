"use client";

import { useState } from "react";
import { salvarEntidade } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { salvarPortal } from "@/app/liame/(painel)/entidades/[id]/importacao-acoes";
import { formatarCnpj } from "@/lib/funil";
import type { EntidadeFunil } from "@/lib/implantacao";
import { botaoPrimario, campo, cartao, dica, rotuloCampo, useAcao } from "./comum";

/** Etapa 1 · Entidade: nome e CNPJ (a sigla vem da criação e não muda). */
export function EtapaEntidade({ entidade }: { entidade: EntidadeFunil }) {
  const [nome, setNome] = useState(entidade.nome);
  const [cnpj, setCnpj] = useState(formatarCnpj(entidade.cnpj));
  const { executar, pendente } = useAcao();
  const [portal, setPortal] = useState(entidade.portal_transparencia ?? "");
  const mudou = nome.trim() !== entidade.nome || cnpj.replace(/\D/g, "") !== (entidade.cnpj ?? "");
  // Portal da transparência (2.5i): grava ao sair do campo, sem botão; serve de referência para
  // achar o organograma e o plano de cargos.
  const salvarPortalSeMudou = () => {
    if (portal.trim() === (entidade.portal_transparencia ?? "")) return;
    executar(() => salvarPortal({ entidade_id: entidade.id, url: portal.trim() }));
  };

  return (
    <div className="flex flex-wrap items-start gap-5">
      <form
        className={`${cartao} flex flex-[999_1_520px] flex-col gap-3.5 p-[22px]`}
        onSubmit={(e) => {
          e.preventDefault();
          executar(() => salvarEntidade({ entidade_id: entidade.id, nome, cnpj }));
        }}
      >
        <div>
          <p className="text-xl font-bold">Entidade</p>
          <p className="text-[13px] text-apagado">Primeiro passo depois de fechar o contrato. Dá para mudar depois.</p>
        </div>
        <label className={rotuloCampo}>
          Nome da entidade
          <input value={nome} onChange={(e) => setNome(e.target.value)} required minLength={2} maxLength={200} autoComplete="off" className={campo} />
        </label>
        <div className="flex flex-wrap gap-2.5">
          <label className={`${rotuloCampo} flex-[1_1_140px]`}>
            Sigla
            <input value={entidade.sigla} disabled className={`${campo} font-mono uppercase`} aria-describedby="sigla-fixa" />
          </label>
          <label className={`${rotuloCampo} flex-[2_1_220px]`}>
            CNPJ
            <input
              value={cnpj}
              onChange={(e) => setCnpj(formatarCnpj(e.target.value))}
              inputMode="numeric"
              placeholder="00.000.000/0000-00"
              autoComplete="off"
              className={campo}
            />
          </label>
        </div>
        <label className={rotuloCampo}>
          Portal da transparência
          <input
            type="url"
            value={portal}
            onChange={(e) => setPortal(e.target.value)}
            onBlur={salvarPortalSeMudou}
            maxLength={300}
            placeholder="https://"
            autoComplete="off"
            className={campo}
          />
        </label>
        {entidade.portal_transparencia && (
          <a href={entidade.portal_transparencia} target="_blank" rel="noopener noreferrer" className="-mt-2 text-xs text-marca hover:underline">
            Abrir o portal (organograma e plano de cargos costumam estar lá)
          </a>
        )}
        <p id="sigla-fixa" className={dica}>
          A sigla identifica a entidade nos números dos processos e não muda. O CNPJ pode ficar para depois.
        </p>
        <div className="rounded-xl border border-dashed border-linha bg-papel px-3.5 py-3">
          <p className="text-sm font-semibold">Fica para depois</p>
          <p className={dica}>Dados do contrato (data de início, valor). Não travam a implantação.</p>
        </div>
        <div>
          <button type="submit" className={botaoPrimario} disabled={pendente || !mudou}>
            {pendente ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </form>
      <aside className={`${cartao} flex flex-[1_1_300px] flex-col gap-3 p-[22px]`}>
        <p className="text-[17px] font-bold">O Liame já cria junto</p>
        <div className="flex items-center gap-3 rounded-xl border border-marca/30 bg-marca-suave px-3.5 py-3">
          <span className="rounded-md bg-lateral px-2 py-1 font-mono text-xs font-bold text-white">DEX</span>
          <span className="flex flex-col">
            <b className="text-sm">Diretoria Executiva</b>
            <span className="text-xs text-apagado">Topo do Corporativo da {entidade.sigla}</span>
          </span>
        </div>
        <p className={dica}>
          O <b>Corporativo</b> nasce com a entidade, já com a caixa da Diretoria Executiva. Na etapa Organograma você monta as caixas de
          baixo (Jurídico, Financeiro...).
        </p>
      </aside>
    </div>
  );
}
