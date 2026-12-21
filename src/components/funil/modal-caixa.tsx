"use client";

import { useState } from "react";
import { criarCaixa, salvarCaixa } from "@/app/liame/(painel)/entidades/[id]/acoes";
import { siglaSugerida } from "@/lib/funil";
import type { AreaFunil } from "@/lib/implantacao";
import { botaoPrimario, botaoSecundario, campo, Erro, Janela, rotuloCampo, useAcao } from "./comum";

export type PedidoCaixa = { tipo: "nova"; pai: AreaFunil | null } | { tipo: "editar"; caixa: AreaFunil };

function Conteudo({ pedido, entidadeId, unidadeId, rotulo, aoFechar, aoCriar }: {
  pedido: PedidoCaixa;
  entidadeId: string;
  unidadeId: string | null;
  rotulo: (id: string) => string;
  aoFechar: () => void;
  aoCriar: (id: string) => void;
}) {
  const editando = pedido.tipo === "editar" ? pedido.caixa : null;
  const [nome, setNome] = useState(editando?.nome ?? "");
  const [sigla, setSigla] = useState(editando?.sigla ?? "");
  const [siglaManual, setSiglaManual] = useState(Boolean(editando));
  const [erro, setErro] = useState<string | null>(null);
  const { executar, pendente } = useAcao();
  const onde =
    pedido.tipo === "editar"
      ? null
      : pedido.pai
        ? `Fica abaixo de ${rotulo(pedido.pai.id)}.`
        : "Vai para as caixas soltas; depois arraste para o lugar.";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setErro(null);
        if (nome.trim().length < 2) return setErro("Informe o nome da caixa.");
        if (editando) {
          const ok = await executar(() => salvarCaixa({ entidade_id: entidadeId, id: editando.id, nome }));
          if (ok) aoFechar();
          return;
        }
        if (!sigla.trim()) return setErro("Informe a sigla.");
        await executar(
          () => criarCaixa({ entidade_id: entidadeId, unidade_id: unidadeId, sigla, nome, ligada_a_id: pedido.tipo === "nova" ? (pedido.pai?.id ?? null) : null }),
          {
            aoConcluir: (r) => {
              aoFechar();
              if (r.id) aoCriar(r.id);
            },
          },
        );
      }}
    >
      {onde && <p className="-mt-2 text-sm text-apagado">{onde}</p>}
      <label className={rotuloCampo}>
        Nome da caixa
        <input
          autoFocus
          value={nome}
          onChange={(e) => {
            setNome(e.target.value);
            if (!siglaManual) setSigla(siglaSugerida(e.target.value));
          }}
          maxLength={200}
          placeholder="Ex.: Setor de Contratos"
          autoComplete="off"
          className={campo}
        />
      </label>
      <label className={rotuloCampo}>
        {editando ? "Sigla (não muda)" : "Sigla (sugerida pelo nome; pode mudar)"}
        <input
          value={sigla}
          disabled={Boolean(editando)}
          onChange={(e) => {
            setSigla(e.target.value.toUpperCase());
            setSiglaManual(true);
          }}
          maxLength={12}
          placeholder="SC"
          autoComplete="off"
          className={`${campo} font-mono uppercase`}
        />
      </label>
      <Erro texto={erro} />
      <div className="flex justify-end gap-2">
        <button type="button" className={botaoSecundario} onClick={aoFechar}>
          Cancelar
        </button>
        <button type="submit" className={botaoPrimario} disabled={pendente}>
          {pendente ? "Salvando…" : editando ? "Salvar" : "Criar caixa"}
        </button>
      </div>
    </form>
  );
}

/** Caixa nova (solta ou abaixo de outra) ou edição do nome. */
export function ModalCaixa(props: {
  pedido: PedidoCaixa | null;
  entidadeId: string;
  unidadeId: string | null;
  rotulo: (id: string) => string;
  aoFechar: () => void;
  aoCriar: (id: string) => void;
}) {
  const { pedido } = props;
  return (
    <Janela aberta={Boolean(pedido)} aoFechar={props.aoFechar} titulo={pedido?.tipo === "editar" ? `Editar ${pedido.caixa.sigla}` : "Nova caixa"}>
      {pedido && <Conteudo key={pedido.tipo === "editar" ? pedido.caixa.id : `nova-${pedido.pai?.id ?? ""}`} {...props} pedido={pedido} />}
    </Janela>
  );
}
