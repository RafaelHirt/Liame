import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { type LinhaRegistro, RegistroLista } from "@/components/registro-lista";
import { Cabecalho, Carregando, Cartao, estiloBotaoSecundario, estiloCampo, Vazio } from "@/components/ui";
import { obterSessaoLiame } from "@/lib/sessao-liame";
import { criarClienteServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Registro administrativo · Ambiente Liame" };

const POR_PAGINA = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await obterSessaoLiame();
  const b = await busca;
  const entidade = typeof b.entidade === "string" && UUID.test(b.entidade) ? b.entidade : null;
  const resultado = b.resultado === "recusa" || b.resultado === "sucesso" ? b.resultado : null;
  const pagina = Math.max(1, Math.min(10_000, Number.parseInt(typeof b.pagina === "string" ? b.pagina : "1", 10) || 1));
  const supabase = await criarClienteServidor();
  let q = supabase
    .from("registro_administrativo")
    .select("id, em, autor_tipo, operacao, alvo_tabela, antes, depois, justificativa, resultado, origem, autoria, entidade:entidade_id (sigla)")
    .order("em", { ascending: false })
    .order("id", { ascending: false });
  if (entidade) q = q.eq("entidade_id", entidade);
  if (resultado) q = q.eq("resultado", resultado);
  // Uma linha a mais diz se há próxima página, sem contar a tabela inteira.
  const de = (pagina - 1) * POR_PAGINA;
  const [{ data, error }, ent] = await Promise.all([
    q.range(de, de + POR_PAGINA),
    entidade ? supabase.from("entidade").select("sigla, nome").eq("id", entidade).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (error) throw new Error("Não foi possível carregar o registro.");
  const linhas = (data ?? []) as unknown as LinhaRegistro[];
  const temProxima = linhas.length > POR_PAGINA;
  const link = (p: number) => {
    const s = new URLSearchParams();
    if (entidade) s.set("entidade", entidade);
    if (resultado) s.set("resultado", resultado);
    if (p > 1) s.set("pagina", String(p));
    const t = s.toString();
    return (t ? `/liame/registro?${t}` : "/liame/registro") as `/liame/registro${string}`;
  };

  return (
    <>
      <Cabecalho
        contexto="Ambiente Liame"
        titulo="Registro administrativo"
        descricao="Tudo o que muda na estrutura, nos perfis, nas especialidades e nos estados das entidades, com autor, antes e depois. Só inclusão: nada é alterado nem apagado."
      />
      <Cartao
        titulo={ent.data ? `Entidade ${(ent.data as { sigla: string }).sigla}` : "Todas as entidades"}
        acao={
          entidade ? (
            <Link href="/liame/registro" className="text-xs text-marca hover:underline">
              Ver todas
            </Link>
          ) : undefined
        }
      >
        <form className="-mt-1 mb-4 flex flex-wrap gap-2" data-sem-aviso>
          {entidade && <input type="hidden" name="entidade" value={entidade} />}
          <select name="resultado" defaultValue={resultado ?? ""} aria-label="Resultado" className={`${estiloCampo} w-auto`}>
            <option value="">Sucessos e recusas</option>
            <option value="sucesso">Só sucessos</option>
            <option value="recusa">Só recusas de permissão</option>
          </select>
          <button type="submit" className={estiloBotaoSecundario}>
            Filtrar
          </button>
        </form>
        <div className="-mx-5 -mb-5 border-t border-linha-2">
          {linhas.length ? <RegistroLista linhas={linhas.slice(0, POR_PAGINA)} /> : <Vazio>Nada registrado neste filtro.</Vazio>}
          {(pagina > 1 || temProxima) && (
            <nav aria-label="Páginas" className="flex justify-end gap-2 border-t border-linha-2 px-5 py-3">
              {pagina > 1 && (
                <Link href={link(pagina - 1)} className={estiloBotaoSecundario}>
                  Mais recentes
                </Link>
              )}
              {temProxima && (
                <Link href={link(pagina + 1)} className={estiloBotaoSecundario}>
                  Mais antigos
                </Link>
              )}
            </nav>
          )}
        </div>
      </Cartao>
    </>
  );
}

export default function PaginaRegistro({ searchParams }: PageProps<"/liame/registro">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo busca={searchParams} />
    </Suspense>
  );
}
