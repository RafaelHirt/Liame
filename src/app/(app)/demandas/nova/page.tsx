import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Cabecalho, Carregando } from "@/components/ui";
import { perfilEmUso } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { hojeISO } from "@/lib/prazo";
import { obterSessao } from "@/lib/sessao";
import { autuarDemanda } from "../actions";
import { FormNovaDemanda } from "./form-nova";

export const metadata: Metadata = { title: "Nova demanda" };

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await busca;
  const como = Array.isArray(params.como) ? params.como[0] : params.como;
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const { unidades, areas, orgaos } = await carregarEstrutura(s.entidade.id);

  if (!perfil) {
    return (
      <>
        <Cabecalho titulo="Nova demanda" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          Seu perfil acompanha os processos, mas não autua demandas.
        </p>
      </>
    );
  }
  const unidadesPermitidas = unidades.filter((u) => u.ativa && (!perfil.unidade_id || u.id === perfil.unidade_id));

  return (
    <>
      <Link href="/demandas" className="text-sm text-marca hover:underline">← Demandas</Link>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Nova demanda"
        descricao="Registre o documento recebido do órgão. O Liame gera o número do processo (NUP), calcula o prazo e abre o processo nas áreas."
      />
      <FormNovaDemanda
        acao={autuarDemanda}
        perfilId={perfil.id}
        hoje={hojeISO()}
        unidades={unidadesPermitidas.map((u) => ({ id: u.id, rotulo: `${s.entidade.sigla}/${u.sigla} · ${u.nome}` }))}
        orgaos={orgaos.filter((o) => o.ativo).map((o) => ({ id: o.id, rotulo: `${o.sigla} · ${o.nome}` }))}
        areas={areas
          .filter((a) => a.disponivel)
          .map((a) => ({ id: a.id, caminho: a.caminho, unidade_id: a.unidade_id, e_diretoria: a.e_diretoria }))}
      />
    </>
  );
}

export default function PaginaNovaDemanda({ searchParams }: PageProps<"/demandas/nova">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
