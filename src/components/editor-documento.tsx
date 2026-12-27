"use client";

import type { Node as NoProsemirror } from "@tiptap/pm/model";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { DocumentoLido } from "@/components/documento-lido";
import { type ConteudoDocumento, EXTENSOES, pendentesDepois, secoes } from "@/lib/documento-formatado";

// Escala da folha (só a tela, como na Aparência).
const ESCALAS = ["85", "90", "100", "110", "125"] as const;

export type Timbre = { entidade: string; unidade: string | null; area: string };
export type ResultadoSalvar = { ok: true } | { ok: false; mensagem: string; incerto?: boolean };

/**
 * Editor de documentos em tela inteira (Figma etapa 2). A escrita acontece na folha; os dados do
 * documento ficam recolhidos. Salvar grava a mesma minuta e mantém o editor aberto; o × só pede
 * confirmação se houver mudança sem salvar. Se a gravação falhar, o texto continua aqui.
 * O timbre mostra a unidade emissora; data e signatário não são pedidos durante a escrita.
 */
export function EditorDocumento({
  titulo,
  timbre,
  inicial,
  dados,
  aoSalvar,
  aoFechar,
}: {
  titulo: string;
  timbre: Timbre;
  inicial: ConteudoDocumento;
  dados: { rotulo: string; valor: string }[];
  /** operacao: código desta tentativa; pendentes: códigos das tentativas cuja resposta se perdeu. */
  aoSalvar: (conteudo: ConteudoDocumento, operacao: string, pendentes: string[]) => Promise<ResultadoSalvar>;
  aoFechar: () => void;
}) {
  // Documento como está salvo, na estrutura do editor: comparar a estrutura (e não o JSON em
  // texto, cuja ordem de chaves muda no banco) evita "mudanças sem salvar" falsas (I4).
  const [salvo, setSalvo] = useState<NoProsemirror | null>(null);
  const [situacao, setSituacao] = useState<{ tipo: "ok" | "erro" | "salvando"; texto: string } | null>(null);
  const [foco, setFoco] = useState(false);
  const [previa, setPrevia] = useState(false);
  const [dadosAbertos, setDadosAbertos] = useState(false);
  const [escala, setEscala] = useState<(typeof ESCALAS)[number]>("100");
  const [busca, setBusca] = useState("");
  const folha = useRef<HTMLDivElement>(null);
  const janela = useRef<HTMLDivElement>(null);
  // Tentativas cuja resposta se perdeu (conexão caiu): o banco pode ter gravado qualquer uma. Os
  // códigos vão junto na próxima, para o banco reconhecer a própria gravação, mesmo depois de
  // várias quedas, e não acusar alteração de outra pessoa.
  const pendentes = useRef<string[]>([]);

  const editor = useEditor({
    extensions: EXTENSOES,
    content: inicial,
    immediatelyRender: false,
    autofocus: "end",
    onCreate: ({ editor: e }) => setSalvo(e.state.doc),
    editorProps: {
      attributes: {
        class: "texto-liame min-h-[50vh] outline-none",
        "aria-label": `Texto: ${titulo}`,
        role: "textbox",
        "aria-multiline": "true",
      },
    },
  });
  const estado = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      doc: e?.state.doc ?? null,
      negrito: e?.isActive("bold") ?? false,
      italico: e?.isActive("italic") ?? false,
      sublinhado: e?.isActive("underline") ?? false,
      secao: e?.isActive("heading", { level: 2 }) ?? false,
      subsecao: e?.isActive("heading", { level: 3 }) ?? false,
      numerada: e?.isActive("orderedList", { type: null }) || e?.isActive("orderedList", { type: "1" }) || false,
      alineas: e?.isActive("orderedList", { type: "a" }) ?? false,
      incisos: e?.isActive("orderedList", { type: "I" }) ?? false,
      marcadores: e?.isActive("bulletList") ?? false,
      tabela: e?.isActive("table") ?? false,
    }),
  });
  const doc = estado?.doc ?? null;
  const alterado = !!doc && !!salvo && !doc.eq(salvo);
  const conteudoAtual = useMemo(() => (doc ? (doc.toJSON() as ConteudoDocumento) : inicial), [doc, inicial]);
  const sumario = secoes(conteudoAtual).filter((s) => s.texto.toLowerCase().includes(busca.trim().toLowerCase()));

  const fechar = () => {
    if (alterado && !window.confirm("Há mudanças sem salvar. Fechar mesmo assim?")) return;
    aoFechar();
  };
  const salvar = async () => {
    if (!editor || situacao?.tipo === "salvando") return;
    const json = editor.getJSON();
    const instantaneo = editor.state.doc;
    setSituacao({ tipo: "salvando", texto: "Salvando…" });
    let r: ResultadoSalvar;
    const operacao = crypto.randomUUID();
    try {
      r = await aoSalvar(json, operacao, pendentes.current);
    } catch {
      r = { ok: false, mensagem: "Não foi possível salvar agora.", incerto: true };
    }
    // Resultado incerto (a resposta não chegou, ou o servidor perdeu a resposta do banco): esta
    // tentativa pode ter gravado; o código fica pendente para a próxima (conferência, I2).
    pendentes.current = pendentesDepois(pendentes.current, operacao, r);
    if (r.ok) {
      setSalvo(instantaneo);
      setSituacao({ tipo: "ok", texto: "Salvo." });
    } else {
      setSituacao({ tipo: "erro", texto: `${r.mensagem} O texto continua aqui: tente salvar de novo.` });
    }
  };

  // Atalhos: Ctrl/Cmd+S salva; Esc fecha (com a mesma confirmação do ×).
  const tecla = useEffectEvent((e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void salvar();
    } else if (e.key === "Escape") {
      fechar();
    } else if (e.key === "Tab" && !e.defaultPrevented && janela.current) {
      // (Tab que o texto já usou, como pular de célula na tabela, não passa por aqui.)
      // O foco do teclado fica dentro do editor enquanto ele está aberto (S2).
      const focaveis = [...janela.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select, input, summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null);
      const [primeiro, ultimo] = [focaveis[0], focaveis[focaveis.length - 1]];
      if (!primeiro || !ultimo) return;
      if (!janela.current.contains(document.activeElement)) {
        e.preventDefault();
        primeiro.focus();
      } else if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    }
  });
  useEffect(() => {
    // Ao fechar, o foco volta para o botão que abriu o editor (S2).
    const origem = document.activeElement as HTMLElement | null;
    document.addEventListener("keydown", tecla);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", tecla);
      document.body.style.overflow = "";
      if (origem?.isConnected) origem.focus();
    };
  }, []);

  const irPara = (indice: number) => {
    const alvo = folha.current?.querySelectorAll(".texto-liame > *")[indice] as HTMLElement | undefined;
    alvo?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const botao = (ativo: boolean) =>
    `inline-flex min-h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm font-semibold ${ativo ? "bg-marca-suave text-marca-escura" : "text-tinta-2 hover:bg-linha-2"}`;
  const c = editor?.chain().focus();

  return (
    <div ref={janela} role="dialog" aria-modal="true" aria-label={`Editor: ${titulo}`} className="fixed inset-0 z-50 flex flex-col bg-papel">
      <header className="flex flex-wrap items-center gap-2 border-b border-linha bg-cartao px-4 py-2.5">
        <h2 className="mr-auto font-bold">{titulo}</h2>
        {situacao && (
          <p role={situacao.tipo === "erro" ? "alert" : "status"} className={`text-sm ${situacao.tipo === "erro" ? "text-perigo" : "text-apagado"}`}>
            {situacao.texto}
          </p>
        )}
        {alterado && situacao?.tipo !== "salvando" && <span className="text-xs text-apagado">Mudanças sem salvar</span>}
        <label className="flex items-center gap-1.5 text-sm text-apagado">
          Escala
          <select value={escala} onChange={(e) => setEscala(e.target.value as typeof escala)} className="min-h-9 rounded-md border border-linha bg-cartao px-1.5 text-sm text-tinta">
            {ESCALAS.map((e) => (
              <option key={e} value={e}>
                {e}%
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={botao(foco)} aria-pressed={foco} onClick={() => setFoco(!foco)}>
          Focar no texto
        </button>
        <button type="button" className={botao(previa)} aria-pressed={previa} onClick={() => setPrevia(!previa)}>
          Prévia do documento
        </button>
        <button
          type="button"
          onClick={() => void salvar()}
          disabled={!editor || situacao?.tipo === "salvando"}
          className="inline-flex min-h-9 items-center rounded-lg bg-marca px-4 text-sm font-semibold text-sobre-forte hover:bg-marca-escura disabled:opacity-60"
        >
          {situacao?.tipo === "salvando" ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" onClick={fechar} aria-label="Fechar o editor" className="grid size-9 place-items-center rounded-md text-xl text-apagado hover:bg-linha-2">
          ×
        </button>
      </header>

      {!previa && (
        <div
          role="toolbar"
          aria-label="Formatação"
          // Clicar num botão da barra não tira o cursor do texto.
          onMouseDown={(e) => e.preventDefault()}
          className="flex flex-wrap items-center gap-1 border-b border-linha bg-cartao px-4 py-1.5">
          <button type="button" className={botao(!!estado?.negrito)} aria-pressed={!!estado?.negrito} onClick={() => c?.toggleBold().run()} title="Negrito (Ctrl+B)">
            <b>N</b>
          </button>
          <button type="button" className={botao(!!estado?.italico)} aria-pressed={!!estado?.italico} onClick={() => c?.toggleItalic().run()} title="Itálico (Ctrl+I)">
            <i>I</i>
          </button>
          <button type="button" className={botao(!!estado?.sublinhado)} aria-pressed={!!estado?.sublinhado} onClick={() => c?.toggleUnderline().run()} title="Sublinhado (Ctrl+U)">
            <u>S</u>
          </button>
          <span className="mx-1 h-6 w-px bg-linha" aria-hidden="true" />
          <button type="button" className={botao(!!estado?.secao)} aria-pressed={!!estado?.secao} onClick={() => c?.toggleHeading({ level: 2 }).run()}>
            Seção
          </button>
          <button type="button" className={botao(!!estado?.subsecao)} aria-pressed={!!estado?.subsecao} onClick={() => c?.toggleHeading({ level: 3 }).run()}>
            Subseção
          </button>
          <span className="mx-1 h-6 w-px bg-linha" aria-hidden="true" />
          <button type="button" className={botao(!!estado?.numerada)} aria-pressed={!!estado?.numerada} onClick={() => lista(editor, "1")}>
            1. Numeração
          </button>
          <button type="button" className={botao(!!estado?.alineas)} aria-pressed={!!estado?.alineas} onClick={() => lista(editor, "a")}>
            a) Alíneas
          </button>
          <button type="button" className={botao(!!estado?.incisos)} aria-pressed={!!estado?.incisos} onClick={() => lista(editor, "I")}>
            I – Incisos
          </button>
          <button type="button" className={botao(!!estado?.marcadores)} aria-pressed={!!estado?.marcadores} onClick={() => c?.toggleBulletList().run()}>
            • Marcadores
          </button>
          <button type="button" className={botao(false)} onClick={() => c?.sinkListItem("listItem").run()} title="Transformar em subitem">
            Subitem →
          </button>
          <button type="button" className={botao(false)} onClick={() => c?.liftListItem("listItem").run()} title="Voltar um nível">
            ← Nível acima
          </button>
          <span className="mx-1 h-6 w-px bg-linha" aria-hidden="true" />
          {!estado?.tabela ? (
            <button type="button" className={botao(false)} onClick={() => c?.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
              Inserir tabela
            </button>
          ) : (
            // Os comandos de tabela só aparecem dentro de uma célula (decisão do Figma).
            <span role="group" aria-label="Tabela" className="flex flex-wrap items-center gap-1">
              <button type="button" className={botao(false)} onClick={() => c?.addRowAfter().run()}>+ Linha</button>
              <button type="button" className={botao(false)} onClick={() => c?.addColumnAfter().run()}>+ Coluna</button>
              <button type="button" className={botao(false)} onClick={() => c?.deleteRow().run()}>− Linha</button>
              <button type="button" className={botao(false)} onClick={() => c?.deleteColumn().run()}>− Coluna</button>
              <button type="button" className={`${botao(false)} text-perigo`} onClick={() => c?.deleteTable().run()}>Excluir tabela</button>
            </span>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {!foco && (
          <aside className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-linha bg-cartao p-4 lg:flex" aria-label="Sumário e dados do documento">
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-apagado">Sumário</p>
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar seção"
                aria-label="Buscar seção"
                className="mb-2 min-h-9 w-full rounded-md border border-linha bg-cartao px-2.5 text-sm"
              />
              {sumario.length ? (
                <ul className="space-y-0.5">
                  {sumario.map((s) => (
                    <li key={s.indice}>
                      <button type="button" onClick={() => irPara(s.indice)} className={`w-full rounded px-2 py-1 text-left text-sm hover:bg-linha-2 ${s.nivel === 3 ? "pl-5 text-apagado" : "font-medium"}`}>
                        {s.texto}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-apagado">{busca ? "Nenhuma seção com esse nome." : "Use Seção e Subseção para montar o sumário."}</p>
              )}
            </div>
            <details open={dadosAbertos} onToggle={(e) => setDadosAbertos(e.currentTarget.open)}>
              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-apagado">Dados do documento</summary>
              <dl className="mt-2 space-y-1.5 text-sm">
                {dados.map((d) => (
                  <div key={d.rotulo}>
                    <dt className="text-xs text-apagado">{d.rotulo}</dt>
                    <dd>{d.valor}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </aside>
        )}
        <div className="min-w-0 flex-1 overflow-y-auto px-4 py-8">
          <div ref={folha} className="mx-auto max-w-[800px] origin-top" style={{ zoom: Number(escala) / 100 }}>
            <article className="rounded-sm bg-white px-[72px] py-16 text-[#1a1a1a] shadow-[0_1px_4px_#0002]" data-testid="folha">
              <header className="mb-10 border-b border-[#d6d6d6] pb-4 text-center">
                <p className="text-sm font-bold uppercase tracking-wide">{timbre.entidade}</p>
                {timbre.unidade && <p className="text-sm">{timbre.unidade}</p>}
                <p className="text-xs text-[#555]">{timbre.area}</p>
              </header>
              {previa ? <DocumentoLido conteudo={conteudoAtual} texto="" /> : <EditorContent editor={editor} />}
            </article>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Lista numerada no formato pedido (1., a), I –); na mesma lista, troca só o formato. */
function lista(editor: ReturnType<typeof useEditor> | null, tipo: "1" | "a" | "I") {
  if (!editor) return;
  const atual = editor.getAttributes("orderedList").type ?? "1";
  if (editor.isActive("orderedList")) {
    if (String(atual) === tipo) editor.chain().focus().toggleOrderedList().run();
    else editor.chain().focus().updateAttributes("orderedList", { type: tipo }).run();
    return;
  }
  editor.chain().focus().toggleOrderedList().updateAttributes("orderedList", { type: tipo }).run();
}
