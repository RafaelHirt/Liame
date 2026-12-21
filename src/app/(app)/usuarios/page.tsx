import type { Metadata } from "next";
import { Suspense } from "react";
import { Cabecalho, Caminho, Carregando, Cartao, Selo } from "@/components/ui";
import { carregarEstrutura } from "@/lib/estrutura";
import { formatarData, ROTULO_PAPEL, type Papel } from "@/lib/formato";
import { EntidadeDoFormulario } from "@/components/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { AcoesPerfil } from "./acoes-perfil";

export const metadata: Metadata = { title: "Usuários e perfis" };

type Linha = {
  id: string;
  papel: Papel;
  nome_exibicao: string;
  unidade_id: string | null;
  area_id: string | null;
  orgao_id: string | null;
  ativo: boolean;
  criado_em: string;
};

async function Conteudo() {
  const s = await obterSessao({ uso: "estrutura" });
  if (!s.eAdmin) {
    return (
      <>
        <Cabecalho contexto={s.entidade.sigla} titulo="Usuários e perfis" />
        <p className="rounded-lg bg-info-suave px-4 py-3 text-sm text-info">
          Só a administração da entidade vê os perfis de todos. Seus perfis estão na página inicial.
        </p>
      </>
    );
  }
  const supabase = await criarClienteServidor();
  const [{ data, error }, { unidades, areas, orgaos }] = await Promise.all([
    supabase
      .from("perfil")
      .select("id, papel, nome_exibicao, unidade_id, area_id, orgao_id, ativo, criado_em")
      .eq("entidade_id", s.entidade.id)
      .order("nome_exibicao"),
    carregarEstrutura(s.entidade.id),
  ]);
  if (error) throw new Error("Não foi possível carregar os perfis.");
  const linhas = (data ?? []) as Linha[];
  const disponiveis = areas.filter((a) => a.disponivel).map((a) => ({ id: a.id, caminho: a.caminho }));
  const lotacao = (l: Linha) =>
    areas.find((a) => a.id === l.area_id)?.caminho ??
    (l.unidade_id ? `${s.entidade.sigla}/${unidades.find((u) => u.id === l.unidade_id)?.sigla}` : null) ??
    orgaos.find((o) => o.id === l.orgao_id)?.sigla ??
    s.entidade.sigla;

  return (
    // Formulários desta tela levam a entidade em que ela foi aberta (troca em outra aba é recusada).
    <EntidadeDoFormulario id={s.entidade.id}>
      <Cabecalho
        contexto={s.entidade.sigla}
        titulo="Usuários e perfis"
        descricao="Quem acessa a entidade e com qual papel. O papel de monitor é concedido pela equipe Liame."
      />
      <Cartao>
        <div className="-m-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-linha-2 text-xs uppercase tracking-wide text-apagado">
              <tr>
                <th className="px-5 py-3 font-medium">Nome</th>
                <th className="px-5 py-3 font-medium">Papel</th>
                <th className="px-5 py-3 font-medium">Lotação</th>
                <th className="px-5 py-3 font-medium">Desde</th>
                <th className="px-5 py-3 font-medium">Situação</th>
                <th className="px-5 py-3 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-linha-2">
              {linhas.map((l) => (
                <tr key={l.id}>
                  <td className="px-5 py-3 font-medium">{l.nome_exibicao}</td>
                  <td className="px-5 py-3">{ROTULO_PAPEL[l.papel]}</td>
                  <td className="px-5 py-3"><Caminho>{lotacao(l)}</Caminho></td>
                  <td className="px-5 py-3 text-apagado">{formatarData(l.criado_em)}</td>
                  <td className="px-5 py-3">{l.ativo ? <Selo tom="marca">Ativo</Selo> : <Selo tom="alerta">Inativo</Selo>}</td>
                  <td className="px-5 py-3 text-right">
                    {l.papel === "monitor_liame" ? (
                      <span className="text-xs text-apagado">Gerido pela Liame</span>
                    ) : (
                      <AcoesPerfil
                        perfilId={l.id}
                        nome={l.nome_exibicao}
                        areaAtual={l.area_id}
                        ativo={l.ativo}
                        areas={disponiveis}
                        permiteSemArea={l.papel === "admin_entidade" || l.papel === "diretor"}
                        mostraLotacao={l.papel !== "ente_publico"}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>
      <p className="mt-4 text-sm text-apagado">
        Para trocar uma diretoria: crie a nova área, transfira o perfil do diretor para ela, desative a área antiga e
        marque a nova como diretoria. Convite de novos usuários por e-mail fica para depois (envolve envio de e-mail).
      </p>
    </EntidadeDoFormulario>
  );
}

export default function PaginaUsuarios() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}
