"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { adicionarArquivo, confirmarEnvio, criarImportacao } from "@/app/liame/(painel)/entidades/[id]/importacao-acoes";
import type { UnidadeFunil } from "@/lib/implantacao";
import { nomeSemPaginas, retirarPaginasComDados } from "@/lib/retirar-paginas";
import { clienteNavegador } from "@/lib/supabase/navegador";
import {
  LIMITE_ARQUIVO,
  LIMITE_ARQUIVOS,
  LIMITE_PAGINAS,
  LIMITE_TOTAL,
  type Papel,
  TIPOS_ACEITOS,
  type TipoArquivo,
} from "../../../supabase/functions/_shared/importacao";
import { botaoMini, botaoPrimario, botaoSecundario, campo, dica, Erro, Janela, rotuloCampo } from "./comum";

type Item = { arquivo: File; papel: Papel };
const NOVA = "nova";
const CORP = "corp";
const MB = 1024 * 1024;

async function sha256(dados: Uint8Array) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", dados as Uint8Array<ArrayBuffer>));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Texto do destino, logo abaixo do "Onde": deixa claro onde as caixas e os cargos lidos entram. */
function explicarDestino(destino: string, unidades: UnidadeFunil[]): string {
  if (destino === CORP) return "As caixas e os cargos lidos entram no Corporativo (a sede da entidade), não numa unidade.";
  if (destino === NOVA) return "O Liame cria uma unidade nova com o nome lido no documento, e as caixas e os cargos entram nela.";
  const u = unidades.find((x) => x.id === destino);
  return `As caixas e os cargos lidos entram na unidade ${u ? `${u.sigla} · ${u.nome}` : "escolhida"}, não no Corporativo.`;
}

/**
 * Importar de documento (2.5i): escolher onde → enviar os arquivos. O arquivo vai do navegador
 * direto ao armazenamento privado, no caminho que o banco definiu; a leitura começa sozinha.
 */
export function ImportarDocumento({
  entidadeId,
  unidades,
  destinoInicial,
  aberta,
  aoFechar,
}: {
  entidadeId: string;
  unidades: UnidadeFunil[];
  destinoInicial: string | null;
  aberta: boolean;
  aoFechar: () => void;
}) {
  const router = useRouter();
  const [destino, setDestino] = useState(destinoInicial ?? CORP);
  const [itens, setItens] = useState<Item[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<string | null>(null);

  const adicionar = (lista: FileList | null) => {
    setErro(null);
    const novos = Array.from(lista ?? []);
    const todos = [...itens, ...novos.map((arquivo) => ({ arquivo, papel: (itens.length ? "cargos" : "organograma") as Papel }))];
    if (todos.length > LIMITE_ARQUIVOS) return setErro(`Até ${LIMITE_ARQUIVOS} arquivos por importação.`);
    for (const n of novos) {
      if (!TIPOS_ACEITOS.includes(n.type as TipoArquivo)) return setErro(`${n.name}: envie PDF, PNG, JPG ou WEBP.`);
      if (n.size > LIMITE_ARQUIVO) return setErro(`${n.name}: cada arquivo pode ter até 20 MB.`);
    }
    if (todos.reduce((s, i) => s + i.arquivo.size, 0) > LIMITE_TOTAL) return setErro("Até 32 MB por importação, somando os arquivos.");
    setItens(todos);
  };

  const enviar = async () => {
    setErro(null);
    if (!itens.length) return setErro("Escolha o organograma, o plano de cargos ou os dois.");
    try {
      // 1. Conferência no navegador (aviso imediato; o servidor confere de novo os bytes armazenados).
      setEtapa("Conferindo os arquivos…");
      const preparados: { item: Item; nome: string; dados: Uint8Array; hash: string }[] = [];
      for (const item of itens) {
        let dados: Uint8Array = new Uint8Array(await item.arquivo.arrayBuffer());
        let nome = item.arquivo.name;
        if (item.arquivo.type === "application/pdf") {
          // Páginas com dados pessoais (ex.: protocolo de assinaturas com CPF) saem aqui, antes do
          // envio; o resto do documento segue. O nome do arquivo diz quais páginas saíram.
          let r: Awaited<ReturnType<typeof retirarPaginasComDados>>;
          try {
            r = await retirarPaginasComDados(dados);
          } catch {
            return setErro(`${item.arquivo.name}: não consegui abrir este PDF (protegido por senha ou corrompido).`);
          }
          if (!r.ok) {
            return setErro(`${item.arquivo.name} parece ter dados pessoais (${r.sinal}). Envie a versão institucional, sem dados de pessoas.`);
          }
          if (r.paginas > LIMITE_PAGINAS) {
            return setErro(`${item.arquivo.name}: ${r.paginas} páginas. Envie só as páginas do organograma ou do plano de cargos (até ${LIMITE_PAGINAS}).`);
          }
          dados = r.bytes;
          nome = nomeSemPaginas(nome, r.retiradas);
        }
        if (dados.byteLength > LIMITE_ARQUIVO) return setErro(`${nome}: cada arquivo pode ter até 20 MB.`);
        preparados.push({ item, nome, dados, hash: await sha256(dados) });
      }
      // 2. Registro no banco (que define os caminhos) e envio direto ao armazenamento privado.
      setEtapa("Enviando…");
      const imp = await criarImportacao({
        entidade_id: entidadeId,
        unidade_id: destino === CORP || destino === NOVA ? null : destino,
        criar_unidade: destino === NOVA,
      });
      if (!imp.ok || !imp.id) return setErro(imp.ok ? "Não foi possível começar." : imp.mensagem);
      const supabase = clienteNavegador();
      for (const p of preparados) {
        const reg = await adicionarArquivo({
          importacao_id: imp.id,
          papel: p.item.papel,
          nome: p.nome,
          tipo: p.item.arquivo.type,
          bytes: p.dados.byteLength,
          sha256: p.hash,
        });
        if (!reg.ok || !reg.caminho) return setErro(reg.ok ? "Não foi possível registrar o arquivo." : reg.mensagem);
        const { error } = await supabase.storage.from("importacao").upload(reg.caminho, p.dados, { contentType: p.item.arquivo.type, upsert: false });
        if (error) return setErro("O envio do arquivo falhou. Confira a conexão e tente de novo.");
      }
      // 3. Fecha o envio; a leitura começa sozinha (ou a tela oferece a leitura anterior).
      setEtapa("Começando a leitura…");
      const fim = await confirmarEnvio({ importacao_id: imp.id });
      // S2 da auditoria do PR #13: recusa na verificação ou no fechamento do envio aparece aqui, na
      // hora, com os arquivos escolhidos mantidos para corrigir e enviar de novo.
      if (!fim.ok && !fim.seguir) return setErro(fim.mensagem);
      // Fecha a janela antes de sair: o Next guarda a tela anterior oculta, e um diálogo modal
      // aberto nela bloquearia a próxima. Se a leitura não começou, a tela da importação mostra o
      // motivo e oferece ler de novo (os arquivos já estão salvos nela).
      setItens([]);
      aoFechar();
      const motivo = !fim.ok && fim.motivo ? `?motivo=${encodeURIComponent(fim.motivo)}` : "";
      router.push(`/liame/entidades/${entidadeId}/importacao/${imp.id}${motivo}`);
    } catch {
      setErro("Não foi possível enviar. Confira a conexão e tente de novo.");
    } finally {
      setEtapa(null);
    }
  };

  return (
    <Janela aberta={aberta} aoFechar={aoFechar} titulo="Importar de documento" subtitulo="A IA lê o organograma e o plano de cargos; você confere antes de gravar." largura="38rem">
      <label className={rotuloCampo}>
        Onde
        <select value={destino} onChange={(e) => setDestino(e.target.value)} className={campo} aria-label="Onde importar">
          <option value={CORP}>Corporativo</option>
          {unidades
            .filter((u) => u.ativa)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.sigla} · {u.nome}
              </option>
            ))}
          <option value={NOVA}>Unidade nova (criar a partir do documento)</option>
        </select>
        <span className={dica} data-testid="explica-destino">
          {explicarDestino(destino, unidades)}
        </span>
      </label>

      <div className="flex flex-col gap-2">
        <span className={rotuloCampo}>Arquivos (PDF, PNG, JPG ou WEBP · até 20 MB cada)</span>
        {itens.map((i, n) => (
          <div key={`${i.arquivo.name}-${n}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-linha px-3 py-2 text-sm" data-arquivo={i.arquivo.name}>
            <span className="min-w-0 flex-1 truncate">{i.arquivo.name}</span>
            <span className="text-xs text-apagado">{(i.arquivo.size / MB).toFixed(1)} MB</span>
            <select
              value={i.papel}
              onChange={(e) => setItens(itens.map((x, k) => (k === n ? { ...x, papel: e.target.value as Papel } : x)))}
              className={`${campo} w-auto! py-1`}
              aria-label={`Tipo de ${i.arquivo.name}`}
            >
              <option value="organograma">Organograma</option>
              <option value="cargos">Plano de cargos</option>
            </select>
            <button type="button" className={botaoMini} onClick={() => setItens(itens.filter((_, k) => k !== n))} aria-label={`Tirar ${i.arquivo.name}`}>
              Tirar
            </button>
          </div>
        ))}
        {itens.length < LIMITE_ARQUIVOS && (
          <label className={`${botaoSecundario} cursor-pointer self-start`}>
            {itens.length ? "Adicionar outro arquivo" : "Escolher arquivos"}
            <input
              type="file"
              multiple
              accept={TIPOS_ACEITOS.join(",")}
              className="sr-only"
              aria-label="Escolher arquivos para importar"
              onChange={(e) => {
                adicionar(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>

      <p className={`${dica} rounded-lg bg-papel px-3 py-2`}>
        Envie só documentos institucionais (organograma, plano de cargos). Não envie documentos com dados de pacientes, CPF, telefones ou salários
        individuais. O servidor do Liame confere o arquivo antes de enviá-lo à IA da Anthropic. O original fica guardado no Liame, com acesso
        registrado, e é apagado pelos prazos de retenção.
      </p>
      <Erro texto={erro} />
      <div className="flex justify-end gap-2">
        <button type="button" className={botaoSecundario} onClick={aoFechar} disabled={!!etapa}>
          Cancelar
        </button>
        <button type="button" className={botaoPrimario} onClick={enviar} disabled={!!etapa || !itens.length}>
          {etapa ?? "Enviar e ler"}
        </button>
      </div>
    </Janela>
  );
}
