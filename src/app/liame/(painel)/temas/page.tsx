import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FormLinha } from "@/components/form-linha";
import { Formulario } from "@/components/formulario";
import { Cabecalho, Carregando, Cartao, estiloBotaoSecundario, estiloCampo, Selo, Vazio } from "@/components/ui";
import { listarEspecialidades, POR_PAGINA_LIAME } from "@/lib/liame";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";
import { responderPedido, salvarEspecialidade } from "../actions";

export const metadata: Metadata = { title: "Temas · Ambiente Liame" };

type Pedido = { id: string; nome: string; motivo: string; pedido_em: string; entidade: { sigla: string; nome: string } | null };
const campoPequeno = `${estiloCampo} w-auto py-1.5`;

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const b = await busca;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(typeof b.pagina === "string" ? b.pagina : "1", 10) || 1));
  const supabase = await criarClienteServidor();
  const de = (pagina - 1) * POR_PAGINA_LIAME;
  const [especialidades, pedidos, uso] = await Promise.all([
    listarEspecialidades(),
    supabase
      .from("pedido_especialidade")
      .select("id, nome, motivo, pedido_em, entidade:entidade_id (sigla, nome)", { count: "exact" })
      .eq("situacao", "pendente")
      .order("pedido_em")
      .order("id")
      .range(de, de + POR_PAGINA_LIAME - 1),
    supabase.rpc("uso_dos_temas"),
  ]);
  if (pedidos.error) throw new Error("Não foi possível carregar os pedidos.");
  // Quantas entidades configuraram cada tema (informação antes de desativar; I1 da auditoria do PR #12).
  const usoPor = new Map(((uso.data ?? []) as { especialidade_id: string; entidades: number }[]).map((u) => [u.especialidade_id, u.entidades]));
  // Falha na consulta: "Uso indisponível", nunca "sem uso" (I2 da reauditoria).
  const textoUso = (id: string) => {
    if (uso.error) return "Uso indisponível";
    const n = usoPor.get(id) ?? 0;
    return n ? `usado por ${n} ${n === 1 ? "entidade" : "entidades"}` : "sem uso";
  };
  const lista = (pedidos.data ?? []) as unknown as Pedido[];
  const total = pedidos.count ?? 0;

  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Temas"
        descricao="Catálogo único do Liame, igual para todas as entidades. O código é permanente; o nome pode mudar. Desativar um tema o tira das escolhas em todas as entidades que o usam (o destino já configurado fica guardado)."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Cartao titulo={`Pedidos das entidades${total ? ` · ${total} pendente${total > 1 ? "s" : ""}` : ""}`}>
          {lista.length ? (
            <ul className="-my-2 divide-y divide-linha-2" data-testid="pedidos-especialidade">
              {lista.map((p) => (
                <li key={p.id} className="space-y-2 py-3">
                  <p>
                    <span className="font-medium">{p.nome}</span>{" "}
                    <span className="text-sm text-apagado">
                      · pedido por <span className="font-mono">{p.entidade?.sigla}</span> em {new Date(p.pedido_em).toLocaleDateString("pt-BR")}
                    </span>
                  </p>
                  <p className="text-sm text-tinta-2">{p.motivo}</p>
                  <div className="flex flex-wrap gap-4">
                    <FormLinha acao={responderPedido} ocultos={{ pedido_id: p.id, aprovar: "sim" }} rotulo="Aprovar" rotuloAcessivel={`Aprovar ${p.nome}`}>
                      <input name="codigo" maxLength={6} placeholder="Auto" aria-label={`Código para ${p.nome} (em branco: automático)`} className={`${campoPequeno} w-24 font-mono uppercase`} />
                    </FormLinha>
                    <FormLinha acao={responderPedido} ocultos={{ pedido_id: p.id, aprovar: "nao" }} rotulo="Recusar" rotuloAcessivel={`Recusar ${p.nome}`}>
                      <input name="resposta" required minLength={10} maxLength={500} placeholder="Motivo da recusa" aria-label={`Motivo da recusa de ${p.nome}`} className={`${campoPequeno} min-w-56`} />
                    </FormLinha>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Vazio testid="sem-pedidos">Nenhum pedido pendente. As administrações das entidades pedem temas novos pela tela Unidades e áreas.</Vazio>
          )}
          {total > POR_PAGINA_LIAME && (
            <nav aria-label="Páginas" className="mt-4 flex justify-end gap-2">
              {pagina > 1 && (
                <Link href={`/liame/temas?pagina=${pagina - 1}`} className={estiloBotaoSecundario}>
                  Anterior
                </Link>
              )}
              {de + lista.length < total && (
                <Link href={`/liame/temas?pagina=${pagina + 1}`} className={estiloBotaoSecundario}>
                  Próxima
                </Link>
              )}
            </nav>
          )}
        </Cartao>

        <Cartao titulo="Novo tema">
          <Formulario acao={salvarEspecialidade} rotulo="Criar tema" className="space-y-2">
            <div className="grid grid-cols-[90px_1fr] gap-2">
              <input name="codigo" maxLength={6} placeholder="Auto" aria-label="Código do tema (em branco: automático)" className={`${estiloCampo} font-mono uppercase`} />
              <input name="nome" required maxLength={80} placeholder="Nome" aria-label="Nome do tema" className={estiloCampo} />
            </div>
            <input name="descricao" maxLength={300} placeholder="Descrição (opcional)" aria-label="Descrição do tema" className={estiloCampo} />
            <p className="text-xs text-apagado">Código: deixe em branco e o Liame gera um livre a partir do nome (2 a 6 letras, permanente).</p>
          </Formulario>
        </Cartao>
      </div>

      <Cartao titulo={`Catálogo · ${especialidades.length}`} className="mt-6">
        <ul className="-my-2 divide-y divide-linha-2" data-testid="catalogo-especialidades">
          {especialidades.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 py-2.5" data-codigo={e.codigo}>
              <span className="w-14 font-mono text-sm font-semibold">{e.codigo}</span>
              {!e.ativa && <Selo tom="alerta">Desativado</Selo>}
              <span className="text-xs text-apagado" data-testid={`uso-${e.codigo}`}>
                {textoUso(e.id)}
              </span>
              <FormLinha chave={`${e.id}-${e.nome}-${e.descricao}-${e.ativa}`} acao={salvarEspecialidade} ocultos={{ id: e.id }} rotulo="Salvar" rotuloAcessivel={`Salvar ${e.codigo}`} className="flex-1">
                <input name="nome" defaultValue={e.nome} required maxLength={80} aria-label={`Nome de ${e.codigo}`} className={`${campoPequeno} min-w-40 flex-1`} />
                <input name="descricao" defaultValue={e.descricao ?? ""} maxLength={300} placeholder="Descrição" aria-label={`Descrição de ${e.codigo}`} className={`${campoPequeno} min-w-40 flex-1`} />
                <label className="flex items-center gap-1.5 text-sm text-tinta-2">
                  <input type="checkbox" name="ativa" defaultChecked={e.ativa} /> Ativo
                </label>
              </FormLinha>
            </li>
          ))}
        </ul>
      </Cartao>
    </>
  );
}

export default function PaginaEspecialidades({ searchParams }: PageProps<"/liame/temas">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
