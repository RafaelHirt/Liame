"use client";

import { useRef, useState, useTransition } from "react";
import { estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { juntarCabecalho, separarCabecalho } from "@/lib/cabecalho-oficio";
import { aplicarModelo } from "./ferramentas-actions";

export type OpcaoModelo = { id: string; nome: string; institucional: boolean };

/**
 * Usar um modelo na minuta: o banco preenche os campos automáticos e a pessoa escolhe o que fazer
 * com o texto. Minuta vazia recebe o texto direto; com texto, a pessoa insere no cursor, substitui
 * (com confirmação) ou cancela. A versão do modelo usada vai junto, para o documento registrar.
 */
export function UsarModelo({ modelos, processoId, perfilId, rotulo, cabecalho }: {
  modelos: OpcaoModelo[];
  processoId: string;
  perfilId: string;
  rotulo: string;
  /** Ofício ao ente: o topo (área destinatária, processo no órgão) fica literalmente igual e o
   *  modelo entra só no corpo; um texto só com o topo conta como vazio. */
  cabecalho?: boolean;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  // O texto da minuta é o campo "texto" do mesmo formulário.
  const campo = () => raiz.current?.closest("form")?.elements.namedItem("texto") as HTMLTextAreaElement | null | undefined;
  const [escolhido, setEscolhido] = useState("");
  const [versao, setVersao] = useState<string | null>(null);
  const [pronto, setPronto] = useState<{ versaoId: string; texto: string } | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, iniciar] = useTransition();
  if (modelos.length === 0) return <input type="hidden" name="modelo_versao_id" value="" />;

  const colocar = (texto: string, versaoId: string) => {
    const t = campo();
    if (!t) return;
    // O topo é separado uma vez, do texto atual; o texto do modelo entra como está, sem ser lido
    // como cabeçalho (conferência do PR #28, I1).
    t.value = cabecalho ? juntarCabecalho(separarCabecalho(t.value).linhas, texto) : texto;
    t.focus();
    setVersao(versaoId);
    setPronto(null);
    setConfirmar(false);
  };
  const inserir = () => {
    const t = campo();
    if (!t || !pronto) return;
    // Ofício ao ente: o modelo entra só no corpo; o cabeçalho fica no topo, uma vez só (I2).
    const partes = cabecalho ? separarCabecalho(t.value) : { linhas: [], corpo: t.value };
    const topo = t.value.length - partes.corpo.length;
    const corpo = partes.corpo;
    const ini = Math.max(0, (t.selectionStart ?? t.value.length) - topo);
    const fim = Math.max(ini, (t.selectionEnd ?? t.value.length) - topo);
    const novoCorpo = corpo.slice(0, ini) + pronto.texto + corpo.slice(fim);
    // Junta o topo original ao corpo já pronto, sem ler o corpo de novo como cabeçalho (I1).
    t.value = cabecalho ? juntarCabecalho(partes.linhas, novoCorpo) : novoCorpo;
    const cursor = t.value.length - (novoCorpo.length - ini - pronto.texto.length);
    t.focus();
    t.setSelectionRange(cursor, cursor);
    setVersao(pronto.versaoId);
    setPronto(null);
  };
  const usar = () => {
    setErro(null);
    iniciar(async () => {
      const r = await aplicarModelo(perfilId, processoId, escolhido);
      if (!r.ok) return setErro(r.mensagem);
      const atual = campo()?.value ?? "";
      if (!(cabecalho ? separarCabecalho(atual).corpo : atual).trim()) colocar(r.texto, r.versaoId);
      else setPronto({ versaoId: r.versaoId, texto: r.texto });
    });
  };

  return (
    <div ref={raiz} className="rounded-lg border border-linha-2 bg-cartao px-3 py-2" data-testid="usar-modelo">
      <input type="hidden" name="modelo_versao_id" value={versao ?? ""} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-56 flex-1">
          <span className="mb-1 block text-xs text-apagado">{rotulo}</span>
          <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} aria-label={rotulo} className={estiloCampo}>
            <option value="">Escolha um modelo</option>
            {modelos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome} {m.institucional ? "(da entidade)" : "(da área)"}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={estiloBotaoSecundario} disabled={!escolhido || carregando || !!pronto} onClick={usar}>
          {carregando ? "Preenchendo…" : "Usar modelo"}
        </button>
      </div>
      {pronto && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="A minuta já tem texto">
          {confirmar ? (
            <>
              <span className="text-alerta">Substituir todo o texto da minuta pelo modelo?</span>
              <button type="button" className={estiloBotaoSecundario} onClick={() => colocar(pronto.texto, pronto.versaoId)}>
                Sim, substituir
              </button>
              <button type="button" className={estiloBotaoSecundario} onClick={() => setConfirmar(false)}>
                Voltar
              </button>
            </>
          ) : (
            <>
              <span className="text-apagado">A minuta já tem texto.</span>
              <button type="button" className={estiloBotaoSecundario} onClick={inserir}>
                Inserir no cursor
              </button>
              <button type="button" className={estiloBotaoSecundario} onClick={() => setConfirmar(true)}>
                Substituir o texto
              </button>
              <button type="button" className={estiloBotaoSecundario} onClick={() => setPronto(null)}>
                Cancelar
              </button>
            </>
          )}
        </div>
      )}
      {versao && !pronto && <p className="mt-1 text-xs text-apagado">Texto do modelo na minuta. Confira e ajuste antes de salvar.</p>}
      {erro && (
        <p role="alert" className="mt-1 text-sm text-perigo">
          {erro}
        </p>
      )}
    </div>
  );
}
