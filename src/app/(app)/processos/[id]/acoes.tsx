"use client";

import { type FormEvent, type KeyboardEvent, useActionState, useRef, useState, useTransition } from "react";
import { type CabecalhoOficio, lerCabecalho, mudarCampo, ROTULOS_TOPO, separarCabecalho } from "@/lib/cabecalho-oficio";
import type { ProximaAcao } from "@/lib/proxima-acao";
import type { EstadoForm } from "@/components/formulario";
import { estiloBotao, estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import {
  assumirProcesso,
  atribuirProcesso,
  concluirProcesso,
  minutaProcesso,
  reabrirProcesso,
  responderProcesso,
  salvarMinutaFormatada,
  tramitarProcesso,
} from "./actions";
import { rotuloEncaminhar, SeletorDestinos, type GrupoDestino } from "./destinos";
import { type OpcaoModelo, UsarModelo } from "./modelo";
import { IconeAcao } from "./icone-acao";
import { Travado } from "@/components/travado";
import { EditorDocumento, type Timbre } from "@/components/editor-documento";
import { type ConteudoDocumento, conteudoDeTexto, conteudoValido, textoDe, trocarTopo } from "@/lib/documento-formatado";
import { useTrava } from "@/components/use-envio";

type Grupo = GrupoDestino;
type Minuta = { id: string; texto: string; autor_nome: string; atualizado_em: string; versao: number; conteudo?: ConteudoDocumento | null } | null;
type Painel = "enviar" | "despacho" | "responder" | "atribuir" | null;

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

function AvisoMinuta({ minuta }: { minuta: Minuta }) {
  if (!minuta) return null;
  return (
    <p className="text-xs text-apagado" data-testid="minuta-salva">
      Minuta salva por {minuta.autor_nome} em {new Date(minuta.atualizado_em).toLocaleString("pt-BR")}. Só a sua área vê; não faz
      parte do processo até ser finalizada.
    </p>
  );
}

/**
 * Barra de ações do processo na área em que o usuário está (lógica do SEI): enviar (com retorno
 * programado), despacho com minuta, concluir/ciência, reabrir, atribuir e, só na diretoria,
 * responder ao órgão. O banco revalida cada permissão.
 */
export function AcoesProcesso(props: {
  processoId: string;
  perfilId: string;
  caminhoAtual: string;
  /** Timbre da unidade emissora e dados do documento, para o editor em tela inteira. */
  timbre: Timbre;
  dadosDocumento: { rotulo: string; valor: string }[];
  podeComandar: boolean;
  aberto: boolean;
  podeResponder: boolean;
  podeReabrir: boolean;
  rotuloConcluir: string | null;
  avisoConcluir: string | null;
  destinos: Grupo[];
  devolverPara: { caminho: string; data: string }[];
  minimoRetorno: string;
  orgao: string;
  respostaPadrao: string;
  modelosDespacho: OpcaoModelo[];
  modelosResposta: OpcaoModelo[];
  minutaDespacho: Minuta;
  minutaResposta: Minuta;
  atribuicao: { pessoas: { user_id: string; nome: string }[]; atual: string | null } | null;
  pendencias: string[];
  acao: ProximaAcao;
  /** Resposta pela caixa máxima: "Respondendo pelo HEAL · Diretoria da unidade sem usuários habilitados". */
  substituicao: string | null;
  /** Recebido no lugar de outra caixa, que já voltou a receber. */
  encaminharDeVolta: { id: string; caminho: string } | null;
  /**
   * Minuta de resposta desta área, que perdeu a competência para responder (I5 da auditoria do
   * PR #17): fica visível, só para leitura, com a opção de excluir. Editar e enviar, não.
   */
  minutaSemCompetencia?: { minuta: NonNullable<Minuta>; quemResponde: string | null } | null;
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
  const [, enviar, pendenteE] = useActionState(envolver(tramitarProcesso), null);
  const [, minuta, pendenteM] = useActionState(envolver(minutaProcesso), null);
  const [, concluir, pendenteC] = useActionState(envolver(concluirProcesso), null);
  const [, responder, pendenteR] = useActionState(envolver(responderProcesso), null);
  const [, reabrir, pendenteA] = useActionState(envolver(reabrirProcesso), null);
  const [, atribuir, pendenteT] = useActionState(envolver(atribuirProcesso), null);
  const [, assumir, pendenteS] = useActionState(envolver(assumirProcesso), null);
  // Erro não apaga o texto digitado (U15): estes formulários enviam pelo onSubmit, sem a limpeza
  // automática do React; dando certo, o painel fecha (envolver).
  const [enviando, iniciarEnvio] = useTransition();
  // Botão com data-minuta ("salvar"/"excluir") grava ou exclui a minuta em vez de enviar: o
  // onSubmit ignora o formAction dos botões, então a escolha vai pelo próprio botão.
  const semLimpar = (acao: (d: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!trava.pegar()) return; // I3 da auditoria do PR #23: um envio por vez
    let dados: FormData;
    let operacao: string | undefined;
    try {
      const botao = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      dados = new FormData(e.currentTarget, botao);
      operacao = botao?.dataset.minuta;
    } catch (erro) {
      trava.soltar(); // erro antes do envio não deixa o painel preso
      throw erro;
    }
    // Minuta formatada com o cabeçalho mudado pelos campos (I2 da auditoria do PR #33): a
    // formatação vai junto, já com o cabeçalho novo, e o servidor a grava antes de seguir.
    const qual = dados.get("tipo") === "despacho" ? "despacho" : "resposta";
    const f = formatacaoPara(qual, String(dados.get("texto") ?? ""));
    if (f && f !== base[qual]?.conteudo && operacao !== "excluir") dados.set("conteudo", JSON.stringify(f));
    if (operacao === "salvar" || operacao === "excluir") {
      dados.set("operacao", operacao);
      iniciarEnvio(() => minuta(dados));
      return;
    }
    iniciarEnvio(() => acao(dados));
  };
  const [selecionados, setSelecionados] = useState<string[]>([]);
  // Minutas como estavam quando o painel foi aberto: o texto na tela, o id e a versão andam
  // juntos. Se outra pessoa gravar depois (e a página recarregar os dados), os campos ocultos
  // não mudam por baixo do texto digitado: o banco recusa com minuta_alterada.
  const [base, setBase] = useState({ despacho: props.minutaDespacho, resposta: props.minutaResposta });
  const textoResposta = useRef<HTMLTextAreaElement>(null);
  const textoDespacho = useRef<HTMLTextAreaElement>(null);
  // Editor em tela inteira (Figma etapa 2): escreve na folha, com formatação, sobre a mesma minuta.
  const [naFolha, setNaFolha] = useState<{ qual: "despacho" | "resposta"; inicial: ConteudoDocumento } | null>(null);
  const abrirFolha = (qual: "despacho" | "resposta") => setNaFolha({ qual, inicial: inicialDaFolha(qual) });
  const campoDe = (qual: "despacho" | "resposta") => (qual === "despacho" ? textoDespacho : textoResposta);
  // Formatação que acompanha cada caixa de texto: a da minuta salva, ou a mesma com o cabeçalho
  // trocado pelos campos do ofício. Só vale enquanto o texto da caixa é exatamente o dela.
  const [formatacao, setFormatacao] = useState<Record<"despacho" | "resposta", ConteudoDocumento | null>>(() => ({
    despacho: props.minutaDespacho?.conteudo ?? null,
    resposta: props.minutaResposta?.conteudo ?? null,
  }));
  const formatacaoPara = (qual: "despacho" | "resposta", digitado: string) => {
    const f = formatacao[qual];
    // Formatação antiga que o editor não aceita mais: abre pelo texto simples, que sempre existe.
    return f && conteudoValido(f) && mesmoTexto(textoDe(f), digitado) ? f : null;
  };
  const inicialDaFolha = (qual: "despacho" | "resposta"): ConteudoDocumento => {
    const digitado = campoDe(qual).current?.value ?? base[qual]?.texto ?? "";
    // A formatação vale enquanto o texto na caixa é o dela; se a pessoa mudou o texto, parte dele.
    return formatacaoPara(qual, digitado) ?? conteudoDeTexto(digitado);
  };
  const salvarNaFolha = (qual: "despacho" | "resposta") => async (conteudo: ConteudoDocumento, anterior: ConteudoDocumento | null) => {
    const m = base[qual];
    const r = await salvarMinutaFormatada({
      perfil_id: props.perfilId,
      processo_id: props.processoId,
      tipo: qual === "despacho" ? "despacho" : "oficio_resposta",
      rascunho_id: m?.id ?? null,
      versao: m?.versao ?? null,
      conteudo: JSON.stringify(conteudo),
      anterior: anterior ? JSON.stringify(anterior) : null,
    });
    if (!r.ok) return r;
    // A caixa de texto e a minuta aberta passam a ser as que acabaram de ser gravadas.
    const campo = campoDe(qual).current;
    if (campo) campo.value = r.texto;
    if (qual === "resposta") setCabecalho(lerCabecalho(r.texto, props.orgao));
    setFormatacao((f) => ({ ...f, [qual]: conteudo }));
    setBase((b) => ({
      ...b,
      [qual]: { id: r.id, versao: r.versao, texto: r.texto, conteudo, autor_nome: b[qual]?.autor_nome ?? "você", atualizado_em: new Date().toISOString() },
    }));
    return { ok: true as const };
  };
  // Ofício ao ente: o texto é a única fonte do cabeçalho. Os campos mostram o que o topo do texto
  // diz (minuta reaberta, edição direta no texto) e cada mudança parte do texto atual, então uma
  // edição manual nunca é desfeita por outro campo nem por um modelo (reauditoria do PR #28, I1).
  const [cabecalho, setCabecalho] = useState<CabecalhoOficio>(() => lerCabecalho(base.resposta?.texto ?? props.respostaPadrao, props.orgao));
  const alternar = (p: Painel) => {
    setMensagem(null);
    // Ao abrir o encaminhamento, a área a que se deve devolver já vem marcada (só na devolução).
    if (p === "enviar") {
      setSelecionados(
        props.acao.tipo === "devolver" ? props.destinos.flatMap((g) => g.areas.filter((a) => a.devolver).map((a) => a.id)) : [],
      );
    }
    setBase({ despacho: props.minutaDespacho, resposta: props.minutaResposta });
    setFormatacao({ despacho: props.minutaDespacho?.conteudo ?? null, resposta: props.minutaResposta?.conteudo ?? null });
    setCabecalho(lerCabecalho(props.minutaResposta?.texto ?? props.respostaPadrao, props.orgao));
    setPainel((atual) => (atual === p ? null : p));
  };
  // Botão com formAction de função: o React usa o "name" do botão para si, então a operação
  // vai no FormData por aqui, não pelo name/value do botão.
  const minutaCom = (operacao: "salvar" | "excluir") => (d: FormData) => {
    d.set("operacao", operacao);
    minuta(d);
  };
  const pendente = enviando || pendenteE || pendenteM || pendenteC || pendenteR || pendenteA || pendenteT || pendenteS;
  const trava = useTrava(pendente);
  // Próxima ação em destaque (botão principal); as demais continuam como secundárias.
  const principal = props.acao.tipo;
  // Botões da barra no tamanho do protótipo do Figma (pacote UX): altura de toque de 44px.
  const barra = "min-h-11 px-3.5 text-sm font-semibold";
  const secundario = `inline-flex items-center justify-center gap-2 rounded-lg border border-linha bg-cartao text-tinta hover:bg-linha-2 disabled:opacity-60 ${barra}`;
  const estilo = (tipo: ProximaAcao["tipo"]) => (principal === tipo ? `${estiloBotao} border border-marca ${barra}` : secundario);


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
          <button type="button" className={estilo("despacho")} aria-expanded={painel === "despacho"} onClick={() => alternar("despacho")}>
            <IconeAcao nome="despacho" />
            Elaborar despacho{props.minutaDespacho ? " (minuta salva)" : ""}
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
          <button
            type="button"
            className={estilo("responder")}
            aria-expanded={painel === "responder"}
            onClick={() => alternar("responder")}
          >
            <IconeAcao nome="responder" />
            Responder ao órgão{props.minutaResposta ? " (minuta salva)" : ""}
          </button>
        )}
      </div>
      {props.acao.tipo === "com_outra_pessoa" && (
        <p className="pt-2 text-sm text-apagado" data-testid="com-outra-pessoa">
          {props.acao.responsavel} é responsável por este processo na sua área. Você ainda pode elaborar despacho ou encaminhar.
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
      {props.minutaSemCompetencia && !props.podeResponder && (
        <form
          action={minutaCom("excluir")}
          className="mt-3 space-y-2 rounded-xl border border-linha bg-cartao px-4 py-3 text-sm"
          aria-label="Minuta de resposta preservada"
          data-testid="minuta-preservada"
        >
          <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
          <input type="hidden" name="tipo" value="oficio_resposta" />
          <input type="hidden" name="rascunho_id" value={props.minutaSemCompetencia.minuta.id} />
          <input type="hidden" name="versao" value={props.minutaSemCompetencia.minuta.versao} />
          <p className="font-medium">Minuta de resposta preservada</p>
          <p className="text-xs text-apagado">
            {props.minutaSemCompetencia.quemResponde
              ? `Quem responde ao órgão agora é ${props.minutaSemCompetencia.quemResponde}. `
              : "Sua área não responde mais ao órgão neste processo. "}
            A minuta fica guardada só para leitura: copie o texto se quiser aproveitá-lo ou exclua.
          </p>
          <textarea
            readOnly
            rows={6}
            value={props.minutaSemCompetencia.minuta.texto}
            aria-label="Texto da minuta preservada"
            className={estiloCampo}
          />
          <AvisoMinuta minuta={props.minutaSemCompetencia.minuta} />
          <button type="submit" className={estiloBotaoSecundario} disabled={pendente}>
            Excluir minuta
          </button>
        </form>
      )}

      {painel === "enviar" && (
        <form onSubmit={semLimpar(enviar)} className="space-y-3 mt-3 rounded-xl border border-linha bg-cartao px-5 py-4 shadow-[0_1px_2px_#142c2810]" aria-label="Encaminhar para outra área">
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
              <span className="mb-1 block text-xs text-apagado">Orientação para a área (vira despacho no processo)</span>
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

      {painel === "despacho" && (
        <form onSubmit={semLimpar(minuta)} className="space-y-3 mt-3 rounded-xl border border-linha bg-cartao px-5 py-4 shadow-[0_1px_2px_#142c2810]" aria-label="Elaborar despacho">
          <Travado pendente={pendente}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <input type="hidden" name="tipo" value="despacho" />
            <input type="hidden" name="rascunho_id" value={base.despacho?.id ?? ""} />
            <input type="hidden" name="versao" value={base.despacho?.versao ?? ""} />
            <UsarModelo
              modelos={props.modelosDespacho}
              processoId={props.processoId}
              perfilId={props.perfilId}
              rotulo="Modelo de despacho"
            />
            <div className="block">
              <span className="mb-1 flex items-center justify-between gap-2 text-xs text-apagado">
                Registre o que foi feito ou o que falta
                <BotaoFolha aoAbrir={() => abrirFolha("despacho")} />
              </span>
              <textarea
                ref={textoDespacho}
                name="texto"
                rows={5}
                maxLength={20000}
                defaultValue={base.despacho?.texto ?? ""}
                aria-label="Texto do despacho"
                className={estiloCampo}
              />
            </div>
            <AvisoMinuta minuta={base.despacho} />
            <p className="text-xs text-apagado">Depois de finalizado, o despacho entra no processo e não pode mais ser alterado.</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" name="operacao" value="finalizar" className={estiloBotao} disabled={pendente}>
                {pendenteM ? "Salvando…" : "Finalizar despacho"}
              </button>
              <button type="submit" name="operacao" value="salvar" className={estiloBotaoSecundario} disabled={pendente}>
                Salvar minuta
              </button>
              {base.despacho && (
                <button type="submit" name="operacao" value="excluir" className={estiloBotaoSecundario} disabled={pendente}>
                  Excluir minuta
                </button>
              )}
            </div>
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

      {painel === "responder" && (
        <form onSubmit={semLimpar(responder)} className="space-y-3 mt-3 rounded-xl border border-linha bg-cartao px-5 py-4 shadow-[0_1px_2px_#142c2810]" aria-label="Responder ao órgão">
          <Travado pendente={pendente}>
            <Ocultos processoId={props.processoId} perfilId={props.perfilId} />
            <input type="hidden" name="tipo" value="oficio_resposta" />
            <input type="hidden" name="rascunho_id" value={base.resposta?.id ?? ""} />
            <input type="hidden" name="versao" value={base.resposta?.versao ?? ""} />
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono text-xs">{props.caminhoAtual}</span>→<span className="font-mono text-xs">{props.orgao}</span>
            </p>
            <UsarModelo
              modelos={props.modelosResposta}
              processoId={props.processoId}
              perfilId={props.perfilId}
              rotulo="Modelo de ofício de resposta"
              cabecalho
            />
            <CamposOficio
              valor={cabecalho}
              aoMudar={(m) => {
                const t = textoResposta.current;
                if (!t) return;
                // O estado é o que o campo mostra (o texto digitado o atualiza). Ele diz se há uma
                // linha do campo para trocar ou se a pessoa está escrevendo uma nova.
                const novo = { ...cabecalho, ...m };
                const antes = t.value;
                t.value = mudarCampo(antes, props.orgao, "area" in m ? "area" : "processo", novo, cabecalho);
                setCabecalho(novo);
                // Minuta formatada: troca só o cabeçalho na formatação, o resto fica igual (I2).
                const f = formatacao.resposta;
                if (f && mesmoTexto(textoDe(f), antes)) {
                  const trocado = trocarTopo(f, ROTULOS_TOPO, separarCabecalho(t.value).linhas);
                  setFormatacao((x) => ({ ...x, resposta: trocado && mesmoTexto(textoDe(trocado), t.value) ? trocado : null }));
                }
              }}
            />
            <div className="block">
              <span className="mb-1 flex items-center justify-between gap-2 text-xs text-apagado">
                Ofício de resposta
                <BotaoFolha aoAbrir={() => abrirFolha("resposta")} />
              </span>
              <textarea
                ref={textoResposta}
                name="texto"
                rows={10}
                maxLength={100000}
                defaultValue={base.resposta?.texto ?? props.respostaPadrao}
                onInput={(e) => setCabecalho(lerCabecalho(e.currentTarget.value, props.orgao))}
                aria-label="Texto do ofício de resposta"
                className={estiloCampo}
              />
            </div>
            <AvisoMinuta minuta={base.resposta} />
            {props.pendencias.length > 0 && (
              <div className="space-y-2 rounded-lg bg-alerta-suave px-3 py-3 text-sm text-alerta" data-testid="pendencias">
                <p className="font-medium">Ainda há pendências. Responder agora as encerra:</p>
                <ul className="list-disc pl-5">
                  {props.pendencias.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <label className="block text-tinta">
                  <span className="mb-1 block text-xs text-apagado">
                    Justificativa da conclusão excepcional (vai para os autos como despacho; as pendências ficam no andamento)
                  </span>
                  <textarea name="justificativa" rows={3} maxLength={5000} aria-label="Justificativa da conclusão excepcional" className={estiloCampo} />
                </label>
              </div>
            )}
            <p className="text-xs text-apagado">
              O Liame registra a resposta, numera o ofício e conclui o processo. O envio ao órgão continua pelo canal oficial da
              entidade: nada sai do Liame automaticamente.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={estiloBotao} disabled={pendente}>
                {pendenteR ? "Registrando…" : "Registrar resposta e concluir"}
              </button>
              <button type="submit" data-minuta="salvar" className={estiloBotaoSecundario} disabled={pendente}>
                Salvar minuta
              </button>
              {base.resposta && (
                <button type="submit" data-minuta="excluir" className={estiloBotaoSecundario} disabled={pendente}>
                  Excluir minuta
                </button>
              )}
            </div>
          </Travado>
        </form>
      )}
      {naFolha && (
        <EditorDocumento
          titulo={naFolha.qual === "despacho" ? "Despacho" : "Ofício de resposta"}
          timbre={props.timbre}
          inicial={naFolha.inicial}
          dados={props.dadosDocumento}
          aoSalvar={salvarNaFolha(naFolha.qual)}
          aoFechar={() => setNaFolha(null)}
        />
      )}
    </div>
  );
}

function BotaoFolha({ aoAbrir }: { aoAbrir: () => void }) {
  return (
    <button type="button" onClick={aoAbrir} className="rounded-md px-2 py-1 text-xs font-semibold text-marca hover:bg-marca-suave">
      Escrever na folha (com formatação)
    </button>
  );
}

/**
 * Ofício ao ente (Pacote Cliente, item 1.11): área destinatária do órgão e processo do ente, os
 * dois opcionais. Vão para o topo do texto do ofício (o que se vê é o que fica registrado).
 */
function CamposOficio({ valor: c, aoMudar }: { valor: CabecalhoOficio; aoMudar: (m: Partial<CabecalhoOficio>) => void }) {
  // Enter num destes campos não envia o formulário (o primeiro botão registra e conclui): B1.
  const semEnviar = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.preventDefault();
  };
  const mudar = aoMudar;
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-testid="campos-oficio">
      <label className="block">
        <span className="mb-1 block text-xs text-apagado">Área destinatária no órgão (opcional)</span>
        <input value={c.area} onChange={(e) => mudar({ area: e.target.value })} onKeyDown={semEnviar} maxLength={200} placeholder="Ex.: COFIN · Coordenação Financeira" className={estiloCampo} />
      </label>
      <fieldset>
        <legend className="mb-1 block text-xs text-apagado">Processo no órgão (opcional)</legend>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="inline-flex items-center gap-1.5">
            <input type="radio" name="destino_processo" checked={c.destino === "existente"} onChange={() => mudar({ destino: "existente" })} onKeyDown={semEnviar} /> Incluir no processo nº
          </label>
          <input
            value={c.numero}
            onChange={(e) => mudar({ numero: e.target.value, destino: "existente" })}
            onKeyDown={semEnviar}
            maxLength={80}
            aria-label="Número do processo no órgão"
            className={`${estiloCampo} w-40`}
          />
          <label className="inline-flex items-center gap-1.5">
            <input type="radio" name="destino_processo" checked={c.destino === "novo"} onChange={() => mudar({ destino: "novo", numero: "" })} onKeyDown={semEnviar} /> Novo processo
          </label>
        </div>
      </fieldset>
    </div>
  );
}

/** Mesmo texto, sem contar as quebras de linha do navegador (\r\n) e os espaços das pontas. */
function mesmoTexto(a: string, b: string) {
  return a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();
}
