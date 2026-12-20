import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { Formulario } from "@/components/formulario";
import { ESTILO_COR, SeloMarcador } from "@/components/marcador";
import { Cabecalho, Carregando, Cartao, estiloCampo, Selo } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { carregarEstrutura } from "@/lib/estrutura";
import { CORES_MARCADOR, type CorMarcador, listarMarcadores } from "@/lib/ferramentas";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { alterarMarcador, ativarMarcador, criarMarcador } from "./actions";

export const metadata: Metadata = { title: "Marcadores da área" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Escolha de cor da paleta fixa: cada opção mostra a cor e o nome. */
function Paleta({ atual, nome }: { atual?: CorMarcador; nome: string }) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">Cor do marcador {nome}</legend>
      {CORES_MARCADOR.map((c) => (
        <label key={c} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs has-[:checked]:ring-2 has-[:checked]:ring-tinta ${ESTILO_COR[c].selo}`}>
          <input type="radio" name="cor" value={c} defaultChecked={c === (atual ?? "azul")} className="sr-only" />
          <span aria-hidden className={`size-2 rounded-full ${ESTILO_COR[c].ponto}`} />
          {ESTILO_COR[c].rotulo}
        </label>
      ))}
    </fieldset>
  );
}

async function Conteudo({ busca }: { busca: Promise<BuscaBruta> }) {
  const como = primeiro((await busca).como);
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  if (!perfil?.area_id) {
    return (
      <>
        <Cabecalho titulo="Marcadores da área" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Marcadores são da área em que você está. Você não está em nenhuma área.
        </p>
      </>
    );
  }
  const [marcadores, { areas }] = await Promise.all([listarMarcadores(perfil.id, true), carregarEstrutura(s.entidade.id)]);
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;

  return (
    <>
      <Cabecalho
        contexto={caminhoDe(perfil)}
        titulo="Marcadores da área"
        descricao="Etiquetas da sua área para organizar os processos (só a área vê). Desativar tira o marcador dos processos; o histórico de cada processo continua com o nome e a cor da época."
      />
      <RegistrarPerfil id={perfil.id} />
      <SeletorAtuacao perfis={perfisAtuantes(s)} atual={perfil} caminhoDe={caminhoDe} href={(id) => `/marcadores?como=${id}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Cartao titulo="Marcadores">
          {marcadores.length ? (
            <ul className="divide-y divide-linha-2" data-testid="lista-marcadores">
              {marcadores.map((m) => (
                <li key={m.id} className="space-y-2 py-3 first:pt-0 last:pb-0" data-marcador-gestao={m.nome}>
                  <div className="flex flex-wrap items-center gap-2">
                    <SeloMarcador nome={m.nome} cor={m.cor} />
                    {!m.ativo && <Selo tom="alerta">Desativado</Selo>}
                    <span className="text-xs text-apagado">
                      {m.em_uso === 1 ? "1 processo" : `${m.em_uso} processos`}
                    </span>
                    {m.em_uso > 0 && (
                      <Link href={`/processos?${new URLSearchParams({ como: perfil.id, marcador: m.id })}`} className="text-xs text-marca hover:underline">
                        Ver no Controle
                      </Link>
                    )}
                  </div>
                  <details>
                    <summary className="cursor-pointer text-xs text-marca">Alterar</summary>
                    <div className="mt-2 space-y-3">
                      <Formulario key={`${m.nome}:${m.cor}`} acao={alterarMarcador} rotulo="Salvar marcador">
                        <input type="hidden" name="perfil_id" value={perfil.id} />
                        <input type="hidden" name="marcador_id" value={m.id} />
                        <input name="nome" defaultValue={m.nome} maxLength={40} aria-label={`Nome do marcador ${m.nome}`} className={`${estiloCampo} mb-2`} />
                        <Paleta atual={m.cor} nome={m.nome} />
                      </Formulario>
                      <Formulario acao={ativarMarcador} rotulo={m.ativo ? "Desativar marcador" : "Reativar marcador"}>
                        <input type="hidden" name="perfil_id" value={perfil.id} />
                        <input type="hidden" name="marcador_id" value={m.id} />
                        <input type="hidden" name="ativo" value={String(!m.ativo)} />
                      </Formulario>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-apagado">A área ainda não tem marcadores.</p>
          )}
        </Cartao>
        <Cartao titulo="Novo marcador">
          <Formulario acao={criarMarcador} rotulo="Criar marcador">
            <input type="hidden" name="perfil_id" value={perfil.id} />
            <input name="nome" required maxLength={40} placeholder="Nome (ex.: Aguardando SES)" aria-label="Nome do novo marcador" className={`${estiloCampo} mb-2`} />
            <Paleta nome="novo" />
          </Formulario>
          <p className="mt-3 text-xs text-apagado">A cor sempre aparece junto com o nome.</p>
        </Cartao>
      </div>
    </>
  );
}

export default function PaginaMarcadores({ searchParams }: PageProps<"/marcadores">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
