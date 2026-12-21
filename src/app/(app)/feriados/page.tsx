import type { Metadata } from "next";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { formatarDia } from "@/lib/prazo";
import { EntidadeDoFormulario } from "@/components/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { criarFeriado } from "./actions";
import { BotaoFeriado } from "./botao-feriado";

export const metadata: Metadata = { title: "Feriados" };

type Feriado = { id: string; entidade_id: string | null; data: string; descricao: string; ativo: boolean };

async function Conteudo() {
  const s = await obterSessao({ uso: "estrutura" });
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from("feriado")
    .select("id, entidade_id, data, descricao, ativo")
    .or(`entidade_id.is.null,entidade_id.eq.${s.entidade.id}`)
    .order("data");
  if (error) throw new Error("Não foi possível carregar os feriados.");
  const feriados = (data ?? []) as Feriado[];

  return (
    // Formulários desta tela levam a entidade em que ela foi aberta (troca em outra aba é recusada).
    <EntidadeDoFormulario id={s.entidade.id}>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Feriados"
        descricao="Dias que não contam no prazo em dias úteis (e que adiam o fim do prazo corrido). Os nacionais vêm com o Liame; a entidade acrescenta os estaduais, municipais e pontos facultativos."
      />
      {s.eAdmin && (
        <Cartao titulo="Novo feriado da entidade" className="mb-6">
          <Formulario acao={criarFeriado} rotulo="Cadastrar feriado">
            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
              <input type="date" name="data" required aria-label="Data do feriado" className={estiloCampo} />
              <input name="descricao" required maxLength={120} placeholder="Descrição" aria-label="Descrição do feriado" className={estiloCampo} />
            </div>
          </Formulario>
          <p className="mt-3 text-xs text-apagado">
            O prazo de cada processo é calculado na autuação: um feriado novo não muda prazos já calculados.
          </p>
        </Cartao>
      )}
      <Cartao titulo="Calendário">
        <ul className="divide-y divide-linha-2">
          {feriados.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0" data-feriado={f.data}>
              <span className="w-24 font-mono text-sm">{formatarDia(f.data)}</span>
              <span className={f.ativo ? "" : "text-apagado line-through"}>{f.descricao}</span>
              <Selo tom={f.entidade_id ? "info" : "neutro"}>{f.entidade_id ? s.entidade.sigla : "Nacional"}</Selo>
              {!f.ativo && <Selo tom="alerta">Inativo</Selo>}
              {s.eAdmin && f.entidade_id && (
                <span className="ml-auto">
                  <BotaoFeriado id={f.id} ativo={f.ativo} rotulo={`${formatarDia(f.data)} ${f.descricao}`} />
                </span>
              )}
            </li>
          ))}
        </ul>
      </Cartao>
    </EntidadeDoFormulario>
  );
}

export default function PaginaFeriados() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
