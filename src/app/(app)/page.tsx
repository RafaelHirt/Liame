import { Suspense } from "react";
import { Cabecalho, Caminho, Carregando, Cartao, Selo } from "@/components/ui";
import { carregarEstrutura } from "@/lib/estrutura";
import { formatarData, ROTULO_PAPEL } from "@/lib/formato";
import { obterSessao } from "@/lib/sessao";

async function Conteudo() {
  const s = await obterSessao();
  const { unidades, areas, orgaos } = await carregarEstrutura(s.entidade.id);
  const caminhoDe = (areaId: string | null) => areas.find((a) => a.id === areaId)?.caminho;
  const unidadeDe = (id: string | null) => unidades.find((u) => u.id === id)?.sigla;
  const orgaoDe = (id: string | null) => orgaos.find((o) => o.id === id)?.sigla;

  return (
    <>
      <Cabecalho
        contexto={`${s.entidade.sigla} · ${formatarData(new Date())}`}
        titulo={`Olá, ${s.nome.split(" ")[0]}`}
        descricao="Aqui você vai acompanhar as demandas do Ente Público da sua entidade. Nesta primeira versão estão prontos o acesso por perfil e o cadastro da estrutura."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Cartao titulo="Seus perfis" className="lg:col-span-2">
          <ul className="divide-y divide-linha-2" data-testid="perfis">
            {s.perfisNaEntidade.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="font-medium">{ROTULO_PAPEL[p.papel]}</p>
                  <p className="text-sm text-apagado">
                    {p.papel === "ente_publico"
                      ? `Envia demandas como ${orgaoDe(p.orgao_id) ?? "órgão externo"}`
                      : p.papel === "monitor_liame"
                        ? "Acompanha as unidades atribuídas pela Liame"
                        : p.papel === "admin_entidade"
                          ? "Gerencia unidades, áreas e perfis"
                          : "Recebe e trata processos"}
                  </p>
                </div>
                {caminhoDe(p.area_id) ? (
                  <Caminho>{caminhoDe(p.area_id)}</Caminho>
                ) : p.unidade_id ? (
                  <Caminho>{`${s.entidade.sigla}/${unidadeDe(p.unidade_id)}`}</Caminho>
                ) : (
                  <Caminho>{s.entidade.sigla}</Caminho>
                )}
              </li>
            ))}
          </ul>
        </Cartao>
        <Cartao titulo="Estrutura">
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              ["Unidades", unidades.length],
              ["Áreas", areas.length],
              ["Órgãos", orgaos.length],
            ].map(([rotulo, n]) => (
              <div key={rotulo as string} className="rounded-lg bg-papel py-3">
                <dt className="text-xs text-apagado">{rotulo}</dt>
                <dd className="text-2xl font-semibold">{n}</dd>
              </div>
            ))}
          </dl>
        </Cartao>
      </div>
      <Cartao titulo="Próximas entregas" className="mt-6">
        <ul className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Fase 2", "Tramitação: autuar, tramitar, concluir e responder, com prazos"],
            ["Fase 3", "IA lê o ofício e sugere área, prazo e resposta"],
            ["Fase 4", "Huddle do monitor e painel da diretoria"],
            ["Fase 5–6", "Aprendizado com respostas e entrada por e-mail"],
          ].map(([fase, texto]) => (
            <li key={fase} className="rounded-lg border border-linha-2 p-3">
              <Selo tom="info">{fase}</Selo>
              <p className="mt-2 text-tinta-2">{texto}</p>
            </li>
          ))}
        </ul>
      </Cartao>
    </>
  );
}

export default function PaginaInicio() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
