import { carregarRecebimento } from "@/lib/recebimento";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmarAcao } from "@/components/confirmar-acao";
import { Funil } from "@/components/funil/funil";
import { ContasDaEntidade } from "@/components/troca/contas-da-entidade";
import { Cartao, Carregando, Selo } from "@/components/ui";
import { CORPORATIVO, etapaAtual } from "@/lib/funil";
import { carregarImplantacao, rotasDaUnidade } from "@/lib/implantacao";
import type { Administrador } from "@/lib/liame";
import { ROTULO_SITUACAO, TOM_SITUACAO } from "@/lib/painel-implantacao";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import type { ContaDaEntidade } from "@/lib/troca";
import { desativarAdministrador, mudarSituacao } from "../../actions";

export const metadata: Metadata = { title: "Implantação · Ambiente Liame" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const texto = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Conteudo({ params, busca }: { params: Promise<{ id: string }>; busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const b = await busca;
  const supabase = await criarClienteServidor();
  const [dados, admins, teste] = await Promise.all([
    carregarImplantacao(id),
    supabase.rpc("administradores_da_entidade", { p_entidade: id }),
    supabase.rpc("contas_de_teste", { p_entidade: id }),
  ]);
  // Troca de usuário (homologação): nulo com o recurso desligado.
  const contasDeTeste = teste.data as ContaDaEntidade[] | null;
  if (!dados) notFound();
  if (admins.error) throw new Error("Não foi possível carregar os administradores.");
  const { entidade: e, unidades } = dados;
  const etapa = etapaAtual(texto(b.etapa), e.implantacao_etapa);
  const pedido = texto(b.quadro);
  const quadro =
    pedido === CORPORATIVO || unidades.some((u) => u.id === pedido && u.ativa) ? pedido! : (unidades.find((u) => u.ativa)?.id ?? CORPORATIVO);
  if (etapa >= 4 && etapa <= 6) {
    const [rotas, recebimento] = await Promise.all([rotasDaUnidade(id, quadro === CORPORATIVO ? null : quadro), carregarRecebimento(id)]);
    dados.sugeridos = rotas;
    dados.contagem = Object.fromEntries([...recebimento].map(([k, r]) => [k, { cadastradas: r.cadastradas, habilitadas: r.habilitadas }]));
  }
  const administradores = (admins.data ?? []) as Administrador[];
  const ativos = administradores.filter((a) => a.ativo);
  const alvo = (
    <>
      <span className="font-mono">{e.sigla}</span> · {e.nome}
    </>
  );

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href="/liame" className="font-semibold text-marca hover:underline">
          ← Painel das entidades
        </Link>
      </p>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-apagado">Implantação · {e.sigla}</p>
          <h1 className="text-[27px] leading-[1.15] font-extrabold tracking-[-.04em]">{e.nome}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2" data-testid="situacao-entidade">
          <Selo tom={TOM_SITUACAO[e.situacao]}>{ROTULO_SITUACAO[e.situacao]}</Selo>
          {e.situacao === "ativa" && (
            <ConfirmarAcao
              rotulo="Suspender"
              titulo="Suspender a entidade"
              alvo={alvo}
              acao={mudarSituacao}
              ocultos={{ entidade_id: e.id, situacao: "suspensa" }}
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
              ocultos={{ entidade_id: e.id, situacao: "ativa" }}
              confirmarDigitando={e.sigla}
              consequencias={["As pessoas com perfil ativo voltam a entrar e trabalhar normalmente.", "Exige pelo menos um administrador ativo."]}
              testid="reativar-entidade"
            />
          )}
          <Link href={`/liame/registro?entidade=${e.id}`} className="text-sm text-marca hover:underline">
            Registro administrativo
          </Link>
          {dados.entradaLigada && e.situacao !== "suspensa" && (
            <Link href={`/liame/entidades/${e.id}/simular`} className="text-sm text-marca hover:underline">
              Simular envio do órgão
            </Link>
          )}
        </div>
      </div>

      <Funil
        dados={dados}
        etapa={etapa}
        quadro={quadro}
        administradores={
          <Cartao titulo="Administradores confirmados">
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
              <p className="text-sm text-apagado">
                Nenhum administrador confirmado ainda. Marque &quot;Administrador da entidade&quot; no cadastro da pessoa, gere o convite e confirme depois do aceite.
              </p>
            )}
            {ativos.length === 1 && <p className="mt-3 text-xs text-alerta">Só 1 administrador ativo. Recomendado: pelo menos 2.</p>}
          </Cartao>
        }
      />
      {contasDeTeste && (
        <Cartao titulo="Contas de teste (homologação)" className="mt-6">
          <p className="mb-3 text-sm text-apagado">
            A equipe pode entrar como estas contas pelo “Entrar como…”. Uma conta de teste só entra pela troca (não pelo login com senha).
          </p>
          <ContasDaEntidade entidadeId={e.id} contas={contasDeTeste} />
        </Cartao>
      )}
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
