"use client";

import type { Node as NoProsemirror } from "@tiptap/pm/model";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { DocumentoLido } from "@/components/documento-lido";
import { type ConteudoDocumento, EXTENSOES, pendentesDepois, textoDe } from "@/lib/documento-formatado";
import { ROTULO_SITUACAO, type SituacaoMinuta } from "@/lib/situacao-minuta";

// Editor de documentos em tela cheia (docs/PLANO-documentos.md, protótipo aprovado em 27/12/2026):
// Para e Assunto na própria folha, numeração 1. / 1.1. / a) com Tab e Shift+Tab, tabela com
// pergunta, alinhamento, desfazer e refazer, salvamento automático, "Salvar e sair", consultar o
// processo ao lado e assinar. Botão de recurso que ainda não existe não aparece.

export type TipoMinuta = "despacho" | "oficio" | "oficio_resposta";
export type Timbre = { entidade: string; unidade: string | null; area: string };
export type DadosMinuta = { assunto: string; paraSetor: string | null; paraAreas: string[] };
export type EstadoMinuta = { id: string | null; versao: number | null; situacao: SituacaoMinuta };
export type ResultadoSalvar = { ok: true; id: string; versao: number } | { ok: false; mensagem: string; incerto?: boolean };
export type Opcao = { id: string; rotulo: string; grupo?: string };
export type Pessoa = { perfil_id: string; nome: string; caminho: string; mesma_area: boolean };
export type DocumentoConsulta = { id: string; titulo: string; numero: number };
type Resposta = { ok: boolean; mensagem?: string };

const ESCALAS = ["75", "90", "100", "110", "125"] as const;
export const ROTULO_TIPO: Record<TipoMinuta, string> = { despacho: "Despacho", oficio: "Ofício", oficio_resposta: "Ofício de resposta" };

/** Folha em branco: já começa no item 1. */
export const FOLHA_EM_BRANCO: ConteudoDocumento = {
  type: "doc",
  content: [{ type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] }],
};

export function EditorMinuta(props: {
  tipo: TipoMinuta;
  estado: EstadoMinuta;
  inicial: ConteudoDocumento;
  dados: DadosMinuta;
  /** Versão do modelo usada (vai junto na primeira gravação). */
  modeloVersao?: string | null;
  timbre: Timbre;
  numeroProcesso: string;
  setores: Opcao[];
  areas: Opcao[];
  pessoas: Pessoa[];
  perfilId: string;
  assinaturas: { nome: string; assinada_em: string | null }[];
  documentos: DocumentoConsulta[];
  aoSalvar: (conteudo: ConteudoDocumento, dados: DadosMinuta, estado: EstadoMinuta, operacao: string, pendentes: string[], modelo: string | null) => Promise<ResultadoSalvar>;
  aoConsultar: (documentoId: string) => Promise<{ ok: true; texto: string; conteudo: unknown } | { ok: false; mensagem: string }>;
  aoAssinar: (estado: EstadoMinuta, senha: string) => Promise<Resposta & { situacao?: SituacaoMinuta; versao?: number }>;
  aoPedir: (estado: EstadoMinuta, perfis: string[]) => Promise<Resposta>;
  aoCancelarAssinatura: (estado: EstadoMinuta) => Promise<Resposta & { versao?: number }>;
  aoEnviar: (estado: EstadoMinuta, manterAberto: boolean) => Promise<Resposta>;
  aoFechar: (mensagem?: string) => void;
}) {
  const [estado, setEstado] = useState<EstadoMinuta>(props.estado);
  const [dados, setDados] = useState<DadosMinuta>(props.dados);
  const [dadosSalvos, setDadosSalvos] = useState<DadosMinuta>(props.dados);
  const [salvo, setSalvo] = useState<NoProsemirror | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro" | "salvando"; texto: string } | null>(null);
  const [salvoEm, setSalvoEm] = useState<Date | null>(null);
  const [escala, setEscala] = useState<(typeof ESCALAS)[number]>("100");
  const [consulta, setConsulta] = useState(false);
  const [tabela, setTabela] = useState(false);
  const [assinar, setAssinar] = useState(false);
  const [manterAberto, setManterAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const pendentes = useRef<string[]>([]);
  const modelo = useRef<string | null>(props.modeloVersao ?? null);
  const janela = useRef<HTMLDivElement>(null);
  // I6 e I2 das reauditorias: id, versão e situação mais recentes, lidos na hora. Toda gravação usa
  // esta referência (e não o estado da renderização em que começou): Salvar e sair durante o primeiro
  // salvamento automático grava na minuta que ele criou, sem duplicar nem recusar por versão antiga.
  const atual = useRef<EstadoMinuta>(props.estado);
  const mudarEstado = (f: (e: EstadoMinuta) => EstadoMinuta) => {
    atual.current = f(atual.current);
    setEstado(atual.current);
  };
  const gravado = useRef<{ doc: NoProsemirror | null; dados: DadosMinuta }>({ doc: null, dados: props.dados });
  const emCurso = useRef<Promise<boolean> | null>(null);
  const editavel = estado.situacao === "minuta";

  const editor = useEditor({
    extensions: EXTENSOES,
    content: props.inicial,
    immediatelyRender: false,
    autofocus: "end",
    editable: editavel,
    onCreate: ({ editor: e }) => {
      setSalvo(e.state.doc);
      gravado.current = { ...gravado.current, doc: e.state.doc };
    },
    editorProps: {
      attributes: { class: "texto-liame min-h-[45vh] outline-none", "aria-label": `Texto: ${ROTULO_TIPO[props.tipo]}`, role: "textbox", "aria-multiline": "true" },
    },
  });
  useEffect(() => {
    editor?.setEditable(editavel);
  }, [editor, editavel]);
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      doc: e?.state.doc ?? null,
      negrito: e?.isActive("bold") ?? false,
      italico: e?.isActive("italic") ?? false,
      sublinhado: e?.isActive("underline") ?? false,
      numerada: e?.isActive("orderedList") ? String(e.getAttributes("orderedList").type ?? "1") : null,
      marcadores: e?.isActive("bulletList") ?? false,
      tabela: e?.isActive("table") ?? false,
      secao: e?.isActive("heading", { level: 2 }) ?? false,
      alinhamento: (["left", "center", "right", "justify"] as const).find((a) => e?.isActive({ textAlign: a })) ?? "left",
      podeDesfazer: e?.can().undo() ?? false,
      podeRefazer: e?.can().redo() ?? false,
    }),
  });
  const doc = st?.doc ?? null;
  const mesmoDados = (a: DadosMinuta, b: DadosMinuta) =>
    a.assunto.trim() === b.assunto.trim() && a.paraSetor === b.paraSetor && [...a.paraAreas].sort().join() === [...b.paraAreas].sort().join();
  const alterado = editavel && ((!!doc && !!salvo && !doc.eq(salvo)) || !mesmoDados(dados, dadosSalvos));
  const conteudoAtual = useMemo(() => (doc ? (doc.toJSON() as ConteudoDocumento) : props.inicial), [doc, props.inicial]);
  const palavras = useMemo(() => (textoDe(conteudoAtual).match(/[\p{L}\p{N}]+/gu) ?? []).length, [conteudoAtual]);

  const salvar = async (): Promise<boolean> => {
    if (!editor || !editavel) return true;
    if (emCurso.current) return false;
    const p = gravar();
    emCurso.current = p;
    try {
      return await p;
    } finally {
      emCurso.current = null;
    }
  };
  const gravar = async (): Promise<boolean> => {
    if (!editor) return false;
    const json = editor.getJSON();
    const instantaneo = editor.state.doc;
    const dadosAgora = dados;
    if (textoDe(json).length < 3) {
      setAviso({ tipo: "erro", texto: "Escreva o texto antes de salvar." });
      return false;
    }
    setAviso({ tipo: "salvando", texto: "Salvando…" });
    const operacao = crypto.randomUUID();
    let r: ResultadoSalvar;
    try {
      r = await props.aoSalvar(json, dadosAgora, atual.current, operacao, pendentes.current, modelo.current);
    } catch {
      r = { ok: false, mensagem: "Não foi possível salvar agora.", incerto: true };
    }
    pendentes.current = pendentesDepois(pendentes.current, operacao, r);
    if (!r.ok) {
      setAviso({ tipo: "erro", texto: `${r.mensagem} O texto continua aqui.` });
      return false;
    }
    mudarEstado((e) => ({ ...e, id: r.id, versao: r.versao }));
    gravado.current = { doc: instantaneo, dados: dadosAgora };
    setSalvo(instantaneo);
    setDadosSalvos(dadosAgora);
    setSalvoEm(new Date());
    setAviso(null);
    return true;
  };

  // Salvamento automático: 2 segundos depois da última mudança, sem perder texto.
  const salvarSozinho = useEffectEvent(() => {
    if (alterado && textoDe(conteudoAtual).length >= 3) void salvar();
  });
  useEffect(() => {
    if (!alterado) return;
    const t = setTimeout(salvarSozinho, 2000);
    return () => clearTimeout(t);
    // salvo: terminou uma gravação e ainda há mudança feita durante ela; agenda de novo.
  }, [alterado, doc, dados, salvo]);

  // Espera o salvamento automático em curso e grava o que ainda faltar; a mensagem e a lista
  // do processo usam o que de fato ficou gravado (I6 da reauditoria).
  const salvarESair = async () => {
    if (emCurso.current) await emCurso.current.catch(() => false);
    const pendente =
      editavel && !!editor && ((!!gravado.current.doc && !editor.state.doc.eq(gravado.current.doc)) || !mesmoDados(dados, gravado.current.dados));
    if (pendente && !(await salvar())) return;
    props.aoFechar(atual.current.id ? undefined : "Nada foi salvo: a folha estava vazia.");
  };

  const tecla = useEffectEvent((e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void salvar();
    } else if (e.key === "Escape" && !assinar && !tabela) {
      void salvarESair();
    } else if (e.key === "Tab" && !e.defaultPrevented && janela.current) {
      // Tab que o texto já usou (descer um nível, pular de célula) não passa por aqui.
      const focaveis = [...janela.current.querySelectorAll<HTMLElement>('button:not([disabled]), select, input, [contenteditable="true"], [tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null,
      );
      const [primeiro, ultimo] = [focaveis[0], focaveis.at(-1)];
      if (!primeiro || !ultimo) return;
      if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    }
  });
  useEffect(() => {
    const origem = document.activeElement as HTMLElement | null;
    document.addEventListener("keydown", tecla);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", tecla);
      document.body.style.overflow = "";
      if (origem?.isConnected) origem.focus();
    };
  }, []);

  const c = () => editor?.chain().focus();
  const lista = (tipo: "1" | "a") => {
    if (!editor) return;
    if (editor.isActive("orderedList")) {
      editor.chain().focus().updateAttributes("orderedList", { type: tipo === "1" ? null : tipo }).run();
      return;
    }
    editor.chain().focus().toggleOrderedList().updateAttributes("orderedList", { type: tipo === "1" ? null : tipo }).run();
  };
  const semNumero = () => {
    if (!editor) return;
    let voltas = 0;
    while ((editor.isActive("orderedList") || editor.isActive("bulletList")) && voltas++ < 10) editor.chain().focus().liftListItem("listItem").run();
  };
  const botao = (ativo: boolean) =>
    `inline-flex min-h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm font-semibold disabled:opacity-40 ${ativo ? "bg-marca-suave text-marca-escura" : "text-tinta-2 hover:bg-linha-2"}`;
  const faltam = [!dados.assunto.trim() && "Assunto", (props.tipo === "despacho" ? !dados.paraAreas.length : !dados.paraSetor) && "Para"].filter(Boolean) as string[];

  const abrirAssinar = async () => {
    if (faltam.length) {
      setAviso({ tipo: "erro", texto: `Antes de assinar, preencha: ${faltam.join(" e ")}.` });
      return;
    }
    if ((alterado || !estado.id) && !(await salvar())) return;
    setAssinar(true);
  };
  const acao = async (fn: () => Promise<Resposta & { situacao?: SituacaoMinuta; versao?: number }>, fechar: boolean) => {
    setOcupado(true);
    try {
      const r = await fn();
      if (!r.ok) {
        setAviso({ tipo: "erro", texto: r.mensagem ?? "Não foi possível concluir." });
        return r;
      }
      if (fechar) props.aoFechar(r.mensagem);
      else {
        if (r.versao) mudarEstado((e) => ({ ...e, versao: r.versao!, situacao: r.situacao ?? e.situacao }));
        setAviso({ tipo: "ok", texto: r.mensagem ?? "Pronto." });
      }
      return r;
    } finally {
      setOcupado(false);
    }
  };

  const titulo = ROTULO_TIPO[props.tipo];
  return (
    <div ref={janela} role="dialog" aria-modal="true" aria-label={`Editor: ${titulo}`} className="fixed inset-0 z-50 flex flex-col bg-papel" data-testid="editor-minuta">
      <header className="flex flex-wrap items-center gap-2 border-b border-linha bg-cartao px-4 py-2.5">
        <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="font-bold">{titulo}</h2>
          <span className="rounded-full bg-alerta-suave px-2.5 py-0.5 text-xs font-bold text-alerta" data-testid="situacao-minuta">
            {ROTULO_SITUACAO[estado.situacao]}
          </span>
          <span className="truncate text-sm text-apagado">
            <span className="font-mono">{props.numeroProcesso}</span>
            {dados.assunto.trim() && ` · ${dados.assunto.trim()}`}
          </span>
        </div>
        <button type="button" className={botao(consulta)} aria-pressed={consulta} onClick={() => setConsulta(!consulta)}>
          Consultar processo
        </button>
        <button type="button" onClick={() => void salvarESair()} disabled={ocupado} className="inline-flex min-h-9 items-center rounded-lg border border-linha bg-cartao px-3.5 text-sm font-semibold hover:bg-linha-2">
          Salvar e sair
        </button>
        {estado.situacao === "minuta" && (
          <button type="button" onClick={() => void abrirAssinar()} disabled={ocupado} className="inline-flex min-h-9 items-center rounded-lg bg-marca px-4 text-sm font-semibold text-sobre-forte hover:bg-marca-escura disabled:opacity-60">
            Assinar
          </button>
        )}
        {estado.situacao === "aguardando_assinatura" && (
          <button type="button" disabled={ocupado} onClick={() => void acao(() => props.aoCancelarAssinatura(estado).then((r) => ({ ...r, situacao: "minuta" as const })), false)} className="inline-flex min-h-9 items-center rounded-lg border border-linha bg-cartao px-3.5 text-sm font-semibold hover:bg-linha-2">
            Cancelar pedido e editar
          </button>
        )}
        {estado.situacao === "assinado" && (
          <>
            <button type="button" disabled={ocupado} onClick={() => void acao(() => props.aoCancelarAssinatura(estado).then((r) => ({ ...r, situacao: "minuta" as const })), false)} className="inline-flex min-h-9 items-center rounded-lg border border-linha bg-cartao px-3.5 text-sm font-semibold hover:bg-linha-2">
              Editar (cancela a assinatura)
            </button>
            {props.tipo === "despacho" && (
              <label className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={manterAberto} onChange={(e) => setManterAberto(e.target.checked)} /> Manter aberto na minha área
              </label>
            )}
            <button type="button" disabled={ocupado} onClick={() => void acao(() => props.aoEnviar(estado, manterAberto), true)} className="inline-flex min-h-9 items-center rounded-lg bg-marca px-4 text-sm font-semibold text-sobre-forte hover:bg-marca-escura disabled:opacity-60">
              {ocupado ? "Enviando…" : "Enviar"}
            </button>
          </>
        )}
      </header>

      {editavel && (
        <div role="toolbar" aria-label="Formatação" onMouseDown={(e) => e.target instanceof HTMLButtonElement && e.preventDefault()} className="flex flex-wrap items-center gap-1 border-b border-linha bg-cartao px-4 py-1.5">
          <button type="button" className={botao(false)} disabled={!st?.podeDesfazer} onClick={() => c()?.undo().run()} title="Desfazer (Ctrl+Z)" aria-label="Desfazer">↶</button>
          <button type="button" className={botao(false)} disabled={!st?.podeRefazer} onClick={() => c()?.redo().run()} title="Refazer (Ctrl+Y)" aria-label="Refazer">↷</button>
          <Divisor />
          <button type="button" className={botao(st?.numerada === "1")} onClick={() => lista("1")} title="Numeração 1.">1.</button>
          <button type="button" className={botao(false)} onClick={() => c()?.sinkListItem("listItem").run()} title="Descer um nível: 1.1. (Tab)">1.1</button>
          <button type="button" className={botao(false)} onClick={() => c()?.liftListItem("listItem").run()} title="Subir um nível (Shift+Tab)" aria-label="Subir um nível">← nível</button>
          <button type="button" className={botao(st?.numerada === "a")} onClick={() => lista("a")} title="Alíneas a)">a)</button>
          <button type="button" className={botao(false)} onClick={semNumero} title="Parágrafo sem número">Sem número</button>
          <Divisor />
          <button type="button" className={botao(!!st?.negrito)} aria-pressed={!!st?.negrito} onClick={() => c()?.toggleBold().run()} title="Negrito (Ctrl+B)"><b>N</b></button>
          <button type="button" className={botao(!!st?.italico)} aria-pressed={!!st?.italico} onClick={() => c()?.toggleItalic().run()} title="Itálico (Ctrl+I)"><i>I</i></button>
          <button type="button" className={botao(!!st?.sublinhado)} aria-pressed={!!st?.sublinhado} onClick={() => c()?.toggleUnderline().run()} title="Sublinhado (Ctrl+U)"><u>S</u></button>
          <button type="button" className={botao(false)} onClick={() => c()?.unsetAllMarks().unsetTextAlign().run()} title="Limpar formatação">Limpar</button>
          <Divisor />
          {(
            [
              ["left", "Alinhar à esquerda", [3, 3, 3]],
              ["center", "Centralizar", [5, 3, 5]],
              ["right", "Alinhar à direita", [7, 3, 7]],
              ["justify", "Justificar", [3, 3, 3]],
            ] as const
          ).map(([a, rotulo, inicio]) => (
            <button key={a} type="button" className={botao(st?.alinhamento === a)} aria-pressed={st?.alinhamento === a} onClick={() => c()?.setTextAlign(a).run()} title={rotulo} aria-label={rotulo}>
              <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M3 5h14" />
                <path d={`M${inicio[0]} 9h${a === "justify" ? 14 : 10}`} />
                <path d="M3 13h14" />
                <path d={`M${inicio[2]} 17h${a === "justify" ? 14 : 10}`} />
              </svg>
            </button>
          ))}
          <Divisor />
          <button type="button" className={botao(!!st?.marcadores)} aria-pressed={!!st?.marcadores} onClick={() => c()?.toggleBulletList().run()} title="Lista com marcadores">• Lista</button>
          <button type="button" className={botao(!!st?.secao)} aria-pressed={!!st?.secao} onClick={() => c()?.toggleHeading({ level: 2 }).run()} title="Título de seção">Seção</button>
          {!st?.tabela ? (
            <button type="button" className={botao(tabela)} aria-expanded={tabela} onClick={() => setTabela(true)}>Tabela</button>
          ) : (
            <span role="group" aria-label="Tabela" className="flex flex-wrap items-center gap-1 rounded-md bg-papel px-1">
              <button type="button" className={botao(false)} onClick={() => c()?.addRowAfter().run()}>+ Linha</button>
              <button type="button" className={botao(false)} onClick={() => c()?.addColumnAfter().run()}>+ Coluna</button>
              <button type="button" className={botao(false)} onClick={() => c()?.deleteRow().run()}>− Linha</button>
              <button type="button" className={botao(false)} onClick={() => c()?.deleteColumn().run()}>− Coluna</button>
              <button type="button" className={`${botao(false)} text-perigo`} onClick={() => c()?.deleteTable().run()}>Excluir tabela</button>
            </span>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-4 py-8">
          <div className="mx-auto max-w-[800px] origin-top" style={{ zoom: Number(escala) / 100 }}>
            <article className="rounded-sm bg-white px-[72px] py-14 text-[#1a1a1a] shadow-[0_1px_4px_#0002]" data-testid="folha">
              <header className="mb-8 border-b border-[#d6d6d6] pb-4 text-center">
                <p className="text-sm font-bold uppercase tracking-wide">{props.timbre.entidade}</p>
                {props.timbre.unidade && <p className="text-sm">{props.timbre.unidade}</p>}
                <p className="text-xs text-[#555]">{props.timbre.area}</p>
              </header>
              <div className="mb-6 grid gap-2 text-[15px]">
                <label className="flex items-center gap-3">
                  <span className="w-20 shrink-0 font-bold">Para:</span>
                  {props.tipo === "despacho" ? (
                    <ParaAreas areas={props.areas} valor={dados.paraAreas} desativado={!editavel} aoMudar={(paraAreas) => setDados((d) => ({ ...d, paraAreas }))} />
                  ) : props.setores.length ? (
                    <select
                      value={dados.paraSetor ?? ""}
                      disabled={!editavel}
                      onChange={(e) => setDados((d) => ({ ...d, paraSetor: e.target.value || null }))}
                      aria-label="Para"
                      className="min-h-9 flex-1 rounded-md border border-[#cfcfcf] bg-white px-2 text-[15px]"
                    >
                      <option value="">Escolha o setor do ente público</option>
                      {[...new Set(props.setores.map((x) => x.grupo ?? ""))].map((g) => (
                        <optgroup key={g} label={g || "Setores"}>
                          {props.setores
                            .filter((x) => (x.grupo ?? "") === g)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.rotulo}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  ) : (
                    <span className="text-sm text-[#8a5a00]" data-testid="sem-ente">
                      A unidade ainda não está ligada a um ente público com organograma. Peça à administração da entidade.
                    </span>
                  )}
                </label>
                <label className="flex items-center gap-3">
                  <span className="w-20 shrink-0 font-bold">Assunto:</span>
                  <input
                    value={dados.assunto}
                    disabled={!editavel}
                    maxLength={200}
                    onChange={(e) => setDados((d) => ({ ...d, assunto: e.target.value }))}
                    aria-label="Assunto"
                    placeholder="Assunto do documento"
                    className="min-h-9 flex-1 rounded-md border border-[#cfcfcf] bg-white px-2 text-[15px]"
                  />
                </label>
              </div>
              <EditorContent editor={editor} />
              {props.assinaturas.length > 0 && (
                <div className="mt-10 space-y-1 border-t border-[#d6d6d6] pt-4 text-sm" data-testid="assinaturas">
                  {props.assinaturas.map((a) => (
                    <p key={a.nome}>
                      {a.assinada_em ? `Assinado por ${a.nome} em ${new Date(a.assinada_em).toLocaleString("pt-BR")}` : `Aguardando a assinatura de ${a.nome}`}
                    </p>
                  ))}
                </div>
              )}
              <footer className="mt-12 border-t border-[#d6d6d6] pt-3 text-center text-xs text-[#555]" data-testid="rodape-folha">
                Processo nº <strong>{props.numeroProcesso}</strong> · {titulo} {ROTULO_SITUACAO[estado.situacao].toLowerCase()}
              </footer>
            </article>
          </div>
        </div>
        {consulta && <Consulta documentos={props.documentos} aoLer={props.aoConsultar} aoFechar={() => setConsulta(false)} />}
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t border-linha bg-cartao px-4 py-2 text-sm text-apagado" data-testid="rodape-editor">
        <span role={aviso?.tipo === "erro" ? "alert" : "status"} className={aviso?.tipo === "erro" ? "text-perigo" : aviso?.tipo === "ok" ? "text-marca" : ""}>
          {aviso?.texto ?? (alterado ? "Mudanças sem salvar" : salvoEm ? `Salvo às ${salvoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : estado.id ? "Salvo" : "Ainda não salvo")}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {palavras} {palavras === 1 ? "palavra" : "palavras"}
        </span>
        <label className="ml-auto flex items-center gap-1.5">
          Tamanho na tela
          <select value={escala} onChange={(e) => setEscala(e.target.value as typeof escala)} className="min-h-8 rounded-md border border-linha bg-cartao px-1.5 text-sm text-tinta">
            {ESCALAS.map((e) => (
              <option key={e} value={e}>
                {e}%
              </option>
            ))}
          </select>
        </label>
      </footer>

      {tabela && (
        <PerguntaTabela
          aoInserir={(linhas, colunas) => {
            setTabela(false);
            c()?.insertTable({ rows: linhas, cols: colunas, withHeaderRow: true }).run();
          }}
          aoCancelar={() => setTabela(false)}
        />
      )}
      {assinar && (
        <QuemAssina
          pessoas={props.pessoas.filter((p) => p.perfil_id !== props.perfilId)}
          ocupado={ocupado}
          aoAssinar={async (senha) => {
            const r = await acao(() => props.aoAssinar(estado, senha), false);
            if (r.ok) setAssinar(false);
          }}
          aoPedir={(perfis) => void acao(() => props.aoPedir(estado, perfis), true)}
          aoVoltar={() => setAssinar(false)}
        />
      )}
    </div>
  );
}

function Divisor() {
  return <span className="mx-1 h-6 w-px bg-linha" aria-hidden="true" />;
}

/** Para do despacho: áreas escolhidas em lista agrupada, mostradas como etiquetas. */
function ParaAreas({ areas, valor, desativado, aoMudar }: { areas: Opcao[]; valor: string[]; desativado: boolean; aoMudar: (v: string[]) => void }) {
  const grupos = [...new Set(areas.map((a) => a.grupo ?? ""))];
  return (
    <span className="flex flex-1 flex-wrap items-center gap-1.5" data-testid="para-areas">
      {valor.map((id) => (
        <span key={id} className="inline-flex items-center gap-1 rounded-full bg-[#e6f2ef] px-2.5 py-0.5 font-mono text-xs">
          {areas.find((a) => a.id === id)?.rotulo ?? "área"}
          {!desativado && (
            <button type="button" aria-label={`Tirar ${areas.find((a) => a.id === id)?.rotulo ?? "área"}`} onClick={() => aoMudar(valor.filter((x) => x !== id))} className="text-[#555] hover:text-black">
              ×
            </button>
          )}
        </span>
      ))}
      {!desativado && (
        <select value="" onChange={(e) => e.target.value && aoMudar([...valor, e.target.value])} aria-label="Para" className="min-h-9 min-w-48 flex-1 rounded-md border border-[#cfcfcf] bg-white px-2 text-[15px]">
          <option value="">{valor.length ? "Adicionar área" : "Escolha a área"}</option>
          {grupos.map((g) => (
            <optgroup key={g} label={g || "Áreas"}>
              {areas
                .filter((a) => (a.grupo ?? "") === g && !valor.includes(a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.rotulo}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      )}
    </span>
  );
}

/** Tabela: pergunta linhas e colunas antes de inserir. */
function PerguntaTabela({ aoInserir, aoCancelar }: { aoInserir: (l: number, c: number) => void; aoCancelar: () => void }) {
  const [linhas, setLinhas] = useState(3);
  const [colunas, setColunas] = useState(3);
  return (
    <div role="dialog" aria-modal="true" aria-label="Inserir tabela" className="fixed inset-0 z-[60] grid place-items-center bg-black/30 p-4">
      <form
        className="w-full max-w-xs space-y-3 rounded-xl bg-cartao p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          aoInserir(Math.min(50, Math.max(1, linhas)), Math.min(10, Math.max(1, colunas)));
        }}
      >
        <p className="font-bold">Inserir tabela</p>
        <label className="flex items-center justify-between gap-3 text-sm">
          Linhas
          <input type="number" min={1} max={50} value={linhas} onChange={(e) => setLinhas(Number(e.target.value))} className="w-20 rounded-md border border-linha px-2 py-1" autoFocus />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          Colunas
          <input type="number" min={1} max={10} value={colunas} onChange={(e) => setColunas(Number(e.target.value))} className="w-20 rounded-md border border-linha px-2 py-1" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={aoCancelar} className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-linha-2">
            Cancelar
          </button>
          <button type="submit" className="rounded-lg bg-marca px-3 py-1.5 text-sm font-semibold text-sobre-forte">
            Inserir
          </button>
        </div>
      </form>
    </div>
  );
}

/** Quem vai assinar? Eu (com a senha), outra pessoa da minha caixa ou um bloco de assinatura. */
function QuemAssina({ pessoas, ocupado, aoAssinar, aoPedir, aoVoltar }: {
  pessoas: Pessoa[];
  ocupado: boolean;
  aoAssinar: (senha: string) => Promise<void>;
  aoPedir: (perfis: string[]) => void;
  aoVoltar: () => void;
}) {
  const [modo, setModo] = useState<"eu" | "colega" | "bloco">("eu");
  const [senha, setSenha] = useState("");
  const [colega, setColega] = useState("");
  const [bloco, setBloco] = useState<string[]>([]);
  const colegas = pessoas.filter((p) => p.mesma_area);
  const opcao = (m: typeof modo, titulo: string, texto: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${modo === m ? "border-marca bg-marca-suave" : "border-linha"}`}>
      <input type="radio" name="quem-assina" checked={modo === m} onChange={() => setModo(m)} className="mt-1" />
      <span>
        <span className="block font-semibold">{titulo}</span>
        <span className="block text-sm text-apagado">{texto}</span>
      </span>
    </label>
  );
  return (
    <div role="dialog" aria-modal="true" aria-label="Quem vai assinar?" className="fixed inset-0 z-[60] grid place-items-center bg-black/30 p-4">
      <form
        className="w-full max-w-lg space-y-3 rounded-xl bg-cartao p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (modo === "eu") void aoAssinar(senha);
          else if (modo === "colega") {
            if (colega) aoPedir([colega]);
          } else if (bloco.length) aoPedir(bloco);
        }}
      >
        <p className="text-lg font-bold">Quem vai assinar?</p>
        {opcao("eu", "Eu assino agora", "Confirme com a sua senha.")}
        {modo === "eu" && (
          <label className="block text-sm">
            <span className="mb-1 block text-apagado">Sua senha</span>
            <input type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required className="w-full rounded-md border border-linha px-2.5 py-2" autoFocus />
          </label>
        )}
        {opcao("colega", "Outra pessoa da minha caixa", "Ela recebe o pedido e assina com a senha dela.")}
        {modo === "colega" && (
          <select value={colega} onChange={(e) => setColega(e.target.value)} aria-label="Pessoa da minha caixa" className="w-full rounded-md border border-linha px-2 py-2 text-sm">
            <option value="">{colegas.length ? "Escolha a pessoa" : "Não há outra pessoa na sua caixa"}</option>
            {colegas.map((p) => (
              <option key={p.perfil_id} value={p.perfil_id}>
                {p.nome}
              </option>
            ))}
          </select>
        )}
        {opcao("bloco", "Colocar no bloco de assinatura", "Várias pessoas; o envio só libera quando todas assinarem.")}
        {modo === "bloco" && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5" data-testid="bloco">
              {bloco.map((id) => {
                const p = pessoas.find((x) => x.perfil_id === id);
                return (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-marca-suave px-2.5 py-0.5 text-sm">
                    {p?.nome}
                    <button type="button" aria-label={`Tirar ${p?.nome}`} onClick={() => setBloco(bloco.filter((x) => x !== id))}>
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
            <select value="" onChange={(e) => e.target.value && setBloco([...bloco, e.target.value].slice(0, 10))} aria-label="Adicionar pessoa" className="w-full rounded-md border border-linha px-2 py-2 text-sm">
              <option value="">Adicionar pessoa</option>
              {pessoas
                .filter((p) => !bloco.includes(p.perfil_id))
                .map((p) => (
                  <option key={p.perfil_id} value={p.perfil_id}>
                    {p.nome} · {p.caminho}
                  </option>
                ))}
            </select>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={aoVoltar} className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-linha-2">
            Voltar ao texto
          </button>
          <button type="submit" disabled={ocupado || (modo === "colega" && !colega) || (modo === "bloco" && !bloco.length)} className="rounded-lg bg-marca px-4 py-2 text-sm font-semibold text-sobre-forte disabled:opacity-60">
            {ocupado ? "Aguarde…" : modo === "eu" ? "Assinar" : modo === "colega" ? "Pedir assinatura" : "Colocar no bloco"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Consultar o processo ao lado da folha: a árvore e o documento escolhido (só ao clicar). */
function Consulta({ documentos, aoLer, aoFechar }: {
  documentos: DocumentoConsulta[];
  aoLer: (id: string) => Promise<{ ok: true; texto: string; conteudo: unknown } | { ok: false; mensagem: string }>;
  aoFechar: () => void;
}) {
  const [aberto, setAberto] = useState<{ id: string; texto: string; conteudo: unknown } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  return (
    <aside className="flex w-[min(420px,45vw)] shrink-0 flex-col border-l border-linha bg-cartao" aria-label="Consultar processo">
      <div className="flex items-center justify-between border-b border-linha px-4 py-2.5">
        <p className="font-bold">Árvore do processo</p>
        <button type="button" onClick={aoFechar} aria-label="Fechar a consulta" className="grid size-8 place-items-center rounded-md text-lg text-apagado hover:bg-linha-2">
          ×
        </button>
      </div>
      <ul className="max-h-[40%] overflow-y-auto border-b border-linha p-2">
        {documentos.length === 0 && <li className="px-2 py-1.5 text-sm text-apagado">Ainda não há documentos no processo.</li>}
        {documentos.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={async () => {
                setLendo(d.id);
                setErro(null);
                const r = await aoLer(d.id);
                setLendo(null);
                if (r.ok) setAberto({ id: d.id, texto: r.texto, conteudo: r.conteudo });
                else setErro(r.mensagem);
              }}
              aria-current={aberto?.id === d.id ? "true" : undefined}
              className="flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-linha-2 aria-[current=true]:bg-marca-suave aria-[current=true]:font-semibold"
            >
              <span className="min-w-0 flex-1">{d.titulo}</span>
              <span className="text-xs text-apagado">{lendo === d.id ? "abrindo…" : `(${d.numero})`}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
        {erro && <p role="alert" className="text-perigo">{erro}</p>}
        {aberto ? <DocumentoLido conteudo={aberto.conteudo as ConteudoDocumento | null} texto={aberto.texto} /> : !erro && <p className="text-apagado">Escolha um documento para ler. Abrir não muda o que você está escrevendo.</p>}
      </div>
    </aside>
  );
}
