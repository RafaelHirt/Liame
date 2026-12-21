import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmarAcao } from "@/components/confirmar-acao";
import { FormLinha } from "@/components/form-linha";
import { Formulario } from "@/components/formulario";
import { Organograma } from "@/components/organograma";
import { Cabecalho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { carregarEntidade, type Especialidade } from "@/lib/liame";
import { type AreaOrg, hierarquia, montarArvore } from "@/lib/organograma";
import { progressoPainel, ROTULO_SITUACAO, soFaltaAdministrador, TOM_SITUACAO } from "@/lib/painel-implantacao";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import {
  alternarAtivoLiame,
  criarAreaLiame,
  criarUnidadeLiame,
  desativarAdministrador,
  mudarSituacao,
  salvarAreaLiame,
} from "../../actions";

export const metadata: Metadata = { title: "Entidade · Ambiente Liame" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const campoPequeno = `${estiloCampo} w-auto py-1.5`;

function SelectEspecialidade({ especialidades, atual, rotulo }: { especialidades: Especialidade[]; atual: string | null; rotulo: string }) {
  return (
    <select name="especialidade_id" defaultValue={atual ?? ""} aria-label={rotulo} className={campoPequeno}>
      <option value="">A definir</option>
      {especialidades
        .filter((e) => e.ativa || e.id === atual)
        .map((e) => (
          <option key={e.id} value={e.id}>
            {e.codigo} · {e.nome}
            {e.ativa ? "" : " (desativada)"}
          </option>
        ))}
    </select>
  );
}

function SelectLigacao({ opcoes, atual, rotulo }: { opcoes: AreaOrg[]; atual: string | null; rotulo: string }) {
  return (
    <select name="ligada_a_id" defaultValue={atual ?? ""} aria-label={rotulo} className={campoPequeno}>
      <option value="">Topo (sem ligação)</option>
      {opcoes.map((a) => (
        <option key={a.id} value={a.id}>
          Ligada a {a.sigla}
        </option>
      ))}
    </select>
  );
}

async function Conteudo({ params, busca }: { params: Promise<{ id: string }>; busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const b = await busca;
  const unidadeParam = typeof b.unidade === "string" && UUID.test(b.unidade) ? b.unidade : null;
  const dados = await carregarEntidade(id, unidadeParam);
  if (!dados) notFound();
  const { entidade: e, painel, unidades, unidade, areas, especialidades, administradores, pessoas } = dados;
  const progresso = progressoPainel(painel);
  const corporativas = areas.filter((a) => a.unidade_id === null);
  const ligacoes = hierarquia(areas);
  const daUnidade = unidade ? areas.filter((a) => a.unidade_id === unidade.id) : [];
  const ativos = administradores.filter((a) => a.ativo);
  const alvo = (
    <>
      <span className="font-mono">{e.sigla}</span> · {e.nome}
    </>
  );
  const base = { entidade_id: e.id };

  // Função de renderização (não componente): usa os dados já carregados nesta página.
  const tabelaAreas = (lista: AreaOrg[], titulo: string) => (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-tinta-2">{titulo}</h3>
      {lista.length ? (
        <ul className="divide-y divide-linha-2 rounded-lg border border-linha">
          {lista.map((a) => (
            <li key={a.id} className="space-y-2 px-3 py-2.5" data-area={a.sigla}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold">{a.sigla}</span>
                {a.e_diretoria && <Selo tom="marca">Diretoria</Selo>}
                {!a.ativa && <Selo tom="alerta">Inativa</Selo>}
                <span className="text-xs text-apagado">{pessoas.get(a.id) ?? 0} pessoas</span>
                <span className="ml-auto">
                  <FormLinha
                    acao={alternarAtivoLiame}
                    ocultos={{ ...base, tabela: "area", id: a.id, ativo: String(!a.ativa) }}
                    rotulo={a.ativa ? "Desativar" : "Reativar"}
                    rotuloAcessivel={`${a.ativa ? "Desativar" : "Reativar"} ${a.sigla}`}
                  />
                </span>
              </div>
              <FormLinha chave={`${a.id}-${a.nome}-${a.especialidade_id}-${a.ligada_a_id}`} acao={salvarAreaLiame} ocultos={{ ...base, id: a.id }} rotulo="Salvar" rotuloAcessivel={`Salvar ${a.sigla}`}>
                <input name="nome" defaultValue={a.nome} required maxLength={200} aria-label={`Nome de ${a.sigla}`} className={`${campoPequeno} min-w-40 flex-1`} />
                <SelectEspecialidade especialidades={especialidades} atual={a.especialidade_id} rotulo={`Especialidade de ${a.sigla}`} />
                <SelectLigacao opcoes={ligacoes.opcoes(a)} atual={a.ligada_a_id} rotulo={`${a.sigla} ligada a`} />
              </FormLinha>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-apagado">Nenhuma área.</p>
      )}
    </div>
  );

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href="/liame" className="text-marca hover:underline">
          ← Painel das entidades
        </Link>
      </p>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Cabecalho contexto={`Entidade · ${e.sigla}`} titulo={e.nome} />
        <div className="flex flex-wrap items-center gap-2" data-testid="situacao-entidade">
          <Selo tom={TOM_SITUACAO[e.situacao]}>{ROTULO_SITUACAO[e.situacao]}</Selo>
          {e.situacao === "implantacao" && progresso.faltam.length === 0 && (
            <ConfirmarAcao
              rotulo="Ativar entidade"
              titulo="Ativar a entidade"
              alvo={alvo}
              tom="marca"
              acao={mudarSituacao}
              ocultos={{ ...base, situacao: "ativa" }}
              consequencias={[
                "Todas as pessoas com perfil ativo passam a entrar e trabalhar no Liame da entidade.",
                "A partir daqui a entidade só sai de ativa por suspensão, com justificativa.",
              ]}
              testid="ativar-entidade"
            />
          )}
          {e.situacao === "ativa" && (
            <ConfirmarAcao
              rotulo="Suspender"
              titulo="Suspender a entidade"
              alvo={alvo}
              acao={mudarSituacao}
              ocultos={{ ...base, situacao: "suspensa" }}
              confirmarDigitando={e.sigla}
              consequencias={[
                "Ninguém da entidade entra mais no Liame, nem quem já está logado (vale na próxima ação de cada pessoa).",
                "Processos, prazos e documentos ficam preservados; nada é apagado.",
                "A equipe Liame continua vendo só a estrutura. Reativar exige nova justificativa.",
              ]}
              testid="suspender-entidade"
            />
          )}
          {e.situacao === "suspensa" && (
            <ConfirmarAcao
              rotulo="Reativar"
              titulo="Reativar a entidade"
              alvo={alvo}
              tom="marca"
              acao={mudarSituacao}
              ocultos={{ ...base, situacao: "ativa" }}
              confirmarDigitando={e.sigla}
              consequencias={["As pessoas com perfil ativo voltam a entrar e trabalhar normalmente.", "Exige pelo menos um administrador ativo."]}
              testid="reativar-entidade"
            />
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          <Cartao titulo="Unidades">
            <nav aria-label="Unidade em exibição" className="mb-4 flex flex-wrap gap-2">
              {unidades.map((u) => (
                <Link
                  key={u.id}
                  href={`/liame/entidades/${e.id}?unidade=${u.id}`}
                  aria-current={u.id === unidade?.id ? "true" : undefined}
                  className="rounded-full border border-linha px-3 py-1 font-mono text-xs aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white"
                >
                  {u.sigla}
                  {!u.ativa && <span className="ml-1 font-sans opacity-70">(inativa)</span>}
                </Link>
              ))}
              {!unidades.length && <p className="text-sm text-apagado">Nenhuma unidade. Comece cadastrando a primeira (hospital, UPA…).</p>}
            </nav>
            {unidade && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-papel px-3 py-2 text-sm">
                <span>
                  <span className="font-mono font-semibold">{unidade.sigla}</span> · {unidade.nome}
                  {b.criada === "1" && unidade.id === unidadeParam && (
                    <span role="status" className="ml-2 text-marca">
                      Unidade criada. Agora cadastre a diretoria dela.
                    </span>
                  )}
                </span>
                <FormLinha
                  acao={alternarAtivoLiame}
                  ocultos={{ ...base, tabela: "unidade", id: unidade.id, ativo: String(!unidade.ativa) }}
                  rotulo={unidade.ativa ? "Desativar unidade" : "Reativar unidade"}
                />
              </div>
            )}
            <details className="rounded-lg border border-dashed border-linha p-3" open={!unidades.length}>
              <summary className="cursor-pointer text-sm font-medium text-marca">Nova unidade</summary>
              <Formulario acao={criarUnidadeLiame} rotulo="Criar unidade" className="mt-3">
                <input type="hidden" name="entidade_id" value={e.id} />
                <div className="grid gap-2 sm:grid-cols-[120px_1fr]">
                  <input name="sigla" required maxLength={12} placeholder="Sigla" aria-label="Sigla da nova unidade" className={`${estiloCampo} font-mono uppercase`} />
                  <input name="nome" required maxLength={200} placeholder="Nome (hospital, UPA…)" aria-label="Nome da nova unidade" className={estiloCampo} />
                </div>
              </Formulario>
            </details>
          </Cartao>

          <Cartao titulo={unidade ? `Áreas · corporativas e ${unidade.sigla}` : "Áreas corporativas"}>
            <div className="space-y-5">
              {tabelaAreas(corporativas, `Corporativas (nível da entidade ${e.sigla})`)}
              {unidade && tabelaAreas(daUnidade, `Unidade ${unidade.sigla}`)}
              {/* Em implantação fica aberto: cria várias áreas seguidas, sem reabrir a cada uma. */}
              <details className="rounded-lg border border-dashed border-linha p-3" open={areas.length === 0 || e.situacao === "implantacao"}>
                <summary className="cursor-pointer text-sm font-medium text-marca">Nova área</summary>
                {/* key: com a unidade nova (ou outra em exibição), o formulário remonta já nela. */}
                <Formulario key={unidade?.id ?? "corporativa"} acao={criarAreaLiame} rotulo="Criar área" className="mt-3 space-y-2">
                  <input type="hidden" name="entidade_id" value={e.id} />
                  <div className="grid gap-2 sm:grid-cols-[1fr_120px_2fr]">
                    <select name="unidade_id" defaultValue={unidade?.id ?? ""} aria-label="Onde fica a área" className={estiloCampo}>
                      <option value="">Corporativa ({e.sigla})</option>
                      {/* Só a unidade em exibição: as ligações oferecidas são dela (outra unidade, escolha no alto). */}
                      {unidade?.ativa && <option value={unidade.id}>Unidade {unidade.sigla}</option>}
                    </select>
                    <input name="sigla" required maxLength={12} placeholder="Sigla" aria-label="Sigla da nova área" className={`${estiloCampo} font-mono uppercase`} />
                    <input name="nome" required maxLength={200} placeholder="Nome da área" aria-label="Nome da nova área" className={estiloCampo} />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <SelectEspecialidade especialidades={especialidades} atual={null} rotulo="Especialidade da nova área" />
                    <SelectLigacao opcoes={ligacoes.opcoes({ id: "", unidade_id: unidade?.id ?? null })} atual={null} rotulo="Nova área ligada a" />
                    <label className="flex items-center gap-2 text-sm text-tinta-2">
                      <input type="checkbox" name="e_diretoria" /> Diretoria da unidade
                    </label>
                  </div>
                  <p className="text-xs text-apagado">Para criar em outra unidade, escolha-a no alto da tela. O banco confere as regras do organograma.</p>
                </Formulario>
              </details>
            </div>
          </Cartao>

          <Cartao titulo={unidade ? `Organograma · corporativas e ${unidade.sigla}` : "Organograma"}>
            <Organograma arvore={montarArvore(areas, pessoas)} especialidades={especialidades} />
            {unidades.length > 1 && <p className="mt-3 text-xs text-apagado">Escolha outra unidade acima para ver o organograma dela (carregado por unidade).</p>}
          </Cartao>
        </div>

        <div className="space-y-6">
          <Cartao titulo="Painel de implantação">
            <div data-testid="painel-implantacao">
              <div className="mb-1 flex items-baseline justify-between">
                <span className="text-2xl font-semibold tabular-nums">{progresso.percentual}%</span>
                <span className="text-xs text-apagado">
                  {progresso.feitos} de {progresso.total} obrigatórios
                </span>
              </div>
              <div className="mb-4 h-2 overflow-hidden rounded-full bg-linha-2" role="progressbar" aria-valuenow={progresso.percentual} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso da implantação">
                <div className="h-full rounded-full bg-marca" style={{ width: `${progresso.percentual}%` }} />
              </div>
              <ul className="space-y-2 text-sm">
                {painel.map((i) => (
                  <li key={i.etapa} className="flex items-start gap-2" data-etapa={i.etapa} data-ok={i.ok ? "sim" : "nao"}>
                    <span aria-hidden className={`mt-0.5 ${i.ok ? "text-marca" : i.obrigatoria ? "text-alerta" : "text-apagado"}`}>
                      {i.ok ? "✓" : "○"}
                    </span>
                    <span className="min-w-0">
                      {i.rotulo}
                      {!i.obrigatoria && <span className="text-apagado"> (opcional)</span>}
                      {i.detalhe && <span className="block text-xs text-apagado">{i.detalhe}</span>}
                    </span>
                    <span className="sr-only">{i.ok ? "concluído" : "pendente"}</span>
                  </li>
                ))}
              </ul>
              {e.situacao === "implantacao" && soFaltaAdministrador(painel) && (
                <p className="mt-4 rounded-lg bg-info-suave px-3 py-2 text-sm text-info" data-testid="so-falta-administrador">
                  Estrutura pronta. Falta só o administrador da entidade: o convite com confirmação da equipe chega na próxima etapa (2.5b).
                </p>
              )}
            </div>
          </Cartao>

          <Cartao titulo="Administradores">
            {administradores.length ? (
              <ul className="space-y-2">
                {administradores.map((a) => (
                  <li key={a.perfil_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className={a.ativo ? "" : "text-apagado line-through"}>{a.nome}</span>
                    {a.ativo ? (
                      <ConfirmarAcao
                        rotulo="Desativar (emergência)"
                        titulo="Procedimento emergencial: desativar administrador"
                        alvo={
                          <>
                            {alvo}
                            <span className="block text-sm font-normal">Administrador: {a.nome}</span>
                          </>
                        }
                        acao={desativarAdministrador}
                        ocultos={{ perfil_id: a.perfil_id }}
                        confirmarDigitando={e.sigla}
                        consequencias={[
                          "A pessoa perde o acesso de administração na próxima ação.",
                          ativos.length === 1
                            ? "Era o último administrador ativo: a entidade fica sem administrador até a equipe confirmar um substituto."
                            : "Os demais administradores continuam ativos.",
                          "Use só se a pessoa saiu ou a conta foi comprometida. O procedimento fica no registro administrativo.",
                        ]}
                      />
                    ) : (
                      <Selo tom="neutro">Inativo</Selo>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-apagado">Nenhum administrador ainda.</p>
            )}
            {ativos.length === 1 && <p className="mt-3 text-xs text-alerta">Só 1 administrador ativo. Recomendado: pelo menos 2.</p>}
          </Cartao>

          <p className="text-xs text-apagado">
            Criada em {new Date(e.criado_em).toLocaleDateString("pt-BR")}. Toda alteração vai para o{" "}
            <Link href={`/liame/registro?entidade=${e.id}`} className="text-marca hover:underline">
              registro administrativo
            </Link>
            .
          </p>
        </div>
      </div>
    </>
  );
}

export default function PaginaEntidade({ params, searchParams }: PageProps<"/liame/entidades/[id]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo params={params} busca={searchParams} />
    </Suspense>
  );
}
