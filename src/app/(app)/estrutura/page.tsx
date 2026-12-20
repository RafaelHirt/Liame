import type { Metadata } from "next";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Caminho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { type Area, carregarEstrutura } from "@/lib/estrutura";
import { obterSessao } from "@/lib/sessao";
import { criarArea, criarOrgao, criarUnidade } from "./actions";
import { BotaoAtivo } from "./botao-ativo";
import { BotaoDiretoria } from "./botao-diretoria";
import { RedistribuirProcessos } from "./redistribuir";
import { criarClienteServidor } from "@/lib/supabase/server";

type Contexto = { processos: Map<string, number>; destinos: { id: string; caminho: string }[] };

export const metadata: Metadata = { title: "Unidades e áreas" };

function ListaAreas({ areas, eAdmin, ctx, unidadeAtiva = true }: {
  areas: Area[];
  eAdmin: boolean;
  ctx: Contexto;
  unidadeAtiva?: boolean;
}) {
  if (!areas.length) return <p className="text-sm text-apagado">Nenhuma área cadastrada.</p>;
  const temDiretoriaAtiva = areas.some((a) => a.e_diretoria && a.ativa);
  const podeTornarDiretoria = (a: Area) =>
    unidadeAtiva && a.unidade_id !== null && a.ativa && !a.e_diretoria && !temDiretoriaAtiva;
  return (
    <ul className="divide-y divide-linha-2">
      {areas.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0 last:pb-0" data-caminho={a.caminho}>
          <Caminho>{a.caminho}</Caminho>
          <span className={a.ativa ? "" : "text-apagado line-through"}>{a.nome}</span>
          <span className="flex gap-1.5">
            {a.e_diretoria && <Selo tom="marca">Diretoria</Selo>}
            {a.recebe_ciencia && <Selo tom="info">Recebe ciência</Selo>}
            {!a.ativa && <Selo tom="alerta">Inativa</Selo>}
            {a.ativa && !a.disponivel && <Selo tom="alerta">Indisponível · unidade inativa</Selo>}
            {(ctx.processos.get(a.id) ?? 0) > 0 && (
              <Selo tom="neutro">
                {ctx.processos.get(a.id) === 1 ? "1 processo aberto" : `${ctx.processos.get(a.id)} processos abertos`}
              </Selo>
            )}
          </span>
          {eAdmin && (a.ativa || unidadeAtiva) && (
            <span className="ml-auto flex items-center gap-2">
              {(ctx.processos.get(a.id) ?? 0) > 0 && (
                <RedistribuirProcessos
                  origemId={a.id}
                  caminho={a.caminho}
                  destinos={ctx.destinos.filter((d) => d.id !== a.id)}
                />
              )}
              {podeTornarDiretoria(a) && <BotaoDiretoria id={a.id} rotulo={a.caminho} />}
              <BotaoAtivo tabela="area" id={a.id} ativo={a.ativa} rotulo={a.caminho} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function CamposArea({ unidadeId }: { unidadeId: string | null }) {
  return (
    <>
      <input type="hidden" name="unidade_id" value={unidadeId ?? ""} />
      <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
        <input name="sigla" required maxLength={12} placeholder="Sigla" aria-label="Sigla da nova área" className={estiloCampo} />
        <input name="nome" required maxLength={200} placeholder="Nome da área" aria-label="Nome da nova área" className={estiloCampo} />
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-sm text-tinta-2">
        {unidadeId && (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="e_diretoria" /> Diretoria da unidade
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" name="recebe_ciencia" /> Recebe ciência dos processos
        </label>
      </div>
    </>
  );
}

async function Conteudo() {
  const s = await obterSessao();
  const { unidades, areas, orgaos } = await carregarEstrutura(s.entidade.id);
  const daEntidade = areas.filter((a) => !a.unidade_id);
  // Processos com providências abertas por área (o admin vê todos os da entidade).
  // A contagem vale para o perfil da administração (perfil em uso no banco, Fase 2.2).
  const admin = s.perfisNaEntidade.find((p) => p.papel === "admin_entidade");
  const supabase = await criarClienteServidor(admin?.id);
  const { data: abertas } = admin
    ? await supabase.from("vw_area_processos").select("area_id, abertos").eq("entidade_id", s.entidade.id)
    : { data: [] as { area_id: string; abertos: number }[] };
  const processos = new Map<string, number>((abertas ?? []).map((l) => [l.area_id, l.abertos]));
  const ctx: Contexto = { processos, destinos: areas.filter((a) => a.disponivel).map((a) => ({ id: a.id, caminho: a.caminho })) };

  return (
    <>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Unidades e áreas"
        descricao="A entidade é o topo. Cada unidade tem suas áreas e qualquer área pode tramitar para outra, inclusive de outra unidade, como no SEI."
      />
      {!s.eAdmin && (
        <p className="mb-6 rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          Você está vendo a estrutura. Só a administração da entidade pode alterá-la.
        </p>
      )}

      <div className="space-y-6">
        <Cartao titulo={<>Nível da entidade · <span className="font-mono normal-case">{s.entidade.sigla}</span></>}>
          <ListaAreas areas={daEntidade} eAdmin={s.eAdmin} ctx={ctx} />
          {s.eAdmin && (
            <details className="mt-4 rounded-lg border border-dashed border-linha p-4">
              <summary className="cursor-pointer text-sm font-medium text-marca">Nova área da entidade</summary>
              <Formulario acao={criarArea} rotulo="Criar área" className="mt-3">
                <CamposArea unidadeId={null} />
              </Formulario>
            </details>
          )}
        </Cartao>

        {unidades.map((u) => (
          <Cartao
            key={u.id}
            titulo={
              <span className="flex items-center gap-2">
                <span className="font-mono normal-case">{`${s.entidade.sigla}/${u.sigla}`}</span>
                <span className="font-normal normal-case tracking-normal text-apagado">{u.nome}</span>
                {!u.ativa && <Selo tom="alerta">Inativa</Selo>}
              </span>
            }
            acao={s.eAdmin ? <BotaoAtivo tabela="unidade" id={u.id} ativo={u.ativa} rotulo={u.sigla} /> : undefined}
          >
            <div data-unidade={u.sigla}>
              <ListaAreas areas={areas.filter((a) => a.unidade_id === u.id)} eAdmin={s.eAdmin} ctx={ctx} unidadeAtiva={u.ativa} />
              {s.eAdmin && !u.ativa && (
                <p className="mt-4 text-sm text-apagado">Unidade inativa: reative-a para criar ou reativar áreas.</p>
              )}
              {s.eAdmin && u.ativa && (
                <details className="mt-4 rounded-lg border border-dashed border-linha p-4">
                  <summary className="cursor-pointer text-sm font-medium text-marca">Nova área em {u.sigla}</summary>
                  <Formulario acao={criarArea} rotulo="Criar área" className="mt-3">
                    <CamposArea unidadeId={u.id} />
                  </Formulario>
                </details>
              )}
            </div>
          </Cartao>
        ))}

        {s.eAdmin && (
          <Cartao titulo="Nova unidade">
            <Formulario acao={criarUnidade} rotulo="Criar unidade">
              <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                <input name="sigla" required maxLength={12} placeholder="Sigla" aria-label="Sigla da nova unidade" className={estiloCampo} />
                <input name="nome" required maxLength={200} placeholder="Nome da unidade (hospital, UPA…)" aria-label="Nome da nova unidade" className={estiloCampo} />
              </div>
            </Formulario>
          </Cartao>
        )}

        <Cartao titulo="Órgãos do Ente Público">
          <p className="mb-3 text-sm text-apagado">Órgãos que enviam demandas para a entidade.</p>
          <ul className="divide-y divide-linha-2">
            {orgaos.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0">
                <Caminho>{o.sigla}</Caminho>
                <span className={o.ativo ? "" : "text-apagado line-through"}>{o.nome}</span>
                {!o.ativo && <Selo tom="alerta">Inativo</Selo>}
                {s.eAdmin && (
                  <span className="ml-auto">
                    <BotaoAtivo tabela="orgao_externo" id={o.id} ativo={o.ativo} rotulo={o.sigla} />
                  </span>
                )}
              </li>
            ))}
          </ul>
          {s.eAdmin && (
            <details className="mt-4 rounded-lg border border-dashed border-linha p-4">
              <summary className="cursor-pointer text-sm font-medium text-marca">Novo órgão</summary>
              <Formulario acao={criarOrgao} rotulo="Cadastrar órgão" className="mt-3">
                <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
                  <input name="sigla" required maxLength={51} placeholder="SES/COFIN" aria-label="Sigla do órgão" className={estiloCampo} />
                  <input name="nome" required maxLength={200} placeholder="Nome do órgão" aria-label="Nome do órgão" className={estiloCampo} />
                </div>
              </Formulario>
            </details>
          )}
        </Cartao>
      </div>
    </>
  );
}

export default function PaginaEstrutura() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
