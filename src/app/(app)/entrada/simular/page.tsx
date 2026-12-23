import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FormSimular } from "@/components/entrada/form-simular";
import { Cabecalho, Carregando } from "@/components/ui";
import { carregarEstrutura } from "@/lib/estrutura";
import { comoDe } from "@/lib/entrada-perfil";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Simular envio do órgão" };

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  const b = await busca;
  const s = await obterSessao();
  // Sem a simulação ligada, a tela não existe (I2 da auditoria do PR #20).
  const { data: ligada } = await (await criarClienteServidor()).rpc("entrada_simulada_ligada");
  if (!ligada) {
    return (
      <>
        <Cabecalho titulo="Simular envio do órgão" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">A entrada simulada não está ligada neste ambiente.</p>
      </>
    );
  }
  const como = comoDe(b.como);
  const perfilValido = como && s.perfisNaEntidade.some((p) => p.id === como) ? como : null;
  const volta = perfilValido ? `/entrada?como=${perfilValido}` : "/entrada";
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
      <Link href={volta} className="text-sm text-marca hover:underline">← Entrada</Link>
      <Cabecalho
        contexto={`${s.entidade.sigla} · Simulação`}
        titulo="Simular envio do órgão"
        descricao="Faça o papel do órgão: a mensagem chega na Entrada do protocolo como chegaria por e-mail."
      />
      <FormSimular
        entidadeId={s.entidade.id}
        volta={volta}
        unidades={unidades.filter((u) => u.ativa).map((u) => ({ id: u.id, rotulo: `${s.entidade.sigla}/${u.sigla} · ${u.nome}` }))}
        orgaos={orgaos.filter((o) => o.ativo).map((o) => ({ id: o.id, rotulo: `${o.sigla} · ${o.nome}` }))}
      />
    </>
  );
}

export default function PaginaSimular({ searchParams }: PageProps<"/entrada/simular">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
