import "server-only";
import { codigoLivre } from "@/lib/funil";
import { todasAsLinhas } from "@/lib/paginacao";
import type { criarClienteServidor } from "@/lib/supabase/server";

type Cliente = Awaited<ReturnType<typeof criarClienteServidor>>;

/** Código do tema novo: o informado ou, em branco, um código livre gerado do nome (homologação). */
export async function codigoDoTema(supabase: Cliente, nome: string, informado: string | null): Promise<string> {
  if (informado) return informado;
  const usados = await todasAsLinhas<{ codigo: string }>((de, ate) => supabase.from("especialidade").select("codigo").order("codigo").range(de, ate));
  return codigoLivre(nome, usados.map((u) => u.codigo));
}
