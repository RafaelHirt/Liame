"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { definirEnteUnidade, definirProtocoloUnidade } from "./actions";

type Opcao = { id: string; rotulo: string };

/** Uma linha de configuração da Unidade: escolher e salvar. Sem etapa nem confirmação. */
function Seletor({ acao, unidadeId, campo, rotulo, vazio, atual, opcoes, teste }: {
  acao: (e: EstadoForm, d: FormData) => Promise<EstadoForm>;
  unidadeId: string;
  campo: string;
  rotulo: string;
  vazio: string;
  atual: string | null;
  opcoes: Opcao[];
  teste: string;
}) {
  const [estado, enviar, pendente] = useActionState(acao, null);
  const id = `${teste}-${unidadeId}`;
  return (
    <form action={enviar} className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid={teste}>
      <CampoEntidade />
      <input type="hidden" name="unidade_id" value={unidadeId} />
      <label htmlFor={id} className="text-apagado">
        {rotulo}
      </label>
      <select id={id} name={campo} defaultValue={atual ?? ""} key={atual ?? ""} className={`${estiloCampo} max-w-xs py-1.5`}>
        <option value="">{vazio}</option>
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.rotulo}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pendente} className={estiloBotaoSecundario}>
        {pendente ? "Salvando…" : "Salvar"}
      </button>
      {estado?.mensagem && (
        <span role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-xs text-marca" : "text-xs text-perigo"}>
          {estado.mensagem}
        </span>
      )}
    </form>
  );
}

export function SeletorEnteUnidade(p: { unidadeId: string; atual: string | null; entes: Opcao[] }) {
  return (
    <Seletor
      acao={definirEnteUnidade}
      unidadeId={p.unidadeId}
      campo="ente_id"
      rotulo="Ente público: para quem a unidade envia ofícios"
      vazio="Nenhum"
      atual={p.atual}
      opcoes={p.entes}
      teste="ente-unidade"
    />
  );
}

export function SeletorProtocoloUnidade(p: { unidadeId: string; atual: string | null; opcoes: Opcao[] }) {
  return (
    <Seletor
      acao={definirProtocoloUnidade}
      unidadeId={p.unidadeId}
      campo="area_id"
      rotulo="Protocolo da unidade: recebe o que o ente envia a ela"
      vazio="Usa o protocolo do Corporativo"
      atual={p.atual}
      opcoes={p.opcoes}
      teste="protocolo-unidade"
    />
  );
}
