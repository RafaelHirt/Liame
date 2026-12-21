import "server-only";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { eAtuante } from "@/lib/atuacao";
import { AVISO_ENTIDADE_TROCADA, perfilDeOutraEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

/**
 * Para as Server Actions das ferramentas da área: confere que o perfil é da pessoa (e atua, ou é
 * da administração quando `administracao`) e devolve o cliente com o perfil em uso no cabeçalho.
 * O banco revalida tudo.
 */
export async function clienteDoPerfil(perfilId: unknown, o: { administracao?: boolean } = {}) {
  const r = z.uuid().safeParse(perfilId);
  if (!r.success) return { erro: { mensagem: "Pedido inválido." } as EstadoForm };
  const s = await obterSessao();
  if (perfilDeOutraEntidade(s, r.data)) return { erro: { mensagem: AVISO_ENTIDADE_TROCADA } as EstadoForm };
  const p = s.perfisNaEntidade.find((x) => x.id === r.data) ?? null;
  if (!p || !(eAtuante(p) || (o.administracao && p.papel === "admin_entidade"))) {
    return { erro: { mensagem: "Escolha a área em que está." } as EstadoForm };
  }
  return { perfilId: r.data, supabase: await criarClienteServidor(r.data) };
}
