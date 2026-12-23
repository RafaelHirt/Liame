"use client";

import { definirCaixaProtocoloFunil } from "@/app/liame/(painel)/entidades/[id]/acoes";
import type { DadosImplantacao } from "@/lib/implantacao";
import { campo, dica, rotuloCampo, useAcao } from "./comum";

/**
 * Caixa do protocolo central no organograma do funil (entrada simulada): onde caem as mensagens dos
 * órgãos. Na implantação, a equipe escolhe; com a entidade ativa, a administração (Unidades e áreas).
 */
export function CaixaProtocoloFunil({ dados }: { dados: DadosImplantacao }) {
  const { executar, pendente } = useAcao();
  const { entidade, areas } = dados;
  const atual = entidade.caixa_protocolo_id;
  const opcoes = areas.filter((a) => a.ativa && a.unidade_id === null && !a.e_diretoria_executiva);
  const configurada = atual ? areas.find((a) => a.id === atual) : undefined;
  if (entidade.situacao !== "implantacao") {
    return (
      <p className={dica} data-testid="caixa-protocolo-funil">
        Protocolo: {configurada ? `CORP · ${configurada.nome}` : "Diretoria Executiva (padrão)"}. Com a entidade ativa, quem troca é a
        administração da entidade.
      </p>
    );
  }
  return (
    <label className={`${rotuloCampo} max-w-md`} data-testid="caixa-protocolo-funil">
      Protocolo: recebe o que os órgãos enviam e encaminha para as áreas
      <select
        aria-label="Caixa do protocolo"
        value={atual ?? ""}
        disabled={pendente}
        onChange={(e) => executar(() => definirCaixaProtocoloFunil({ entidade_id: entidade.id, area_id: e.target.value || null }))}
        className={campo}
      >
        <option value="">Diretoria Executiva (padrão)</option>
        {configurada && !configurada.ativa && <option value={configurada.id}>CORP · {configurada.nome} — desativada</option>}
        {opcoes.map((a) => (
          <option key={a.id} value={a.id}>
            CORP · {a.nome}
          </option>
        ))}
      </select>
    </label>
  );
}
