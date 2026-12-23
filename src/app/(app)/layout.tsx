import { Suspense } from "react";
import { BuscaTopo } from "@/components/busca-topo";
import { Marca } from "@/components/marca";
import { type EntradaDoMenu, ListaNavegacao, Navegacao } from "@/components/navegacao";
import { type AreaDoMenu, MenuUsuario } from "@/components/menu-usuario";
import { eAtuante } from "@/lib/atuacao";
import { ROTULO_PAPEL } from "@/lib/formato";
import { ROTULO_SITUACAO } from "@/lib/painel-implantacao";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

async function Topo() {
  const s = await obterSessao({ uso: "estrutura" });
  const papeis = [...new Set(s.perfisNaEntidade.map((p) => ROTULO_PAPEL[p.papel]))].join(" · ");
  // Menu no nome: as áreas em que a pessoa pode estar e os perfis só de consulta (sem área), só
  // com a entidade ativa. Mesma regra de troca do seletor "Área em que estou" (destinoDaTroca).
  const perfis = s.entidade.situacao === "ativa" ? s.perfisNaEntidade : [];
  const comArea = perfis.filter((p) => p.area_id);
  const supabase = await criarClienteServidor();
  const idsUnidade = [...new Set(perfis.filter((p) => !p.area_id && p.unidade_id).map((p) => p.unidade_id!))];
  const [{ data: caminhos }, { data: siglasUnidade }] = await Promise.all([
    comArea.length
      ? supabase.from("vw_area").select("id, caminho").in("id", comArea.map((p) => p.area_id!))
      : Promise.resolve({ data: [] as { id: string; caminho: string }[] }),
    idsUnidade.length
      ? supabase.from("unidade").select("id, sigla").in("id", idsUnidade)
      : Promise.resolve({ data: [] as { id: string; sigla: string }[] }),
  ]);
  const unidades = new Map((siglasUnidade ?? []).map((u) => [u.id, u.sigla]));
  const areas: AreaDoMenu[] = perfis.map((p) => ({
    id: p.id,
    caminho:
      caminhos?.find((c) => c.id === p.area_id)?.caminho ??
      (p.unidade_id && unidades.get(p.unidade_id) ? `${s.entidade.sigla}/${unidades.get(p.unidade_id)}` : s.entidade.sigla),
    papel: ROTULO_PAPEL[p.papel],
    consulta: !eAtuante(p),
  }));
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="font-mono text-xs uppercase tracking-wider text-apagado">{s.entidade.sigla}</p>
        <p className="truncate text-sm font-medium">{s.entidade.nome}</p>
      </div>
      <Suspense fallback={null}>
        <BuscaTopo />
      </Suspense>
      <MenuUsuario
        nome={s.nome}
        papeis={papeis}
        areas={areas.length > 1 ? areas : []}
        entidades={s.entidades.length > 1 ? s.entidades.map((e) => ({ id: e.id, sigla: e.sigla, nome: e.nome, situacao: ROTULO_SITUACAO[e.situacao] })) : []}
        entidadeAtual={s.entidade.id}
      />
    </div>
  );
}

async function NavegacaoDaSessao() {
  const s = await obterSessao({ uso: "estrutura" });
  // Entrada simulada: perfis da pessoa que conferem (null quando desligada) e as novas, contadas
  // pelo perfil em uso (o primeiro deles; a contagem é a mesma para todos).
  const supabase = await criarClienteServidor();
  const { data: perfis } = await supabase.rpc("entrada_perfis", { p_entidade: s.entidade.id });
  let entrada: EntradaDoMenu = null;
  const lista = (perfis as string[] | null) ?? [];
  if (lista.length > 0) {
    const { data: novas } = await (await criarClienteServidor(lista[0])).rpc("entrada_novas", { p_entidade: s.entidade.id });
    entrada = { perfis: lista, novas: (novas as number | null) ?? 0 };
  }
  return <Navegacao soEstrutura={s.entidade.situacao !== "ativa"} entrada={entrada} />;
}

/** Entidade em implantação: a administração configura a estrutura; nada operacional até a ativação. */
async function AvisoImplantacao() {
  const s = await obterSessao({ uso: "estrutura" });
  if (s.entidade.situacao === "ativa") return null;
  return (
    <p className="mb-6 rounded-lg bg-alerta-suave px-4 py-3 text-sm text-alerta" role="status" data-testid="aviso-implantacao">
      {s.entidade.sigla} está em implantação. Configure unidades, áreas, temas e organograma; o trabalho com processos começa quando a equipe
      Liame ativar a entidade.
    </p>
  );
}

export default function LayoutApp({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
      <aside className="nao-imprimir bg-lateral px-4 py-6 text-white md:sticky md:top-0 md:h-dvh md:overflow-y-auto">
        <Marca className="mb-8 px-3 text-base" />
        <Suspense fallback={<ListaNavegacao atual="" />}>
          <NavegacaoDaSessao />
        </Suspense>
      </aside>
      <div className="min-w-0">
        <header className="nao-imprimir border-b border-linha bg-cartao/70 px-6 py-3 backdrop-blur md:px-10">
          <Suspense fallback={<div className="h-10" />}>
            <Topo />
          </Suspense>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8 md:px-10">
          <Suspense fallback={null}>
            <AvisoImplantacao />
          </Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}
