import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Carregando } from "@/components/ui";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { perfilEmUso } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { hojeISO } from "@/lib/prazo";
import { obterSessao } from "@/lib/sessao";
import { autuarProcesso } from "../actions";
import { FormNovoProcesso } from "./form-nova";

export const metadata: Metadata = { title: "Iniciar processo" };

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await busca;
  const como = Array.isArray(params.como) ? params.como[0] : params.como;
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const { unidades, areas, orgaos } = await carregarEstrutura(s.entidade.id);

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

  return (
    <>
      <RegistrarPerfil id={perfil.id} />
      <Link href={`/processos?como=${perfil.id}`} className="text-sm text-marca hover:underline">← Controle de Processos</Link>
      <Cabecalho
        contexto={caminhoAtual}
        titulo="Iniciar processo"
        descricao="Registre o documento recebido do órgão. O Liame gera o número do processo (NUP), calcula o prazo e abre o processo nas áreas."
      />
      <FormNovoProcesso
        acao={autuarProcesso}
        perfilId={perfil.id}
        minhaArea={caminhoAtual}
        hoje={hojeISO()}
        unidades={unidadesPermitidas.map((u) => ({ id: u.id, rotulo: `${s.entidade.sigla}/${u.sigla} · ${u.nome}` }))}
        orgaos={orgaos.filter((o) => o.ativo).map((o) => ({ id: o.id, rotulo: `${o.sigla} · ${o.nome}` }))}
        areas={areas
          .filter((a) => a.disponivel)
          .map((a) => ({ id: a.id, caminho: a.caminho, nome: a.nome, unidade_id: a.unidade_id, e_diretoria: a.e_diretoria }))}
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
