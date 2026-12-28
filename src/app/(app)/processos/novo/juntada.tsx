"use client";

import { useActionState, useState } from "react";
import { estiloBotao, estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { MOTIVO_JUNTADA, type ProcessoParaJuntar } from "@/lib/entrada";
import { buscarProcessoParaJuntar, juntarMensagem } from "../actions";

/**
 * O ofício do ente ou cai num processo que já existe ou inicia um novo (decisão do Rafael). Aqui,
 * o protocolo junta o ofício ao processo: os prováveis vêm sem IA (mesmo número no ente, ou o
 * número citado no texto); se nenhum serve, busca pelo número.
 */
export function Juntada({ perfilId, mensagemId, sugestoes }: { perfilId: string; mensagemId: string; sugestoes: ProcessoParaJuntar[] }) {
  const [estado, juntar, pendente] = useActionState(juntarMensagem, null);
  const [achados, setAchados] = useState<ProcessoParaJuntar[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [numero, setNumero] = useState("");
  const lista = achados ?? sugestoes;

  return (
    <section className="mb-6 rounded-cartao border border-linha bg-cartao p-5" aria-labelledby="titulo-juntada" data-testid="juntada">
      <h2 id="titulo-juntada" className="text-[13px] font-semibold uppercase tracking-wide text-tinta-2">
        Este ofício é de um processo que já existe?
      </h2>
      {lista.length > 0 ? (
        <ul className="mt-3 divide-y divide-linha">
          {lista.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="font-semibold text-tinta">{p.numero_ente ?? p.nup}</p>
                <p className="truncate text-sm text-tinta-2">{p.assunto}</p>
                <p className="text-xs text-apagado">{achados ? "Encontrado pela busca" : `Provável: ${MOTIVO_JUNTADA[p.motivo]}`}</p>
              </div>
              <form action={juntar}>
                <input type="hidden" name="perfil_id" value={perfilId} />
                <input type="hidden" name="mensagem_id" value={mensagemId} />
                <input type="hidden" name="processo_id" value={p.id} />
                <button type="submit" className={estiloBotao} disabled={pendente}>
                  {pendente ? "Juntando…" : "Juntar a este processo"}
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-apagado">{achados ? "Nenhum processo com esse número." : "Nenhum processo provável. Busque pelo número ou inicie um novo abaixo."}</p>
      )}
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (numero.trim().length < 3) return;
          setBuscando(true);
          try {
            setAchados(await buscarProcessoParaJuntar(perfilId, numero));
          } finally {
            setBuscando(false);
          }
        }}
      >
        <label className="grow">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-apagado">Buscar pelo número do processo</span>
          <input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Número no ente ou LIA-2027.000001" className={estiloCampo} />
        </label>
        <button type="submit" className={estiloBotaoSecundario} disabled={buscando}>
          {buscando ? "Buscando…" : "Buscar"}
        </button>
      </form>
      {estado?.mensagem && (
        <p role="alert" className="mt-2 text-sm text-perigo">
          {estado.mensagem}
        </p>
      )}
    </section>
  );
}
