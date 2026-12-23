"use client";

import { definirCaixaMaximaFunil } from "@/app/liame/(painel)/entidades/[id]/acoes";
import type { DadosImplantacao } from "@/lib/implantacao";
import { campo, dica, rotuloCampo, useAcao } from "./comum";

/**
 * Caixa máxima no organograma do funil (B2 da auditoria do PR #17): na implantação, a equipe
 * escolhe quem recebe e responde quando a diretoria da unidade (no Corporativo, a Diretoria
 * Executiva e a cadeia corporativa) está sem usuários habilitados. Depois da ativação, a escolha é
 * da administração da entidade (Unidades e áreas); aqui só aparece o valor atual.
 */
export function CaixaMaximaFunil({ dados, unidadeId }: { dados: DadosImplantacao; unidadeId: string | null }) {
  const { executar, pendente } = useAcao();
  const { entidade, unidades, areas } = dados;
  const atual = unidadeId ? (unidades.find((u) => u.id === unidadeId)?.caixa_maxima_id ?? null) : entidade.caixa_maxima_id;
  const opcoes = areas.filter(
    (a) =>
      a.ativa && !a.e_diretoria_executiva && (a.unidade_id === null || (unidadeId !== null && a.unidade_id === unidadeId && !a.e_diretoria)),
  );
  const configurada = atual ? areas.find((a) => a.id === atual) : undefined;
  const sigla = (id: string | null) => (id ? (unidades.find((u) => u.id === id)?.sigla ?? "?") : "CORP");
  const nomeDe = (a: { unidade_id: string | null; nome: string }) => `${sigla(a.unidade_id)} · ${a.nome}`;
  const editavel = entidade.situacao === "implantacao";

  if (!editavel) {
    return (
      <p className={dica} data-testid="caixa-maxima-funil">
        Caixa máxima: {configurada ? `${nomeDe(configurada)}${configurada.ativa ? "" : " — desativada · sem recebimento"}` : "Diretoria Executiva (padrão)"}.
        Com a entidade ativa, quem troca é a administração da entidade.
      </p>
    );
  }
  return (
    <label className={`${rotuloCampo} max-w-md`} data-testid="caixa-maxima-funil">
      Caixa máxima: recebe e responde quando a diretoria {unidadeId ? "da unidade" : "e a cadeia corporativa"} estiverem sem usuários habilitados
      <select
        aria-label="Caixa máxima"
        value={atual ?? ""}
        disabled={pendente}
        onChange={(e) =>
          executar(() => definirCaixaMaximaFunil({ entidade_id: entidade.id, unidade_id: unidadeId, area_id: e.target.value || null }))
        }
        className={campo}
      >
        <option value="">Diretoria Executiva (padrão)</option>
        {configurada && !configurada.ativa && (
          <option value={configurada.id}>{nomeDe(configurada)} — desativada · sem recebimento</option>
        )}
        {opcoes.map((a) => (
          <option key={a.id} value={a.id}>
            {nomeDe(a)}
          </option>
        ))}
      </select>
    </label>
  );
}
