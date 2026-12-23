import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FormSimular } from "@/components/entrada/form-simular";
import { Cabecalho, Carregando } from "@/components/ui";
import { carregarEstrutura } from "@/lib/estrutura";
import { obterSessao } from "@/lib/sessao";

export const metadata: Metadata = { title: "Simular envio do órgão" };

async function Conteudo() {
  const s = await obterSessao();
  if (!s.eAdmin) {
    return (
      <>
        <Cabecalho titulo="Simular envio do órgão" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">Só a administração da entidade simula o envio.</p>
      </>
    );
  }
  const { unidades, orgaos } = await carregarEstrutura(s.entidade.id);
  return (
    <>
      <Link href="/entrada" className="text-sm text-marca hover:underline">← Entrada</Link>
      <Cabecalho
        contexto={`${s.entidade.sigla} · Simulação`}
        titulo="Simular envio do órgão"
        descricao="Faça o papel do órgão: a mensagem chega na Entrada do protocolo como chegaria por e-mail."
      />
      <FormSimular
        entidadeId={s.entidade.id}
        volta="/entrada"
        unidades={unidades.filter((u) => u.ativa).map((u) => ({ id: u.id, rotulo: `${s.entidade.sigla}/${u.sigla} · ${u.nome}` }))}
        orgaos={orgaos.filter((o) => o.ativo).map((o) => ({ id: o.id, rotulo: `${o.sigla} · ${o.nome}` }))}
      />
    </>
  );
}

export default function PaginaSimular() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
