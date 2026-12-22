import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProvedorAviso } from "@/components/funil/comum";
import { ConferenciaImportacao, type DadosConferencia } from "@/components/funil/conferencia";
import { Carregando } from "@/components/ui";
import type { AreaRef, Conferencia, FalhaLeitura, SituacaoImportacao } from "@/lib/importacao";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import type { Proposta } from "../../../../../../../../supabase/functions/_shared/importacao";

export const metadata: Metadata = { title: "Importação · Ambiente Liame" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Conteudo({ params }: { params: Promise<{ id: string; importacao: string }> }) {
  await obterSessaoLiame();
  const { id, importacao } = await params;
  if (!UUID.test(id) || !UUID.test(importacao)) notFound();
  const supabase = await criarClienteServidor();
  // RLS: só quem configura a entidade vê a importação e os arquivos.
  const { data: imp } = await supabase
    .from("importacao")
    .select("id, entidade_id, unidade_id, criar_unidade, situacao, tentativa_atual, proposta, conferencia, estrutura_versao, conjunto_sha256, reaproveitada_de")
    .eq("id", importacao)
    .eq("entidade_id", id)
    .maybeSingle();
  if (!imp) notFound();

  const [entidade, unidades, areas, arquivos, tentativa, versao, anterior] = await Promise.all([
    supabase.from("entidade").select("id, sigla, nome, situacao").eq("id", id).single(),
    supabase.from("unidade").select("id, sigla, nome, ativa").eq("entidade_id", id).order("sigla"),
    supabase.from("area").select("id, sigla, nome, unidade_id, ativa, e_diretoria, e_diretoria_executiva").eq("entidade_id", id).eq("ativa", true).order("sigla").limit(2000),
    supabase.from("importacao_arquivo").select("id, papel, nome, tipo, caminho, removido_em").eq("importacao_id", importacao).order("enviado_em"),
    imp.tentativa_atual
      ? supabase.from("importacao_tentativa").select("situacao, prazo, falha_tipo").eq("id", imp.tentativa_atual).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.rpc("versao_da_estrutura", { p_entidade: id }),
    // S1 da reauditoria: leitura anterior do mesmo conjunto (arquivos + papéis + destino) nesta entidade.
    imp.situacao === "enviado" && imp.conjunto_sha256
      ? supabase
          .from("importacao")
          .select("id")
          .eq("entidade_id", id)
          .eq("conjunto_sha256", imp.conjunto_sha256)
          .neq("id", importacao)
          .not("proposta", "is", null)
          .order("criado_em", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (entidade.error || unidades.error || areas.error || arquivos.error) throw new Error("Não foi possível carregar a importação.");

  // Documento original ao lado da conferência: URL assinada de 5 minutos, com o acesso registrado
  // antes (LGPD). Sem registro, sem URL.
  let visiveis = (arquivos.data ?? []).filter((a) => !a.removido_em);
  if (visiveis.length) {
    const acesso = await supabase.rpc("registrar_acesso_importacao", { p_importacao: importacao });
    if (acesso.error || (acesso.data as { ok?: boolean } | null)?.ok !== true) visiveis = [];
  }
  const urls = visiveis.length
    ? await supabase.storage.from("importacao").createSignedUrls(
        visiveis.map((a) => a.caminho as string),
        300,
      )
    : { data: [] };

  const destinoAreas: AreaRef[] = (areas.data ?? [])
    .filter((a) => (imp.criar_unidade ? false : a.unidade_id === imp.unidade_id))
    .map((a) => ({ id: a.id, sigla: a.sigla, nome: a.nome, unidade_id: a.unidade_id, diretoria: a.e_diretoria || a.e_diretoria_executiva }));

  const dados: DadosConferencia = {
    entidade: entidade.data as DadosConferencia["entidade"],
    importacao: {
      id: imp.id,
      situacao: imp.situacao as SituacaoImportacao,
      destino: { tipo: imp.criar_unidade ? "nova_unidade" : imp.unidade_id ? "unidade" : "corporativo", unidade_id: imp.unidade_id },
      proposta: (imp.proposta as Proposta | null) ?? null,
      conferencia: (imp.conferencia as Conferencia | null) ?? null,
      estruturaMudou: imp.estrutura_versao != null && versao.data != null && Number(versao.data) !== Number(imp.estrutura_versao),
      reaproveitada: !!imp.reaproveitada_de,
      anterior: (anterior.data as { id: string } | null)?.id ?? null,
    },
    tentativa: (tentativa.data as { situacao: string; prazo: string; falha_tipo: FalhaLeitura | null } | null) ?? null,
    unidades: (unidades.data ?? []).filter((u) => u.ativa).map((u) => ({ id: u.id, sigla: u.sigla, nome: u.nome })),
    areas: destinoAreas,
    arquivos: visiveis.map((a, n) => ({
      id: a.id,
      papel: a.papel as "organograma" | "cargos",
      nome: (a.nome as string | null) ?? (a.papel === "cargos" ? "Plano de cargos" : "Organograma"),
      tipo: a.tipo as string,
      url: urls.data?.[n]?.signedUrl ?? null,
    })),
  };

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href={`/liame/entidades/${id}?etapa=2`} className="text-marca hover:underline">
          ← Unidades de {dados.entidade.sigla}
        </Link>
      </p>
      <ProvedorAviso>
        <ConferenciaImportacao key={`${imp.situacao}-${imp.tentativa_atual ?? ""}`} dados={dados} />
      </ProvedorAviso>
    </>
  );
}

export default function PaginaImportacao({ params }: PageProps<"/liame/entidades/[id]/importacao/[importacao]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo params={params} />
    </Suspense>
  );
}
