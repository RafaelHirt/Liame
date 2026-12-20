import type { Metadata } from "next";
import { Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { eAtuante, perfilEmUso } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { listarModelos, versoesDoModelo } from "@/lib/ferramentas";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { alterarModelo, ativarModelo, criarModelo } from "./actions";

export const metadata: Metadata = { title: "Modelos de documento" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const ROTULO_TIPO = { despacho: "Despacho", oficio_resposta: "Ofício de resposta" } as const;

/** Campos automáticos (lista fechada; o banco recusa qualquer outro). */
const CAMPOS: [string, string][] = [
  ["{{nup}}", "número do processo"],
  ["{{orgao}}", "órgão de origem"],
  ["{{numero_documento}}", "número do documento recebido"],
  ["{{assunto}}", "assunto"],
  ["{{prazo}}", "prazo final"],
  ["{{unidade}}", "unidade"],
  ["{{area}}", "área em que se está"],
  ["{{responsavel}}", "nome do responsável pela elaboração"],
  ["{{data}}", "data de hoje"],
];

async function Conteudo({ busca }: { busca: Promise<BuscaBruta> }) {
  const como = primeiro((await busca).como);
  const s = await obterSessao();
  // Modelos da área (quem está nela) e institucionais (a administração da entidade).
  const elegiveis = s.perfisNaEntidade.filter((p) => eAtuante(p) || p.papel === "admin_entidade");
  const perfil = elegiveis.find((p) => p.id === como) ?? perfilEmUso(s) ?? elegiveis[0] ?? null;
  if (!perfil) {
    return (
      <>
        <Cabecalho titulo="Modelos de documento" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Modelos são da área em que você está ou da administração da entidade.
        </p>
      </>
    );
  }
  const [modelos, { areas }] = await Promise.all([listarModelos(perfil.id, { gestao: true }), carregarEstrutura(s.entidade.id)]);
  const versoes = await Promise.all(modelos.map((m) => versoesDoModelo(perfil.id, m.id)));
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? `${s.entidade.sigla} (administração)`;
  const eAdmin = perfil.papel === "admin_entidade";

  return (
    <>
      <Cabecalho
        contexto={caminhoDe(perfil)}
        titulo="Modelos de documento"
        descricao="Textos-base para despachos e ofícios de resposta. Usar um modelo só preenche a minuta: quem elabora confere e ajusta. Alterar cria uma versão nova; o que já foi escrito não muda."
      />
      <RegistrarPerfil id={perfil.id} />
      <SeletorAtuacao perfis={elegiveis} atual={perfil} caminhoDe={caminhoDe} href={(id) => `/modelos?como=${id}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Cartao titulo={eAdmin && !perfil.area_id ? "Modelos da entidade" : "Modelos que você gere"}>
          {modelos.length ? (
            <ul className="divide-y divide-linha-2" data-testid="lista-modelos">
              {modelos.map((m, i) => (
                <li key={m.id} className="space-y-2 py-4 first:pt-0 last:pb-0" data-modelo={m.nome}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{m.nome}</p>
                    <Selo tom="info">{ROTULO_TIPO[m.tipo]}</Selo>
                    <Selo>{m.institucional ? "Da entidade" : "Da área"}</Selo>
                    <Selo>Versão {m.versao}</Selo>
                    {!m.ativo && <Selo tom="alerta">Desativado</Selo>}
                  </div>
                  <details>
                    <summary className="cursor-pointer text-xs text-marca">Alterar</summary>
                    <div className="mt-2 space-y-3">
                      {/* key: versão nova = o formulário recomeça com o texto atual. */}
                      <Formulario key={m.versao} acao={alterarModelo} rotulo="Salvar nova versão">
                        <input type="hidden" name="perfil_id" value={perfil.id} />
                        <input type="hidden" name="modelo_id" value={m.id} />
                        <input type="hidden" name="versao" value={m.versao} />
                        <input name="nome" defaultValue={m.nome} maxLength={120} aria-label={`Nome do modelo ${m.nome}`} className={`${estiloCampo} mb-2`} />
                        <textarea name="texto" rows={8} defaultValue={m.texto} aria-label={`Texto do modelo ${m.nome}`} className={estiloCampo} />
                      </Formulario>
                      <Formulario acao={ativarModelo} rotulo={m.ativo ? "Desativar modelo" : "Reativar modelo"}>
                        <input type="hidden" name="perfil_id" value={perfil.id} />
                        <input type="hidden" name="modelo_id" value={m.id} />
                        <input type="hidden" name="ativo" value={String(!m.ativo)} />
                      </Formulario>
                    </div>
                  </details>
                  {(versoes[i]?.length ?? 0) > 1 && (
                    <details className="text-xs text-apagado">
                      <summary className="cursor-pointer">Versões anteriores</summary>
                      <ol className="mt-2 space-y-2">
                        {versoes[i]!.slice(1).map((v) => (
                          <li key={v.versao}>
                            <p>
                              Versão {v.versao} · {v.nome} · {v.criado_nome} · {new Date(v.criado_em).toLocaleString("pt-BR")}
                            </p>
                            <pre className="mt-1 whitespace-pre-wrap rounded bg-papel p-2 font-sans text-tinta-2">{v.texto}</pre>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-apagado">Nenhum modelo ainda.</p>
          )}
        </Cartao>
        <div className="space-y-6">
          <Cartao titulo="Novo modelo">
            <Formulario acao={criarModelo} rotulo="Criar modelo">
              <input type="hidden" name="perfil_id" value={perfil.id} />
              <div className="space-y-2">
                <select name="tipo" defaultValue="despacho" aria-label="Tipo do modelo" className={estiloCampo}>
                  <option value="despacho">Despacho</option>
                  <option value="oficio_resposta">Ofício de resposta</option>
                </select>
                <input name="nome" required maxLength={120} placeholder="Nome do modelo" aria-label="Nome do novo modelo" className={estiloCampo} />
                <textarea name="texto" required rows={8} placeholder="Texto, com campos automáticos" aria-label="Texto do novo modelo" className={estiloCampo} />
                {eAdmin && (
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="institucional" defaultChecked={!perfil.area_id} disabled={!perfil.area_id} />
                    Modelo da entidade (todas as áreas usam)
                    {!perfil.area_id && <input type="hidden" name="institucional" value="on" />}
                  </label>
                )}
              </div>
            </Formulario>
          </Cartao>
          <Cartao titulo="Campos automáticos">
            <ul className="space-y-1 text-xs" data-testid="campos-modelo">
              {CAMPOS.map(([c, d]) => (
                <li key={c}>
                  <code className="rounded bg-papel px-1 font-mono">{c}</code> {d}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-apagado">Não coloque dados pessoais ou de saúde em modelos: eles valem para muitos processos.</p>
          </Cartao>
        </div>
      </div>
    </>
  );
}

export default function PaginaModelos({ searchParams }: PageProps<"/modelos">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
