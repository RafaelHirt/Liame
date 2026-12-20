import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { RegistrarPerfil } from "@/components/perfil-da-tela";
import { SeletorAtuacao } from "@/components/atuacao";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Caminho, Carregando, estiloCampo, Selo } from "@/components/ui";
import { perfilEmUso, perfisAtuantes } from "@/lib/atuacao";
import { somarDias, tomRetorno } from "@/lib/caixa";
import { carregarEstrutura } from "@/lib/estrutura";
import { listarRetornos, type RetornoItem } from "@/lib/processos";
import { formatarDia, hojeISO } from "@/lib/prazo";
import { obterSessao, type Perfil } from "@/lib/sessao";
import { cancelarRetorno, prorrogarRetorno } from "./actions";

export const metadata: Metadata = { title: "Retorno programado" };

type BuscaBruta = Record<string, string | string[] | undefined>;
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function Quadro({ titulo, descricao, testid, dados, limite, hoje, href, outra, acoes }: {
  titulo: string;
  descricao: string;
  testid: string;
  dados: { itens: RetornoItem[]; total: number };
  limite: number;
  hoje: string;
  href: (id: string) => string;
  outra: (r: RetornoItem) => string;
  acoes?: (r: RetornoItem) => ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-cartao border border-linha bg-cartao" aria-labelledby={`${testid}-titulo`} data-testid={testid}>
      <header className="flex items-baseline justify-between gap-3 border-b border-linha-2 px-5 py-3">
        <h2 id={`${testid}-titulo`} className="text-[13px] font-semibold uppercase tracking-wide text-tinta-2">
          {titulo} <span className="font-mono text-apagado">({dados.total})</span>
        </h2>
        <p className="text-xs text-apagado">{descricao}</p>
      </header>
      {dados.itens.length ? (
        <ul className="divide-y divide-linha-2">
          {dados.itens.map((r) => (
            <li key={r.id} className="px-5 py-3" data-nup={r.nup}>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={href(r.processo_id)} prefetch={false} className="font-mono text-info hover:underline">
                  {r.nup}
                </Link>
                <Caminho>{outra(r)}</Caminho>
                <Selo tom={tomRetorno(r.data, hoje)}>
                  {r.data < hoje ? "Vencido em" : "Até"} {formatarDia(r.data)}
                </Selo>
              </div>
              <p className="mt-0.5 text-sm">{r.assunto}</p>
              {acoes?.(r)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-apagado">Nenhum retorno programado.</p>
      )}
      {dados.total > limite && (
        <p className="border-t border-linha-2 px-5 py-3 text-xs text-apagado">
          Mostrando os {limite} mais urgentes de {dados.total}.
        </p>
      )}
    </section>
  );
}

async function Retornos({ busca }: { busca: Promise<BuscaBruta> }) {
  const b = await busca;
  const como = primeiro(b.como);
  const s = await obterSessao();
  const perfil = perfilEmUso(s, como);
  const atuantes = perfisAtuantes(s);

  if (!perfil?.area_id) {
    return (
      <>
        <Cabecalho titulo="Retorno programado" contexto={s.entidade.sigla} />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info" data-testid="sem-area">
          Você não está em nenhuma área. O retorno programado é da área em que você está.
        </p>
      </>
    );
  }

  const hoje = hojeISO();
  const [quadros, { areas }] = await Promise.all([listarRetornos(s.entidade.id, perfil.id, perfil.area_id), carregarEstrutura(s.entidade.id)]);
  const caminhoDe = (p: Perfil) => areas.find((a) => a.id === p.area_id)?.caminho ?? s.entidade.sigla;
  const hrefProcesso = (id: string) =>
    `/processos/${id}?${new URLSearchParams({ como: perfil.id, volta: `/retornos?como=${perfil.id}` })}`;
  const ocultos = (r: RetornoItem) => (
    <>
      <input type="hidden" name="perfil_id" value={perfil.id} />
      <input type="hidden" name="retorno_id" value={r.id} />
    </>
  );

  return (
    <>
      <Cabecalho
        contexto={caminhoDe(perfil)}
        titulo="Retorno programado"
        descricao="Prazos internos para devolver o processo a quem enviou. Quem deu o prazo pode prorrogá-lo ou cancelá-lo."
      />
      <RegistrarPerfil id={perfil.id} />
      <SeletorAtuacao perfis={atuantes} atual={perfil} caminhoDe={caminhoDe} href={(id) => `/retornos?como=${id}`} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Quadro
          titulo="Para devolver"
          descricao="Sua área deve devolver"
          testid="para-devolver"
          dados={quadros.paraDevolver}
          limite={quadros.limite}
          hoje={hoje}
          href={hrefProcesso}
          outra={(r) => `para ${r.origem_caminho}`}
        />
        <Quadro
          titulo="Aguardando retorno"
          descricao="Outras áreas devem à sua"
          testid="aguardando"
          dados={quadros.aguardando}
          limite={quadros.limite}
          hoje={hoje}
          href={hrefProcesso}
          outra={(r) => `com ${r.destino_caminho}`}
          acoes={(r) => (
            <div className="mt-2 flex flex-wrap items-start gap-4">
              <Formulario acao={prorrogarRetorno} rotulo="Prorrogar" className="flex flex-wrap items-end gap-2 [&>div]:mt-0">
                {ocultos(r)}
                <input
                  type="date"
                  name="data"
                  required
                  min={somarDias(hoje, 1)}
                  aria-label={`Nova data do retorno de ${r.nup}`}
                  className={`${estiloCampo} w-auto`}
                />
              </Formulario>
              <Formulario acao={cancelarRetorno} rotulo="Cancelar retorno" className="[&>div]:mt-0">
                {ocultos(r)}
              </Formulario>
            </div>
          )}
        />
      </div>
    </>
  );
}

export default function PaginaRetornos({ searchParams }: PageProps<"/retornos">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Retornos busca={searchParams} />
    </Suspense>
  );
}
