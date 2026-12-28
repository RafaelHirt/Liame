import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Carregando } from "@/components/ui";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { perfilEmUso } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { rotasDaUnidade } from "@/lib/implantacao";
import { carregarRecebimento } from "@/lib/recebimento";
import { hojeISO } from "@/lib/prazo";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { autuarProcesso } from "../actions";
import { diaDaMensagem, type MensagemAberta, type ProcessoParaJuntar } from "@/lib/entrada";
import { FormNovoProcesso, type MensagemOrigem } from "./form-nova";
import { Juntada } from "./juntada";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata: Metadata = { title: "Iniciar processo" };

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await busca;
  const como = Array.isArray(params.como) ? params.como[0] : params.como;
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const supabase = await criarClienteServidor();
  const [{ unidades, areas }, temas] = await Promise.all([
    carregarEstrutura(s.entidade.id),
    supabase.from("especialidade").select("id, nome").eq("ativa", true).order("nome").order("id").limit(1000),
  ]);

  if (!perfil) {
    return (
      <>
        <Cabecalho titulo="Iniciar processo" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          Para iniciar um processo é preciso estar numa área. Seu perfil consulta os processos pela{" "}
          <Link href="/pesquisa" className="underline">Pesquisa</Link>.
        </p>
      </>
    );
  }
  const caminhoAtual = areas.find((a) => a.id === perfil.area_id)?.caminho ?? s.entidade.sigla;
  const unidadesPermitidas = unidades.filter((u) => u.ativa && (!perfil.unidade_id || u.id === perfil.unidade_id));

  // A partir de uma mensagem da Entrada (entrada simulada): abrir registra o acesso no banco.
  const idMensagem = typeof params.mensagem === "string" && UUID.test(params.mensagem) ? params.mensagem : null;
  let mensagem: MensagemOrigem | undefined;
  let unidadeInicial: string | undefined;
  let sugestoes: ProcessoParaJuntar[] = [];
  if (idMensagem) {
    // Pelo perfil em uso (B2 da auditoria do PR #20): o mesmo que vai iniciar o processo.
    const doPerfil = await criarClienteServidor(perfil.id);
    const { data: m, error: erroMsg } = await doPerfil.rpc("abrir_mensagem", { p_entidade: s.entidade.id, p_mensagem: idMensagem });
    const msg = m as MensagemAberta | null;
    if (erroMsg || !msg || msg.situacao !== "nova") {
      return (
        <>
          <Cabecalho titulo="Iniciar processo" />
          <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
            {msg && msg.situacao !== "nova" ? "Esta mensagem já foi tratada." : "Não foi possível abrir a mensagem."}{" "}
            <Link href={`/entrada?como=${perfil.id}`} className="underline">Voltar à Entrada</Link>
          </p>
        </>
      );
    }
    mensagem = {
      id: msg.id,
      orgao_id: msg.orgao?.id ?? null,
      orgao: msg.orgao?.sigla ?? null,
      numero_documento: msg.numero_documento,
      numero_processo_ente: msg.numero_processo_ente ?? null,
      assunto: msg.assunto,
      texto: msg.texto,
      dia: diaDaMensagem(msg.recebida_em),
      remetente: `${msg.remetente_nome} <${msg.remetente_email}>`,
    };
    if (msg.para && unidadesPermitidas.some((u) => u.id === msg.para!.id)) unidadeInicial = msg.para.id;
    const { data: achados } = await doPerfil.rpc("processos_para_juntar", { p_perfil: perfil.id, p_mensagem: msg.id });
    sugestoes = (achados ?? []) as ProcessoParaJuntar[];
  }
  // Mesma regra do Testar da implantação (I3): unidade + tema → caixa que recebe. Unidade única:
  // já vem carregada; com várias, o formulário pede a da unidade escolhida.
  const [rotas, recebimento] = await Promise.all([
    unidadeInicial || unidadesPermitidas.length === 1
      ? rotasDaUnidade(s.entidade.id, unidadeInicial ?? unidadesPermitidas[0]!.id).then((l) => l.filter((r) => r.area_id))
      : Promise.resolve([]),
    carregarRecebimento(s.entidade.id),
  ]);
  // Caixa sem ninguém (S1 do plano): aparece com o selo e para onde vai.
  const vaiPara = (id: string) => {
    const r = recebimento.get(id);
    if (!r || r.habilitadas > 0) return {};
    return { semPessoas: true, vaiPara: r.efetiva_id ? (areas.find((a) => a.id === r.efetiva_id)?.caminho ?? null) : null };
  };

  return (
    <>
      <RegistrarPerfil id={perfil.id} />
      <Link href={`/processos?como=${perfil.id}`} className="text-sm text-marca hover:underline">← Controle de Processos</Link>
      <Cabecalho
        contexto={caminhoAtual}
        titulo="Iniciar processo"
      />
      {mensagem && <Juntada perfilId={perfil.id} mensagemId={mensagem.id} sugestoes={sugestoes} />}
      <FormNovoProcesso
        acao={autuarProcesso}
        perfilId={perfil.id}
        minhaArea={caminhoAtual}
        hoje={hojeISO()}
        unidades={unidadesPermitidas.map((u) => ({ id: u.id, rotulo: `${s.entidade.sigla}/${u.sigla} · ${u.nome}` }))}
        temas={(temas.data ?? []) as { id: string; nome: string }[]}
        rotas={rotas}
        mensagem={mensagem}
        unidadeInicial={unidadeInicial}
        areas={areas
          .filter((a) => a.disponivel)
          .map((a) => ({ id: a.id, caminho: a.caminho, nome: a.nome, unidade_id: a.unidade_id, e_diretoria: a.e_diretoria, ...vaiPara(a.id) }))}
      />
    </>
  );
}

export default function PaginaNovoProcesso({ searchParams }: PageProps<"/processos/novo">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
