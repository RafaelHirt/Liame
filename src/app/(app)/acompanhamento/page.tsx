import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SeletorAtuacao } from "@/components/atuacao";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Caminho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { type Acompanhamento, listarAcompanhamentos, listarGrupos } from "@/lib/ferramentas";
import { formatarDia, hojeISO, situacao } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { alterarGrupo, criarGrupo } from "./actions";

export const metadata: Metadata = { title: "Acompanhamento especial" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Conteudo({ busca }: { busca: Promise<BuscaBruta> }) {
  const como = primeiro((await busca).como);
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  if (!perfil?.area_id) {
    return (
      <>
        <Cabecalho titulo="Acompanhamento especial" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          O acompanhamento especial é da área em que você está. Você não está em nenhuma área.
        </p>
      </>
    );
  }
  const [lista, grupos, { areas }] = await Promise.all([
    listarAcompanhamentos(perfil.id),
    listarGrupos(perfil.id),
    carregarEstrutura(s.entidade.id),
  ]);
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;
  const hoje = hojeISO();
  const porGrupo = new Map<string, Acompanhamento[]>();
  for (const a of lista) {
    const chave = a.grupo_nome ?? "Sem grupo";
    porGrupo.set(chave, [...(porGrupo.get(chave) ?? []), a]);
  }
  const href = (id: string) => (como ? `/processos/${id}?como=${como}` : `/processos/${id}`);

  return (
    <>
      <Cabecalho
        contexto={caminhoDe(perfil)}
        titulo="Acompanhamento especial"
        descricao="Processos que a sua área quer seguir, abertos ou não nela. Não dá acesso a nada: se a área deixar de ver um processo, ele some daqui."
      />
      <SeletorAtuacao perfis={perfisAtuantes(s)} atual={perfil} caminhoDe={caminhoDe} href={(id) => `/acompanhamento?como=${id}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6" data-testid="acompanhados">
          {lista.length === 0 && (
            <Cartao>
              <p className="text-sm text-apagado">Nenhum processo em acompanhamento. Use “Acompanhar” na tela do processo.</p>
            </Cartao>
          )}
          {[...porGrupo].map(([grupo, itens]) => (
            <Cartao key={grupo} titulo={`${grupo} (${itens.length})`}>
              <ul className="divide-y divide-linha-2">
                {itens.map((a) => {
                  const sit = situacao(a.prazo, a.concluido_em, hoje);
                  return (
                    <li key={a.processo_id} className="py-3 first:pt-0 last:pb-0" data-nup={a.nup}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={href(a.processo_id)} prefetch={false} className="font-mono text-info hover:underline">
                          {a.nup}
                        </Link>
                        <Selo tom={sit.tom}>{a.concluido_em ? sit.rotulo : `Prazo ${formatarDia(a.prazo)}`}</Selo>
                        {a.retornos > 0 && <Selo tom="info">{a.retornos === 1 ? "1 retorno pendente" : `${a.retornos} retornos pendentes`}</Selo>}
                        {a.grupo_ativo === false && <Selo tom="alerta">Grupo desativado</Selo>}
                      </div>
                      <p className="mt-0.5 text-sm">{a.assunto}</p>
                      {a.abertas.length > 0 && (
                        <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-apagado">
                          Com: {a.abertas.map((c) => <Caminho key={c}>{c}</Caminho>)}
                        </p>
                      )}
                      {a.observacao && <p className="mt-1 text-xs text-apagado">{a.observacao}</p>}
                    </li>
                  );
                })}
              </ul>
            </Cartao>
          ))}
        </div>
        <div className="space-y-6">
          <Cartao titulo="Grupos da área">
            {grupos.length ? (
              <ul className="space-y-3" data-testid="grupos">
                {grupos.map((g) => (
                  <li key={g.id} data-grupo={g.nome}>
                    <Formulario key={`${g.nome}:${g.ativo}`} acao={alterarGrupo} rotulo="Salvar grupo">
                      <input type="hidden" name="perfil_id" value={perfil.id} />
                      <input type="hidden" name="grupo_id" value={g.id} />
                      <input name="nome" defaultValue={g.nome} maxLength={60} aria-label={`Nome do grupo ${g.nome}`} className={estiloCampo} />
                      <label className="mt-1 flex items-center gap-2 text-xs">
                        <select name="ativo" defaultValue={String(g.ativo)} aria-label={`Situação do grupo ${g.nome}`} className={estiloCampo}>
                          <option value="true">Ativo</option>
                          <option value="false">Desativado (os processos continuam nele)</option>
                        </select>
                      </label>
                    </Formulario>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-apagado">Sem grupos.</p>
            )}
          </Cartao>
          <Cartao titulo="Novo grupo">
            <Formulario acao={criarGrupo} rotulo="Criar grupo">
              <input type="hidden" name="perfil_id" value={perfil.id} />
              <input name="nome" required maxLength={60} placeholder="Ex.: Auditoria do TCE" aria-label="Nome do novo grupo" className={estiloCampo} />
            </Formulario>
          </Cartao>
        </div>
      </div>
    </>
  );
}

export default function PaginaAcompanhamento({ searchParams }: PageProps<"/acompanhamento">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
