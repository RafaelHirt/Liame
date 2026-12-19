"use client";

import { useActionState, useState } from "react";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotao, estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { concluirProcesso, despacharProcesso, responderProcesso, tramitarProcesso } from "./actions";

type Grupo = { grupo: string; areas: { id: string; caminho: string; nome: string }[] };
type Painel = "tramitar" | "despacho" | "responder" | null;

function Retorno({ estado }: { estado: EstadoForm }) {
  if (!estado?.mensagem) return null;
  return (
    <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-sm text-marca" : "text-sm text-perigo"}>
      {estado.mensagem}
    </p>
  );
}

function Ocultos({ processoId, perfilId }: { processoId: string; perfilId: string }) {
  return (
    <>
      <input type="hidden" name="processo_id" value={processoId} />
      <input type="hidden" name="perfil_id" value={perfilId} />
    </>
  );
}

/** Barra de ações do processo (tramitar, despacho, concluir/ciência, responder). O banco revalida cada permissão. */
export function AcoesProcesso(props: {
  processoId: string;
  perfilId: string;
  caminhoAtual: string;
  podeComandar: boolean;
  podeManterAberto: boolean;
  rotuloConcluir: string | null;
  avisoConcluir: string | null;
  destinos: Grupo[];
  orgao: string;
  respostaPadrao: string;
}) {
  const [painel, setPainel] = useState<Painel>(null);
  const [mensagem, setMensagem] = useState<EstadoForm>(null);
  // Cada ação mostra o próprio retorno e fecha o painel quando dá certo.
  const envolver =
    (acao: (e: EstadoForm, d: FormData) => Promise<EstadoForm>) => async (e: EstadoForm, d: FormData) => {
      const r = await acao(e, d);
      setMensagem(r);
      if (r?.ok) setPainel(null);
      return r;
    };
  const [, tramitar, pendenteT] = useActionState(envolver(tramitarProcesso), null);
  const [, despachar, pendenteD] = useActionState(envolver(despacharProcesso), null);
  const [, concluir, pendenteC] = useActionState(envolver(concluirProcesso), null);
  const [, responder, pendenteR] = useActionState(envolver(responderProcesso), null);
  const alternar = (p: Painel) => {
    setMensagem(null);
    setPainel((atual) => (atual === p ? null : p));
  };

  return (
    <div className="border-b border-linha-2">
      <div className="flex flex-wrap items-center gap-2 px-5 py-3">
        {props.podeComandar && (
          <button type="button" className={estiloBotaoSecundario} aria-expanded={painel === "tramitar"} onClick={() => alternar("tramitar")}>
            Tramitar
          </button>
        )}
        <button type="button" className={estiloBotaoSecundario} aria-expanded={painel === "despacho"} onClick={() => alternar("despacho")}>
          Despacho / anotação
        </button>
        {props.rotuloConcluir && (
          <form action={concluir}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <button type="submit" className={estiloBotaoSecundario} disabled={pendenteC}>
              {props.rotuloConcluir}
            </button>
          </form>
        )}
        {props.podeComandar && (
          <button
            type="button"
            className={`${estiloBotao} ml-auto py-1.5 text-xs`}
            aria-expanded={painel === "responder"}
            onClick={() => alternar("responder")}
          >
            Responder ao órgão
          </button>
        )}
      </div>
      {props.avisoConcluir && <p className="px-5 pb-3 text-xs text-apagado">{props.avisoConcluir}</p>}
      <div className="px-5 pb-3" aria-live="polite">
        <Retorno estado={mensagem} />
      </div>

      {painel === "tramitar" && (
        <form action={tramitar} className="space-y-3 border-t border-linha-2 bg-papel/60 px-5 py-4" aria-label="Tramitar processo">
          <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
          <p className="text-sm font-medium">Enviar para (uma ou mais áreas, inclusive de outra unidade)</p>
          <div className="grid max-h-64 gap-x-6 gap-y-1 overflow-y-auto text-sm sm:grid-cols-2">
            {props.destinos.map((g) => (
              <div key={g.grupo} className="mb-2">
                <p className="mb-1 text-[11px] uppercase tracking-wider text-apagado">{g.grupo}</p>
                {g.areas.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 py-0.5">
                    <input type="checkbox" name="destinos" value={a.id} aria-label={`Tramitar para ${a.caminho}`} />
                    <span className="font-mono text-xs">{a.caminho}</span>
                    <span className="truncate text-xs text-apagado">{a.nome}</span>
                  </label>
                ))}
              </div>
            ))}
          </div>
          <label className="block">
            <span className="mb-1 block text-xs text-apagado">Orientação para a área (vira despacho no processo)</span>
            <textarea name="orientacao" rows={3} maxLength={5000} className={estiloCampo} />
          </label>
          {props.podeManterAberto && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="manter_aberto" /> Manter aberto na minha área ({props.caminhoAtual})
            </label>
          )}
          <button type="submit" className={estiloBotao} disabled={pendenteT}>
            {pendenteT ? "Tramitando…" : "Tramitar"}
          </button>
        </form>
      )}

      {painel === "despacho" && (
        <form action={despachar} className="space-y-3 border-t border-linha-2 bg-papel/60 px-5 py-4" aria-label="Despacho">
          <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
          <label className="block">
            <span className="mb-1 block text-xs text-apagado">Registre o que foi feito ou o que falta</span>
            <textarea name="texto" rows={5} required minLength={3} maxLength={20000} aria-label="Texto do despacho" className={estiloCampo} />
          </label>
          <button type="submit" className={estiloBotao} disabled={pendenteD}>
            {pendenteD ? "Registrando…" : "Registrar despacho"}
          </button>
        </form>
      )}

      {painel === "responder" && (
        <form action={responder} className="space-y-3 border-t border-linha-2 bg-papel/60 px-5 py-4" aria-label="Responder ao órgão">
          <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono text-xs">{props.caminhoAtual}</span>→<span className="font-mono text-xs">{props.orgao}</span>
          </p>
          <label className="block">
            <span className="mb-1 block text-xs text-apagado">Ofício de resposta</span>
            <textarea
              name="texto"
              rows={10}
              required
              minLength={10}
              defaultValue={props.respostaPadrao}
              aria-label="Texto do ofício de resposta"
              className={estiloCampo}
            />
          </label>
          <p className="text-xs text-apagado">
            O Liame registra a resposta, numera o ofício e conclui o processo. O envio ao órgão continua pelo canal oficial da
            entidade: nada sai do Liame automaticamente.
          </p>
          <button type="submit" className={estiloBotao} disabled={pendenteR}>
            {pendenteR ? "Registrando…" : "Registrar resposta e concluir"}
          </button>
        </form>
      )}
    </div>
  );
}
