"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  type DocumentoConsulta,
  EditorMinuta,
  FOLHA_EM_BRANCO,
  type Opcao,
  type Pessoa,
  ROTULO_TIPO,
  type Timbre,
  type TipoMinuta,
} from "@/components/editor-minuta";
import { type ConteudoDocumento, conteudoDeTexto, conteudoValido } from "@/lib/documento-formatado";
import { formatarDataHora } from "@/lib/formato";
import { importarWord } from "@/lib/importar-word";
import type { RascunhoItem } from "@/lib/processos";
import { ROTULO_SITUACAO } from "@/lib/situacao-minuta";
import { EVENTO_INCLUIR } from "./acoes";
import {
  assinarMinuta,
  atualizarProcesso,
  cancelarAssinatura,
  enviarMinuta,
  excluirMinuta,
  lerParaConsulta,
  pedirAssinaturas,
  salvarMinuta,
} from "./documentos-actions";
import { aplicarModelo } from "./ferramentas-actions";
type OpcaoModelo = { id: string; nome: string; institucional: boolean };

type Aberto = {
  tipo: TipoMinuta;
  minuta: RascunhoItem | null;
  inicial: ConteudoDocumento;
  modeloVersao: string | null;
};

/**
 * Documentos do processo (docs/PLANO-documentos.md): "Incluir documento" (Ofício ou Despacho; folha
 * em branco ou modelo da área), as minutas da área com a situação (minuta, aguardando assinatura,
 * assinado) e o editor em tela cheia. Várias minutas convivem no mesmo processo.
 */
export function DocumentosDoProcesso(props: {
  processoId: string;
  perfilId: string;
  numeroProcesso: string;
  timbre: Timbre;
  minutas: RascunhoItem[];
  podeIncluir: boolean;
  setores: Opcao[];
  /** A lista de setores do ente ou de quem pode assinar não carregou (diferente de lista vazia). */
  falhaListas?: boolean;
  areas: Opcao[];
  pessoas: Pessoa[];
  documentos: DocumentoConsulta[];
  modelos: { despacho: OpcaoModelo[]; oficio: OpcaoModelo[] };
}) {
  const [escolha, setEscolha] = useState(false);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const router = useRouter();
  useEffect(() => {
    const abrir = () => {
      setAviso(null);
      setEscolha(true);
    };
    window.addEventListener(EVENTO_INCLUIR, abrir);
    return () => window.removeEventListener(EVENTO_INCLUIR, abrir);
  }, []);

  const abrirMinuta = (m: RascunhoItem) =>
    setAberto({
      tipo: m.tipo,
      minuta: m,
      inicial: m.conteudo && conteudoValido(m.conteudo) ? m.conteudo : conteudoDeTexto(m.texto),
      modeloVersao: null,
    });

  const ofLinha = (m: RascunhoItem) => (m.tipo === "despacho" ? (m.para_areas ?? []).map((id) => props.areas.find((a) => a.id === id)?.rotulo ?? "área").join(", ") : m.para_setor);

  return (
    <>
      {aviso && (
        <p role={aviso.ok ? "status" : "alert"} className={`mb-3 text-sm ${aviso.ok ? "text-marca" : "text-perigo"}`} data-testid="aviso-documentos">
          {aviso.texto}
        </p>
      )}
      {props.falhaListas && (
        <p role="alert" className="mb-3 text-sm text-perigo" data-testid="falha-listas">
          Não foi possível carregar a lista de setores do ente ou de quem pode assinar. Recarregue a página.
        </p>
      )}
      {props.minutas.length > 0 && (
        <section className="mb-4 rounded-xl border border-linha bg-cartao" aria-label="Documentos em elaboração" data-testid="minutas">
          <p className="border-b border-linha px-4 py-2.5 text-sm font-bold">Documentos em elaboração na sua área</p>
          <ul className="divide-y divide-linha">
            {props.minutas.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm" data-testid="minuta" data-tipo={m.tipo}>
                <span className="font-semibold">{ROTULO_TIPO[m.tipo]}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${m.situacao === "assinado" ? "bg-marca-suave text-marca-escura" : "bg-alerta-suave text-alerta"}`}>
                  {ROTULO_SITUACAO[m.situacao]}
                </span>
                <span className="min-w-0 flex-1 truncate text-apagado">
                  {[m.assunto, ofLinha(m) && `Para: ${ofLinha(m)}`].filter(Boolean).join(" · ") || "Sem assunto"}
                </span>
                <span className="text-xs text-apagado">
                  {m.autor_nome} · {formatarDataHora(m.atualizado_em)}
                </span>
                {props.podeIncluir && (
                  <button type="button" onClick={() => abrirMinuta(m)} className="rounded-md px-2 py-1 font-semibold text-marca hover:bg-marca-suave">
                    {m.situacao === "minuta" ? "Continuar editando" : m.situacao === "assinado" ? "Abrir para enviar" : "Abrir"}
                  </button>
                )}
                {props.podeIncluir && m.situacao === "minuta" && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm("Excluir esta minuta? O texto não fica guardado.")) return;
                      const r = await excluirMinuta({ perfil_id: props.perfilId, rascunho_id: m.id, versao: m.versao });
                      setAviso({ ok: r.ok, texto: r.mensagem ?? "" });
                    }}
                    className="rounded-md px-2 py-1 text-apagado hover:bg-linha-2"
                  >
                    Excluir
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {escolha && (
        <EscolherDocumento
          modelos={props.modelos}
          aoCancelar={() => setEscolha(false)}
          aoEscolher={async (tipo, modelo, arquivo) => {
            if (arquivo) {
              const r = await importarWord(arquivo);
              if (!r.ok) return r.mensagem;
              setEscolha(false);
              setAberto({ tipo, minuta: null, inicial: r.conteudo, modeloVersao: null });
              return null;
            }
            if (!modelo) {
              setEscolha(false);
              setAberto({ tipo, minuta: null, inicial: FOLHA_EM_BRANCO, modeloVersao: null });
              return null;
            }
            const r = await aplicarModelo(props.perfilId, props.processoId, modelo);
            if (!r.ok) return r.mensagem;
            setEscolha(false);
            setAberto({ tipo, minuta: null, inicial: conteudoDeTexto(r.texto), modeloVersao: r.versaoId });
            return null;
          }}
        />
      )}

      {aberto && (
        <EditorMinuta
          key={aberto.minuta?.id ?? "nova"}
          tipo={aberto.tipo}
          estado={{ id: aberto.minuta?.id ?? null, versao: aberto.minuta?.versao ?? null, situacao: aberto.minuta?.situacao ?? "minuta" }}
          inicial={aberto.inicial}
          dados={{ assunto: aberto.minuta?.assunto ?? "", paraSetor: aberto.minuta?.para_setor_id ?? null, paraAreas: aberto.minuta?.para_areas ?? [] }}
          modeloVersao={aberto.modeloVersao}
          timbre={props.timbre}
          numeroProcesso={props.numeroProcesso}
          setores={props.setores}
          areas={props.areas}
          pessoas={props.pessoas}
          perfilId={props.perfilId}
          assinaturas={(aberto.minuta?.assinaturas ?? []).map((a) => ({ nome: a.nome, assinada_em: a.assinada_em }))}
          documentos={props.documentos}
          aoSalvar={(conteudo, dados, estado, operacao, pendentes, modelo) =>
            salvarMinuta({
              perfil_id: props.perfilId,
              processo_id: props.processoId,
              tipo: aberto.tipo,
              rascunho_id: estado.id,
              versao: estado.versao,
              conteudo: JSON.stringify(conteudo),
              operacao,
              pendentes,
              assunto: dados.assunto,
              para_setor: dados.paraSetor,
              para_areas: dados.paraAreas,
              modelo_versao: estado.id ? null : modelo,
            })
          }
          aoConsultar={(documentoId) => lerParaConsulta({ perfil_id: props.perfilId, processo_id: props.processoId, documento_id: documentoId })}
          aoAssinar={async (estado, senha) => {
            if (!estado.id || !estado.versao) return { ok: false, mensagem: "Salve o documento antes de assinar." };
            return assinarMinuta({ perfil_id: props.perfilId, rascunho_id: estado.id, versao: estado.versao, senha });
          }}
          aoPedir={async (estado, perfis) => {
            if (!estado.id || !estado.versao) return { ok: false, mensagem: "Salve o documento antes de pedir a assinatura." };
            return pedirAssinaturas({ perfil_id: props.perfilId, rascunho_id: estado.id, versao: estado.versao, perfis });
          }}
          aoCancelarAssinatura={async (estado) => {
            if (!estado.id || !estado.versao) return { ok: false, mensagem: "Pedido inválido." };
            return cancelarAssinatura({ perfil_id: props.perfilId, rascunho_id: estado.id, versao: estado.versao });
          }}
          aoEnviar={async (estado, manterAberto) => {
            if (!estado.id || !estado.versao) return { ok: false, mensagem: "Pedido inválido." };
            return enviarMinuta({ perfil_id: props.perfilId, rascunho_id: estado.id, versao: estado.versao, manter_aberto: manterAberto });
          }}
          aoFechar={(mensagem) => {
            setAberto(null);
            if (mensagem) setAviso({ ok: true, texto: mensagem });
            // I6 da reauditoria: depois da última gravação, um pedido novo da página (o mais recente
            // vence), para a lista não ficar com a resposta de um salvamento automático anterior.
            void atualizarProcesso().finally(() => router.refresh());
          }}
        />
      )}
    </>
  );
}

/** Incluir documento: o tipo e por onde começar (folha em branco já no item 1, ou modelo da área). */
function EscolherDocumento({ modelos, aoCancelar, aoEscolher }: {
  modelos: { despacho: OpcaoModelo[]; oficio: OpcaoModelo[] };
  aoCancelar: () => void;
  aoEscolher: (tipo: TipoMinuta, modelo: string | null, arquivo: File | null) => Promise<string | null>;
}) {
  const [tipo, setTipo] = useState<TipoMinuta>("oficio");
  const [modelo, setModelo] = useState("");
  const [inicio, setInicio] = useState<"branco" | "modelo" | "word">("branco");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const lista = tipo === "despacho" ? modelos.despacho : modelos.oficio;
  const cartao = (ativo: boolean) => `flex cursor-pointer gap-3 rounded-lg border p-3 ${ativo ? "border-marca bg-marca-suave" : "border-linha"}`;
  return (
    <div role="dialog" aria-modal="true" aria-label="Incluir documento" className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4">
      <form
        className="w-full max-w-lg space-y-4 rounded-xl bg-cartao p-5 shadow-xl"
        onKeyDown={(e) => e.key === "Escape" && aoCancelar()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (inicio === "modelo" && !modelo) return setErro("Escolha o modelo.");
          if (inicio === "word" && !arquivo) return setErro("Escolha o arquivo do Word.");
          setAbrindo(true);
          setErro(await aoEscolher(tipo, inicio === "modelo" ? modelo : null, inicio === "word" ? arquivo : null));
          setAbrindo(false);
        }}
      >
        <p className="text-lg font-bold">Incluir documento</p>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-1.5 text-sm text-apagado">Tipo</legend>
          {(
            [
              ["oficio", "Ofício", "Para o ente público."],
              ["despacho", "Despacho", "Para áreas da entidade."],
            ] as const
          ).map(([t, nome, texto]) => (
            <label key={t} className={cartao(tipo === t)}>
              <input
                type="radio"
                name="tipo-documento"
                checked={tipo === t}
                onChange={() => {
                  setTipo(t);
                  setModelo("");
                  if (inicio === "modelo") setInicio("branco");
                }}
                className="mt-1"
                autoFocus={t === "oficio"}
              />
              <span>
                <span className="block font-semibold">{nome}</span>
                <span className="block text-sm text-apagado">{texto}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm text-apagado">Começar por</legend>
          <label className={cartao(inicio === "branco")}>
            <input type="radio" name="inicio" checked={inicio === "branco"} onChange={() => setInicio("branco")} className="mt-1" />
            <span>
              <span className="block font-semibold">Folha em branco</span>
              <span className="block text-sm text-apagado">Já começa no item 1.</span>
            </span>
          </label>
          {lista.length > 0 && (
            <label className={cartao(inicio === "modelo")}>
              <input type="radio" name="inicio" checked={inicio === "modelo"} onChange={() => setInicio("modelo")} className="mt-1" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Modelo da área</span>
                <select
                  value={modelo}
                  onChange={(e) => {
                    setModelo(e.target.value);
                    setInicio("modelo");
                  }}
                  aria-label="Modelo"
                  className="mt-1.5 w-full rounded-md border border-linha bg-cartao px-2 py-1.5 text-sm"
                >
                  <option value="">Escolha o modelo</option>
                  {lista.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                      {m.institucional ? " (da entidade)" : ""}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          )}
          <label className={cartao(inicio === "word")}>
            <input type="radio" name="inicio" checked={inicio === "word"} onChange={() => setInicio("word")} className="mt-1" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Arquivo do Word (.docx)</span>
              <span className="block text-sm text-apagado">O texto entra na folha para revisar. O arquivo é lido só no seu computador.</span>
              <input
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                aria-label="Arquivo do Word"
                onChange={(e) => {
                  setArquivo(e.target.files?.[0] ?? null);
                  setInicio("word");
                }}
                className="mt-1.5 block w-full text-sm"
              />
            </span>
          </label>
        </fieldset>
        {erro && (
          <p role="alert" className="text-sm text-perigo">
            {erro}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={aoCancelar} className="rounded-lg px-3 py-2 text-sm font-semibold hover:bg-linha-2">
            Cancelar
          </button>
          <button type="submit" disabled={abrindo} className="rounded-lg bg-marca px-4 py-2 text-sm font-semibold text-sobre-forte disabled:opacity-60">
            {abrindo ? "Abrindo…" : "Abrir editor"}
          </button>
        </div>
      </form>
    </div>
  );
}
