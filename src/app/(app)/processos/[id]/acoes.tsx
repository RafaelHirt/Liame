"use client";

import { type FormEvent, useActionState, useState, useTransition } from "react";
import type { ProximaAcao } from "@/lib/proxima-acao";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotao, estiloCampo } from "@/components/ui";
import {
  assumirProcesso,
  atribuirProcesso,
  concluirProcesso,
  reabrirProcesso,
  tramitarProcesso,
} from "./actions";
import { concluirProcessoInteiro } from "./documentos-actions";
import { rotuloEncaminhar, SeletorDestinos, type GrupoDestino } from "./destinos";
import { IconeAcao } from "./icone-acao";
import { Travado } from "@/components/travado";
import { useTrava } from "@/components/use-envio";

type Grupo = GrupoDestino;
type Painel = "enviar" | "atribuir" | null;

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


/**
 * Barra de ações do processo na área em que o usuário está (lógica do SEI): incluir documento
 * (ofício ou despacho, no editor), encaminhar (com retorno programado), concluir/ciência, reabrir,
 * atribuir e, só na diretoria, concluir o processo. O banco revalida cada permissão.
 */
export function AcoesProcesso(props: {
  processoId: string;
  perfilId: string;
  caminhoAtual: string;
  podeComandar: boolean;
  aberto: boolean;
  /** Diretoria competente (ou a caixa máxima no lugar dela): conclui o processo. */
  podeResponder: boolean;
  podeReabrir: boolean;
  rotuloConcluir: string | null;
  avisoConcluir: string | null;
  destinos: Grupo[];
  devolverPara: { caminho: string; data: string }[];
  minimoRetorno: string;
  atribuicao: { pessoas: { user_id: string; nome: string }[]; atual: string | null } | null;
  pendencias: string[];
  acao: ProximaAcao;
  /** Resposta pela caixa máxima: "Respondendo pelo HEAL · Diretoria da unidade sem usuários habilitados". */
  substituicao: string | null;
  /** Recebido no lugar de outra caixa, que já voltou a receber. */
  encaminharDeVolta: { id: string; caminho: string } | null;
}) {
  const [painel, setPainel] = useState<Painel | "concluir">(null);
  const [mensagem, setMensagem] = useState<EstadoForm>(null);
  // Cada ação mostra o próprio retorno e fecha o painel quando dá certo.
  const envolver =
    (acao: (e: EstadoForm, d: FormData) => Promise<EstadoForm>) => async (e: EstadoForm, d: FormData) => {
      const r = await acao(e, d);
      setMensagem(r);
      if (r?.ok) setPainel(null);
      return r;
    };
  const [, enviar, pendenteE] = useActionState(envolver(tramitarProcesso), null);
  const [, concluir, pendenteC] = useActionState(envolver(concluirProcesso), null);
  const [, concluirTudo, pendenteP] = useActionState(envolver(concluirProcessoInteiro), null);
  const [, reabrir, pendenteA] = useActionState(envolver(reabrirProcesso), null);
  const [, atribuir, pendenteT] = useActionState(envolver(atribuirProcesso), null);
  const [, assumir, pendenteS] = useActionState(envolver(assumirProcesso), null);
  // Erro não apaga o texto digitado (U15): estes formulários enviam pelo onSubmit, sem a limpeza
  // automática do React; dando certo, o painel fecha (envolver).
  const [enviando, iniciarEnvio] = useTransition();
  const semLimpar = (acao: (d: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!trava.pegar()) return; // I3 da auditoria do PR #23: um envio por vez
    const dados = new FormData(e.currentTarget);
    iniciarEnvio(() => acao(dados));
  };
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const alternar = (p: Painel | "concluir") => {
    setMensagem(null);
    // Ao abrir o encaminhamento, a área a que se deve devolver já vem marcada (só na devolução).
    if (p === "enviar") {
      setSelecionados(
        props.acao.tipo === "devolver" ? props.destinos.flatMap((g) => g.areas.filter((a) => a.devolver).map((a) => a.id)) : [],
      );
    }
    setPainel((atual) => (atual === p ? null : p));
  };
  const pendente = enviando || pendenteE || pendenteC || pendenteP || pendenteA || pendenteT || pendenteS;
  const trava = useTrava(pendente);
  // Próxima ação em destaque (botão principal); as demais continuam como secundárias.
  const principal = props.acao.tipo;
  // Botões da barra no tamanho do protótipo do Figma (pacote UX): altura de toque de 44px.
  const barra = "min-h-11 px-3.5 text-sm font-semibold";
  const secundario = `inline-flex items-center justify-center gap-2 rounded-lg border border-linha bg-cartao text-tinta hover:bg-linha-2 disabled:opacity-60 ${barra}`;
  const estilo = (tipo: ProximaAcao["tipo"]) => (principal === tipo ? `${estiloBotao} border border-marca ${barra}` : secundario);
  const cartaoPainel = "space-y-3 mt-3 rounded-xl border border-linha bg-cartao px-5 py-4 shadow-[0_1px_2px_#142c2810]";

  return (
    <div className="mb-5" aria-label="Ações do processo" role="group">
      <div className="flex flex-wrap items-center gap-2" data-testid="barra-acoes" data-proxima-acao={principal}>
        {principal === "assumir" && (
          <form action={assumir}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <button type="submit" className={estilo("assumir")} disabled={pendente}>
              <IconeAcao nome="assumir" />
              {pendenteS ? "Assumindo…" : "Assumir processo"}
            </button>
          </form>
        )}
        {principal === "devolver" && props.podeComandar && (
          <button type="button" className={estilo("devolver")} aria-expanded={painel === "enviar"} onClick={() => alternar("enviar")}>
            <IconeAcao nome="devolver" />
            Devolver para {props.acao.tipo === "devolver" ? props.acao.para.join(", ") : ""}
          </button>
        )}
        {props.aberto && (
          <button
            type="button"
            className={principal === "despacho" || principal === "responder" ? `${estiloBotao} border border-marca ${barra}` : secundario}
            data-testid="incluir-documento"
            onClick={() => window.dispatchEvent(new CustomEvent(EVENTO_INCLUIR))}
          >
            <IconeAcao nome="despacho" />
            Incluir documento
          </button>
        )}
        {props.encaminharDeVolta && props.podeComandar && principal !== "devolver" && (
          <button
            type="button"
            className={secundario}
            data-testid="encaminhar-de-volta"
            onClick={() => {
              alternar("enviar");
              setSelecionados([props.encaminharDeVolta!.id]);
            }}
          >
            <IconeAcao nome="enviar" />
            Encaminhar para {props.encaminharDeVolta.caminho}
          </button>
        )}
        {props.podeComandar && principal !== "devolver" && (
          <button type="button" className={secundario} aria-expanded={painel === "enviar"} onClick={() => alternar("enviar")}>
            <IconeAcao nome="enviar" />
            Encaminhar para outra área
          </button>
        )}
        {props.atribuicao && (
          <button type="button" className={secundario} aria-expanded={painel === "atribuir"} onClick={() => alternar("atribuir")}>
            <IconeAcao nome="atribuir" />
            {props.atribuicao.atual ? "Reatribuir" : "Atribuir"}
          </button>
        )}
        {props.rotuloConcluir && (
          <form action={concluir}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <button type="submit" className={estilo("ciencia")} disabled={pendente}>
              <IconeAcao nome="concluir" />
              {props.rotuloConcluir}
            </button>
          </form>
        )}
        {props.podeReabrir && (
          <form action={reabrir}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <button type="submit" className={secundario} disabled={pendente}>
              <IconeAcao nome="reabrir" />
              Reabrir processo na minha área
            </button>
          </form>
        )}
        {props.podeResponder && (
          <button type="button" className={secundario} aria-expanded={painel === "concluir"} onClick={() => alternar("concluir")} data-testid="concluir-processo">
            <IconeAcao nome="concluir" />
            Concluir processo
          </button>
        )}
      </div>
      {props.acao.tipo === "com_outra_pessoa" && (
        <p className="pt-2 text-sm text-apagado" data-testid="com-outra-pessoa">
          {props.acao.responsavel} é responsável por este processo na sua área. Você ainda pode incluir documento ou encaminhar.
        </p>
      )}
      {props.avisoConcluir && <p className="pt-2 text-sm text-apagado">{props.avisoConcluir}</p>}
      {props.substituicao && props.podeResponder && (
        <p className="pt-2 text-sm text-apagado" data-testid="respondendo-por">
          {props.substituicao}
        </p>
      )}
      <div className="pt-2" aria-live="polite">
        <Retorno estado={mensagem} />
      </div>

      {painel === "enviar" && (
        <form onSubmit={semLimpar(enviar)} className={cartaoPainel} aria-label="Encaminhar para outra área">
          <Travado pendente={pendente}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            {props.devolverPara.length > 0 && (
              <p className="rounded-lg bg-alerta-suave px-3 py-2 text-sm text-alerta" data-testid="aviso-devolver">
                Sua área deve devolver o processo a {props.devolverPara.map((d) => `${d.caminho} (até ${d.data})`).join(", ")}. Envie para
                ela, ou mantenha o processo aberto na sua área para enviar a outras.
              </p>
            )}
            <p className="text-sm font-medium">Encaminhar para (uma ou mais áreas, inclusive de outra unidade)</p>
            <p className="text-xs text-apagado">Todas as áreas marcadas recebem para providências.</p>
            <SeletorDestinos grupos={props.destinos} selecionados={selecionados} onChange={setSelecionados} />
            <label className="block">
              <span className="mb-1 block text-xs text-apagado">Orientação para a área (opcional, fica nos autos)</span>
              <textarea name="orientacao" rows={3} maxLength={5000} className={estiloCampo} />
            </label>
            <div className="flex flex-wrap items-end gap-6">
              <label className="block">
                <span className="mb-1 block text-xs text-apagado">Retorno programado (opcional): devolver até</span>
                <input type="date" name="retorno" min={props.minimoRetorno} aria-label="Retorno programado" className={estiloCampo} />
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" name="manter_aberto" /> Manter aberto na minha área ({props.caminhoAtual})
              </label>
            </div>
            <button type="submit" className={estiloBotao} disabled={pendente}>
              {pendenteE ? "Encaminhando…" : rotuloEncaminhar(selecionados.length)}
            </button>
          </Travado>
        </form>
      )}

      {painel === "atribuir" && props.atribuicao && (
        <form
          action={atribuir}
          className="flex flex-wrap items-end gap-3 mt-3 rounded-xl border border-linha bg-cartao px-5 py-4 shadow-[0_1px_2px_#142c2810]"
          aria-label={props.atribuicao.atual ? "Reatribuir processo" : "Atribuir processo"}
        >
          <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
          <label className="block">
            <span className="mb-1 block text-xs text-apagado">
              {props.atribuicao.atual ? "Trocar o responsável (pessoa da sua área)" : "Atribuir a (pessoa da sua área)"}
            </span>
            <select name="usuario_id" defaultValue={props.atribuicao.atual ?? ""} aria-label="Pessoa da área" className={estiloCampo}>
              <option value="">Ninguém (tirar atribuição)</option>
              {props.atribuicao.pessoas.map((p) => (
                <option key={p.user_id} value={p.user_id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={estiloBotao} disabled={pendente}>
            {pendenteT ? "Salvando…" : props.atribuicao.atual ? "Reatribuir" : "Atribuir"}
          </button>
        </form>
      )}

      {painel === "concluir" && (
        <form onSubmit={semLimpar(concluirTudo)} className={cartaoPainel} aria-label="Concluir processo">
          <Travado pendente={pendente}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <p className="text-sm">O processo sai das caixas de todas as áreas. O que foi enviado continua nos autos.</p>
            {props.pendencias.length > 0 && (
              <div className="space-y-2 rounded-lg bg-alerta-suave px-3 py-3 text-sm text-alerta" data-testid="pendencias">
                <p className="font-medium">Ainda há pendências. Concluir agora as encerra:</p>
                <ul className="list-disc pl-5">
                  {props.pendencias.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <label className="block text-tinta">
                  <span className="mb-1 block text-xs text-apagado">Justificativa (vai para os autos; as pendências ficam no andamento)</span>
                  <textarea name="justificativa" rows={3} maxLength={5000} aria-label="Justificativa da conclusão" className={estiloCampo} />
                </label>
              </div>
            )}
            <button type="submit" className={estiloBotao} disabled={pendente}>
              {pendenteP ? "Concluindo…" : "Concluir processo"}
            </button>
          </Travado>
        </form>
      )}
    </div>
  );
}

/** "Incluir documento" da barra abre a escolha de documento (DocumentosDoProcesso). */
export const EVENTO_INCLUIR = "liame:incluir-documento";
