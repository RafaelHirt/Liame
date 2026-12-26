import { Suspense } from "react";
import { BuscaTopo } from "@/components/busca-topo";
import { Marca } from "@/components/marca";
import { AbasProcessos } from "@/components/abas-processos";
import { BotaoMenu } from "@/components/botao-menu";
import { BotaoTema } from "@/components/botao-tema";
import { type EntradaDoMenu, ListaNavegacao, Navegacao } from "@/components/navegacao";
import { type AreaDoMenu, MenuUsuario } from "@/components/menu-usuario";
import { FaixaTeste } from "@/components/troca/faixa-teste";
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
      <div className="flex items-center gap-2">
      <BotaoTema />
      <MenuUsuario
        nome={s.nome}
        papeis={papeis}
        areas={areas.length > 1 ? areas : []}
        entidades={s.entidades.length > 1 ? s.entidades.map((e) => ({ id: e.id, sigla: e.sigla, nome: e.nome, situacao: ROTULO_SITUACAO[e.situacao] })) : []}
        entidadeAtual={s.entidade.id}
      />
      </div>
    </div>
  );
}

async function NavegacaoDaSessao() {
  const s = await obterSessao({ uso: "estrutura" });
  // Entrada simulada: só os perfis da pessoa que conferem (null quando desligada). O número de novas
  // é buscado pelo menu com o perfil da tela (I6 da reauditoria do PR #20).
  const supabase = await criarClienteServidor();
  const { data: perfis } = await supabase.rpc("entrada_perfis", { p_entidade: s.entidade.id });
  const lista = (perfis as string[] | null) ?? [];
  const entrada: EntradaDoMenu = lista.length > 0 ? { perfis: lista } : null;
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
    <div className="grade-app min-h-dvh md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="nao-imprimir bg-lateral px-3.5 pb-6 text-white md:sticky md:top-0 md:h-dvh md:overflow-y-auto">
        <div className="cabeca-menu -mx-3.5 mb-6 flex items-center justify-between gap-2 border-b border-white/10 py-[18px] pr-3 pl-6">
          <Marca className="so-menu-aberto text-[25px] font-extrabold tracking-[-.055em]" />
          <BotaoMenu />
        </div>
        <div className="so-menu-aberto">
          <Suspense fallback={<ListaNavegacao atual="" />}>
            <NavegacaoDaSessao />
          </Suspense>
        </div>
      </aside>
      <div className="min-w-0">
        <Suspense fallback={null}>
          <FaixaTeste />
        </Suspense>
        <header className="nao-imprimir flex min-h-[76px] items-center border-b border-linha bg-cartao px-4 sm:px-8">
          <div className="w-full">
            <Suspense fallback={<div className="h-10" />}>
              <Topo />
            </Suspense>
          </div>
        </header>
        <main className="mx-auto max-w-[1560px] px-4 pt-4 pb-8 sm:px-8">
          <Suspense fallback={null}>
            <AvisoImplantacao />
          </Suspense>
          <Suspense fallback={null}>
            <AbasProcessos />
          </Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}
