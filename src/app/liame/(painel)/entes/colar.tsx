"use client";

import { useActionState, useState } from "react";
import { confirmarEnvio, reaproveitarLeitura } from "@/app/liame/(painel)/entidades/[id]/importacao-acoes";
import { estiloBotao, estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { lerOrganogramaColado } from "@/lib/organograma-ente";
import { enviarPreparados, prepararArquivos } from "@/lib/preparar-importacao";
import { LIMITE_ARQUIVO, TIPOS_ACEITOS, type TipoArquivo } from "../../../../../supabase/functions/_shared/importacao";
import { criarImportacaoEnte, importarOrganogramaEnte, propostaDoEnte } from "./actions";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Colar o organograma e conferir a prévia (quem fica abaixo de quem) antes de importar. Ou ler um PDF
 * ou imagem com IA (I3 do PR #35): a lista lida vem para esta mesma caixa, editável, com a mesma
 * prévia; nada entra no cadastro até clicar em importar.
 */
export function ColarOrganograma({ enteId }: { enteId: string }) {
  const [texto, setTexto] = useState("");
  const [importacao, setImportacao] = useState<string | null>(null);
  const [leitura, setLeitura] = useState<{ etapa?: string; erro?: string; pronta?: boolean }>({});
  const [estado, enviar, pendente] = useActionState(importarOrganogramaEnte, null);
  const { setores, erros } = lerOrganogramaColado(texto);

  const lerComIa = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    if (!TIPOS_ACEITOS.includes(arquivo.type as TipoArquivo)) return setLeitura({ erro: "Envie PDF, PNG, JPG ou WEBP." });
    if (arquivo.size > LIMITE_ARQUIVO) return setLeitura({ erro: "O arquivo pode ter até 20 MB." });
    try {
      setLeitura({ etapa: "Conferindo o arquivo…" });
      const conferido = await prepararArquivos([{ arquivo, papel: "organograma" }]);
      if ("erro" in conferido) return setLeitura({ erro: conferido.erro });
      setLeitura({ etapa: "Enviando…" });
      const imp = await criarImportacaoEnte({ ente_id: enteId });
      if (!imp.ok) return setLeitura({ erro: imp.mensagem });
      const falhou = await enviarPreparados(imp.id, conferido.preparados);
      if (falhou) return setLeitura({ erro: falhou });
      setLeitura({ etapa: "A IA está lendo…" });
      const fim = await confirmarEnvio({ importacao_id: imp.id });
      if (fim.ok && fim.anterior) {
        // Mesmo arquivo já lido antes para este ente: usa a leitura anterior, sem pagar de novo.
        const r = await reaproveitarLeitura({ importacao_id: imp.id, anterior: fim.anterior });
        if (!r.ok) return setLeitura({ erro: r.mensagem });
      } else if (!fim.ok) {
        return setLeitura({ erro: fim.mensagem });
      }
      // A leitura roda em segundo plano (até 7 minutos): acompanha sem recarregar a página.
      for (let i = 0; i < 240; i++) {
        const p = await propostaDoEnte({ importacao_id: imp.id });
        if (p.situacao === "proposta" && p.texto !== undefined) {
          setTexto(p.texto);
          setImportacao(imp.id);
          return setLeitura({ pronta: true });
        }
        if (p.situacao !== "lendo" && p.situacao !== "enviado") {
          return setLeitura({ erro: "A IA não conseguiu ler o documento. Tente outro arquivo ou cole a lista." });
        }
        await esperar(2000);
      }
      setLeitura({ erro: "A leitura demorou demais. Tente de novo em instantes." });
    } catch {
      setLeitura({ erro: "Não foi possível enviar. Confira a conexão e tente de novo." });
    }
  };

  return (
    <form action={enviar} className="space-y-3" data-testid="colar-organograma">
      <input type="hidden" name="ente_id" value={enteId} />
      {importacao && <input type="hidden" name="importacao_id" value={importacao} />}
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${estiloBotaoSecundario} cursor-pointer`} aria-disabled={!!leitura.etapa}>
          {leitura.etapa ?? "Ler PDF ou imagem com IA"}
          <input
            type="file"
            accept={TIPOS_ACEITOS.join(",")}
            className="sr-only"
            aria-label="Escolher o organograma do ente para a IA ler"
            disabled={!!leitura.etapa}
            onChange={(e) => {
              void lerComIa(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-xs text-apagado">Só documento institucional, sem dados de pessoas. A IA propõe; você confere abaixo antes de importar.</span>
      </div>
      {leitura.erro && (
        <p role="alert" className="text-sm text-perigo">
          {leitura.erro}
        </p>
      )}
      {leitura.pronta && (
        <p role="status" className="text-sm text-marca" data-testid="lido-pela-ia">
          Lista lida pela IA. Confira e corrija abaixo antes de importar.
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-apagado">Cole o organograma</span>
        <textarea
          name="texto"
          rows={8}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={"GAB - Gabinete\n  SUPLAN - Superintendência de Planejamento\n    COFIN - Coordenação de Finanças"}
          className={`${estiloCampo} font-mono text-[13px]`}
        />
      </label>
      <p className="text-xs text-apagado">Uma linha por setor, “SIGLA - Nome”. O recuo diz quem fica abaixo de quem.</p>
      {texto.trim() && (
        <div className="rounded-lg border border-linha p-3 text-sm" aria-live="polite">
          {erros.length ? (
            <ul className="space-y-1 text-perigo">
              {erros.slice(0, 5).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : (
            <>
              <p className="mb-2 font-semibold">Prévia · {setores.length} setores</p>
              <ul className="max-h-64 space-y-0.5 overflow-y-auto">
                {setores.map((s) => (
                  <li key={s.sigla} style={{ paddingLeft: `${s.nivel * 1.25}rem` }}>
                    <span className="font-mono text-xs">{s.sigla}</span> · {s.nome}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <button type="submit" className={estiloBotao} disabled={pendente || !setores.length || erros.length > 0}>
        {pendente ? "Importando…" : "Importar setores"}
      </button>
      {estado?.mensagem && (
        <p role={estado.ok ? "status" : "alert"} className={estado.ok ? "text-sm text-marca" : "text-sm text-perigo"}>
          {estado.mensagem}
        </p>
      )}
    </form>
  );
}
