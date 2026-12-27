import type { Metadata } from "next";
import { Suspense } from "react";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Caminho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { type Area, carregarEstrutura } from "@/lib/estrutura";
import { EntidadeDoFormulario } from "@/components/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { FormLinha } from "@/components/form-linha";
import { Organograma } from "@/components/organograma";
import { type Especialidade, listarEspecialidades } from "@/lib/liame";
import { type AreaOrg, hierarquia, montarArvore, rotuloCaixaMaxima } from "@/lib/organograma";
import { todasAsLinhas } from "@/lib/paginacao";
import { criarArea, criarOrgao, criarUnidade, pedirEspecialidade, salvarArea } from "./actions";
import { BotaoAtivo } from "./botao-ativo";
import { BotaoDiretoria } from "./botao-diretoria";
import { SeletorCaixaMaxima } from "./caixa-maxima";
import { SeletorCaixaProtocolo } from "./caixa-protocolo";
import { SeletorEnteUnidade, SeletorProtocoloUnidade } from "./config-unidade";
import { RedistribuirProcessos } from "./redistribuir";
import { criarClienteServidor } from "@/lib/supabase/server";

type Contexto = {
  processos: Map<string, number>;
  destinos: { id: string; caminho: string }[];
  /** Fase 2.5a: especialidade e "ligada a" de cada área, e o catálogo. */
  org: Map<string, AreaOrg>;
  todas: AreaOrg[];
  /** Hierarquia calculada uma vez (opções de "ligada a" de cada área). */
  ligacoes: ReturnType<typeof hierarquia>;
  especialidades: Especialidade[];
  /** Selo "Caixa máxima · N unidades" por área (seção 9 do plano da caixa sem ninguém). */
  caixaMaxima: Map<string, string>;
};
const campoPequeno = `${estiloCampo} w-auto py-1.5`;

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
            <SeloEspecialidade area={ctx.org.get(a.id)} especialidades={ctx.especialidades} />
            {ctx.caixaMaxima.get(a.id) && <Selo tom="neutro">{ctx.caixaMaxima.get(a.id)}</Selo>}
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
          {eAdmin && a.ativa && ctx.org.get(a.id) && (
            <EditarArea area={ctx.org.get(a.id)!} ctx={ctx} />
          )}
        </li>
      ))}
    </ul>
  );
}

function SeloEspecialidade({ area, especialidades }: { area?: AreaOrg; especialidades: Especialidade[] }) {
  if (!area) return null;
  const e = especialidades.find((x) => x.id === area.especialidade_id);
  if (!e) return <Selo tom="neutro">Tema a definir</Selo>;
  return <Selo tom={e.ativa ? "info" : "alerta"}>{`${e.codigo} · ${e.nome}${e.ativa ? "" : " (desativada)"}`}</Selo>;
}

/** Edição da área pela administração (Fase 2.5a): nome, especialidade e "ligada a"; a sigla não muda. */
function EditarArea({ area, ctx }: { area: AreaOrg; ctx: Contexto }) {
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-xs text-marca">Editar nome, tema ou ligação</summary>
      <FormLinha
        chave={`${area.id}-${area.nome}-${area.especialidade_id}-${area.ligada_a_id}`}
        acao={salvarArea}
        ocultos={{ id: area.id }}
        rotulo="Salvar"
        rotuloAcessivel={`Salvar ${area.sigla}`}
        className="mt-2"
      >
        <input name="nome" defaultValue={area.nome} required maxLength={200} aria-label={`Nome de ${area.sigla}`} className={`${campoPequeno} min-w-48 flex-1`} />
        <select name="especialidade_id" defaultValue={area.especialidade_id ?? ""} aria-label={`Tema de ${area.sigla}`} className={campoPequeno}>
          <option value="">A definir</option>
          {ctx.especialidades
            .filter((e) => e.ativa || e.id === area.especialidade_id)
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.codigo} · {e.nome}
              </option>
            ))}
        </select>
        <select name="ligada_a_id" defaultValue={area.ligada_a_id ?? ""} aria-label={`${area.sigla} ligada a`} className={campoPequeno}>
          <option value="">Topo (sem ligação)</option>
          {ctx.ligacoes.opcoes(area).map((o) => (
            <option key={o.id} value={o.id}>
              Ligada a {o.sigla}
            </option>
          ))}
        </select>
      </FormLinha>
    </details>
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
  const s = await obterSessao({ uso: "estrutura" });
  const { unidades, areas, orgaos } = await carregarEstrutura(s.entidade.id);
  const daEntidade = areas.filter((a) => !a.unidade_id);
  // Processos com providências abertas por área (o admin vê todos os da entidade).
  // A contagem vale para o perfil da administração (perfil em uso no banco, Fase 2.2).
  const admin = s.perfisNaEntidade.find((p) => p.papel === "admin_entidade");
  const supabase = await criarClienteServidor(admin?.id);
  // Listas inteiras, página a página (uma entidade grande passa de 1.000 áreas).
  const [abertas, todas, especialidades, pessoas, cmUnidades, cmEntidade, entradaLigada, entes] = await Promise.all([
    admin
      ? todasAsLinhas<{ area_id: string; abertos: number }>((de, ate) =>
          supabase.from("vw_area_processos").select("area_id, abertos").eq("entidade_id", s.entidade.id).order("area_id").range(de, ate),
        )
      : Promise.resolve([]),
    todasAsLinhas<AreaOrg>((de, ate) =>
      supabase
        .from("area")
        .select("id, unidade_id, sigla, nome, e_diretoria, e_diretoria_executiva, ativa, ligada_a_id, especialidade_id")
        .eq("entidade_id", s.entidade.id)
        .order("id")
        .range(de, ate),
    ),
    listarEspecialidades(),
    s.eAdmin
      ? todasAsLinhas<{ area_id: string; pessoas: number }>((de, ate) =>
          supabase.rpc("pessoas_por_area", { p_entidade: s.entidade.id }).order("area_id").range(de, ate),
        )
      : Promise.resolve([]),
    // Caixa máxima de cada unidade e do Corporativo (nula = Diretoria Executiva).
    todasAsLinhas<{ id: string; caixa_maxima_id: string | null; caixa_protocolo_id: string | null; ente_id: string | null }>((de, ate) =>
      supabase.from("unidade").select("id, caixa_maxima_id, caixa_protocolo_id, ente_id").eq("entidade_id", s.entidade.id).order("id").range(de, ate),
    ),
    supabase.from("entidade").select("caixa_maxima_id, caixa_protocolo_id").eq("id", s.entidade.id).maybeSingle(),
    supabase.rpc("entrada_simulada_ligada").then(({ data }) => data === true),
    supabase.from("ente_publico").select("id, sigla, nome").eq("ativo", true).order("sigla").then(({ data }) => (data ?? []) as { id: string; sigla: string; nome: string }[]),
  ]);
  const opcoesEnte = entes.map((e) => ({ id: e.id, rotulo: `${e.sigla} · ${e.nome}` }));
  const configDaUnidade = new Map(cmUnidades.map((u) => [u.id, u]));
  const nomeEnte = (id: string | null) => entes.find((e) => e.id === id)?.sigla ?? "nenhum";
  const dex = todas.find((a) => a.e_diretoria_executiva && a.ativa)?.id ?? null;
  const cmDaUnidade = new Map(cmUnidades.map((u) => [u.id, u.caixa_maxima_id]));
  const cmCorporativo = (cmEntidade.data?.caixa_maxima_id as string | null | undefined) ?? null;
  const protocolo = (cmEntidade.data?.caixa_protocolo_id as string | null | undefined) ?? null;
  const atendidas = new Map<string, { unidades: number; corporativo: boolean }>();
  const atende = (area: string | null, corporativo: boolean) => {
    if (!area) return;
    const x = atendidas.get(area) ?? { unidades: 0, corporativo: false };
    atendidas.set(area, corporativo ? { ...x, corporativo: true } : { ...x, unidades: x.unidades + 1 });
  };
  for (const u of unidades.filter((x) => x.ativa)) atende(cmDaUnidade.get(u.id) ?? dex, false);
  atende(cmCorporativo ?? dex, true);
  const caixaMaxima = new Map(
    [...atendidas].flatMap(([id, n]) => {
      const r = rotuloCaixaMaxima(n.unidades, n.corporativo);
      return r ? [[id, r] as const] : [];
    }),
  );
  // Opções: Corporativo ou a própria unidade, ativa, diferente da diretoria (o banco revalida).
  const corporativasAtivas = areas.filter((a) => !a.unidade_id && a.ativa && a.id !== dex);
  // A caixa configurada que foi desativada continua na lista, marcada (I6 da auditoria do PR #17):
  // o seletor não pode mostrar a Diretoria Executiva como se fosse a escolha atual.
  const opcoesCaixaMaxima = (unidadeId: string | null, atual: string | null) => {
    const lista = [...corporativasAtivas, ...(unidadeId ? areas.filter((a) => a.unidade_id === unidadeId && a.ativa && !a.e_diretoria) : [])].map(
      (a) => ({ id: a.id, caminho: a.caminho, nome: a.nome, inativa: false }),
    );
    const configurada = atual && !lista.some((o) => o.id === atual) ? areas.find((a) => a.id === atual) : undefined;
    return configurada ? [{ id: configurada.id, caminho: configurada.caminho, nome: configurada.nome, inativa: true }, ...lista] : lista;
  };
  const caminhoDaCaixa = (id: string | null) => {
    const a = id ? areas.find((x) => x.id === id) : undefined;
    if (!id) return "Diretoria Executiva (padrão)";
    return a ? `${a.caminho}${a.ativa ? "" : " — desativada · sem recebimento"}` : "?";
  };
  const processos = new Map<string, number>(abertas.map((l) => [l.area_id, l.abertos]));
  const ctx: Contexto = {
    processos,
    destinos: areas.filter((a) => a.disponivel).map((a) => ({ id: a.id, caminho: a.caminho })),
    org: new Map(todas.map((a) => [a.id, a])),
    todas,
    ligacoes: hierarquia(todas),
    especialidades,
    caixaMaxima,
  };
  const contagem = new Map(pessoas.map((p) => [p.area_id, p.pessoas]));

  return (
    // Formulários desta tela levam a entidade em que ela foi aberta (troca em outra aba é recusada).
    <EntidadeDoFormulario id={s.entidade.id}>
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
          {s.eAdmin ? (
            <SeletorCaixaMaxima unidadeId={null} atual={cmCorporativo} opcoes={opcoesCaixaMaxima(null, cmCorporativo)} rotulo={s.entidade.sigla} />
          ) : (
            <p className="mt-4 text-xs text-apagado">Caixa máxima do Corporativo: {caminhoDaCaixa(cmCorporativo)}</p>
          )}
          {/* Protocolo central (entrada simulada): uma caixa do Corporativo, ativa (o banco revalida). */}
          {entradaLigada &&
            (s.eAdmin ? (
              <SeletorCaixaProtocolo atual={protocolo} opcoes={opcoesCaixaMaxima(null, protocolo)} />
            ) : (
              <p className="mt-2 text-xs text-apagado">Protocolo: {caminhoDaCaixa(protocolo)}</p>
            ))}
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
              {u.ativa &&
                (s.eAdmin ? (
                  <SeletorCaixaMaxima
                    unidadeId={u.id}
                    atual={cmDaUnidade.get(u.id) ?? null}
                    opcoes={opcoesCaixaMaxima(u.id, cmDaUnidade.get(u.id) ?? null)}
                    rotulo={u.sigla}
                  />
                ) : (
                  <p className="mt-4 text-xs text-apagado">Caixa máxima: {caminhoDaCaixa(cmDaUnidade.get(u.id) ?? null)}</p>
                ))}
              {s.eAdmin ? (
                <SeletorEnteUnidade unidadeId={u.id} atual={configDaUnidade.get(u.id)?.ente_id ?? null} entes={opcoesEnte} />
              ) : (
                <p className="mt-2 text-xs text-apagado">Ente público: {nomeEnte(configDaUnidade.get(u.id)?.ente_id ?? null)}</p>
              )}
              {u.ativa && entradaLigada && s.eAdmin && (
                <SeletorProtocoloUnidade
                  unidadeId={u.id}
                  atual={configDaUnidade.get(u.id)?.caixa_protocolo_id ?? null}
                  opcoes={areas.filter((a) => a.unidade_id === u.id && a.ativa).map((a) => ({ id: a.id, rotulo: `${a.caminho} · ${a.nome}` }))}
                />
              )}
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
                <select name="ente_id" defaultValue="" aria-label="Ente público da nova unidade" className={`${estiloCampo} sm:col-span-2`}>
                  <option value="">Ente público (escolha depois, se preferir)</option>
                  {opcoesEnte.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.rotulo}
                    </option>
                  ))}
                </select>
              </div>
            </Formulario>
          </Cartao>
        )}

        <Cartao titulo="Organograma">
          <p className="mb-3 text-sm text-apagado">
            Quem está ligado a quem, da entidade às gerências. É informação: não muda quem vê cada processo.
            {s.eAdmin && " Para mudar, use “Editar” em cada área."}
          </p>
          <Organograma arvore={montarArvore(todas, contagem)} especialidades={especialidades} />
        </Cartao>

        {s.eAdmin && (
          <Cartao titulo="Pedir tema novo">
            <p className="mb-3 text-sm text-apagado">
              Os temas são um catálogo único do Liame. Se nenhum serve para uma área, peça à equipe Liame.
            </p>
            <Formulario acao={pedirEspecialidade} rotulo="Enviar pedido" className="space-y-2">
              <input name="nome" required maxLength={80} placeholder="Nome (ex.: Residência Médica)" aria-label="Nome do tema pedido" className={estiloCampo} />
              <textarea name="motivo" required minLength={10} maxLength={500} rows={2} placeholder="Por que a entidade precisa dele" aria-label="Motivo do pedido" className={estiloCampo} />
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
    </EntidadeDoFormulario>
  );
}

export default function PaginaEstrutura() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
