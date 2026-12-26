"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useEnvio } from "@/components/use-envio";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotao, estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { Travado } from "@/components/travado";

const TOM_BOTAO = {
  perigo: "inline-flex items-center justify-center gap-2 rounded-lg bg-perigo px-4 py-2 text-sm font-medium text-sobre-forte hover:opacity-90 disabled:opacity-50",
  marca: estiloBotao,
} as const;

/**
 * Confirmação de operação sensível (Ambiente Liame): mostra qual cliente é afetado e as
 * consequências; pede a justificativa (10 a 500 caracteres, vai para o registro administrativo) e,
 * quando `confirmarDigitando` vem, que se digite a sigla do cliente para liberar o botão.
 */
export function ConfirmarAcao({
  rotulo,
  titulo,
  alvo,
  consequencias,
  acao,
  ocultos,
  tom = "perigo",
  confirmarDigitando,
  justificativa = true,
  testid,
}: {
  rotulo: string;
  titulo: string;
  alvo: ReactNode;
  consequencias: string[];
  acao: (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;
  ocultos: Record<string, string>;
  tom?: keyof typeof TOM_BOTAO;
  confirmarDigitando?: string;
  justificativa?: boolean;
  testid?: string;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const { estado, pendente, aoEnviar, ref } = useEnvio(acao);
  const [digitado, setDigitado] = useState("");
  const id = useId();
  const liberado = !confirmarDigitando || digitado.trim().toUpperCase() === confirmarDigitando.toUpperCase();

  useEffect(() => {
    if (estado?.ok) dialogo.current?.close();
  }, [estado]);

  return (
    <>
      <button
        type="button"
        className={tom === "perigo" ? `${estiloBotaoSecundario} hover:border-perigo hover:text-perigo` : estiloBotaoSecundario}
        onClick={() => {
          setDigitado("");
          dialogo.current?.showModal();
        }}
        data-testid={testid}
      >
        {rotulo}
      </button>
      {estado?.ok && estado.mensagem && (
        <p role="status" className="text-sm text-marca">
          {estado.mensagem}
        </p>
      )}
      <dialog
        ref={dialogo}
        aria-labelledby={`${id}-titulo`}
        className="m-auto w-[min(92vw,32rem)] rounded-cartao border border-linha bg-cartao p-0 text-tinta shadow-xl backdrop:bg-tinta/40"
      >
        <form ref={ref} onSubmit={aoEnviar} className="space-y-4 p-6" data-sem-aviso>
          {Object.entries(ocultos).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <h2 id={`${id}-titulo`} className="text-lg font-semibold">
            {titulo}
          </h2>
          <div className={`rounded-lg border px-4 py-3 ${tom === "perigo" ? "border-perigo/30 bg-perigo-suave" : "border-marca/30 bg-marca-suave"}`}>
            <p className="text-xs uppercase tracking-wide text-apagado">Cliente afetado</p>
            <div className="mt-0.5 font-medium">{alvo}</div>
          </div>
          <div>
            <p className="mb-1 text-sm font-medium">O que acontece</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-tinta-2">
              {consequencias.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <Travado pendente={pendente}>
            {justificativa && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Justificativa (vai para o registro administrativo)</span>
                <textarea name="justificativa" required minLength={10} maxLength={500} rows={3} className={estiloCampo} />
              </label>
            )}
            {confirmarDigitando && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium">
                  Digite <span className="font-mono">{confirmarDigitando}</span> para confirmar
                </span>
                <input
                  value={digitado}
                  onChange={(e) => setDigitado(e.target.value)}
                  autoComplete="off"
                  className={`${estiloCampo} font-mono uppercase`}
                  aria-label={`Digite ${confirmarDigitando} para confirmar`}
                />
              </label>
            )}
          </Travado>
          {estado && !estado.ok && estado.mensagem && (
            <p role="alert" className="text-sm text-perigo">
              {estado.mensagem}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-linha-2 pt-4">
            <button type="button" className={estiloBotaoSecundario} onClick={() => dialogo.current?.close()}>
              Cancelar
            </button>
            <button type="submit" className={TOM_BOTAO[tom]} disabled={!liberado || pendente}>
              {pendente ? "Aplicando…" : rotulo}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
