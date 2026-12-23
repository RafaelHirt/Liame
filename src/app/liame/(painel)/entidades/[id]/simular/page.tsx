import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormSimular } from "@/components/entrada/form-simular";
import { Carregando } from "@/components/ui";
import { carregarEstrutura } from "@/lib/estrutura";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Simular envio do órgão · Ambiente Liame" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Simulação pela equipe Liame (I4 da auditoria do PR #20): a equipe faz o papel do órgão para testar
 * o fluxo com a entidade. Só envia: a Entrada (e o texto das mensagens) é do protocolo da entidade.
 */
async function Conteudo({ params }: { params: Promise<{ id: string }> }) {
  await obterSessaoLiame();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await criarClienteServidor();
  const [{ data: ligada }, { data: entidade }] = await Promise.all([
    supabase.rpc("entrada_simulada_ligada"),
    supabase.from("entidade").select("sigla, nome").eq("id", id).maybeSingle(),
  ]);
  if (!entidade) notFound();
  const volta = `/liame/entidades/${id}`;
  if (!ligada) {
    return (
      <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
        A entrada simulada não está ligada neste ambiente. <Link href={volta} className="underline">Voltar</Link>
      </p>
    );
  }
  const { unidades, orgaos } = await carregarEstrutura(id);
  return (
    <>
      <p className="mb-3 text-sm">
        <Link href={volta} className="text-marca hover:underline">← {entidade.sigla as string}</Link>
      </p>
      <p className="font-mono text-xs uppercase tracking-wider text-apagado">Simulação · {entidade.sigla as string}</p>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Simular envio do órgão</h1>
      <p className="mb-6 max-w-2xl text-apagado">
        A mensagem chega na Entrada do protocolo da entidade como chegaria por e-mail. A equipe só envia: quem confere é o protocolo.
      </p>
      <FormSimular
        entidadeId={id}
        volta={volta}
        unidades={unidades.filter((u) => u.ativa).map((u) => ({ id: u.id, rotulo: `${entidade.sigla as string}/${u.sigla} · ${u.nome}` }))}
        orgaos={orgaos.filter((o) => o.ativo).map((o) => ({ id: o.id, rotulo: `${o.sigla} · ${o.nome}` }))}
      />
    </>
  );
}

export default function PaginaSimularEquipe({ params }: PageProps<"/liame/entidades/[id]/simular">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo params={params} />
    </Suspense>
  );
}
