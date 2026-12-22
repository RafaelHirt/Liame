import { baixarOriginal } from "@/lib/importacao-servidor";
import { criarClienteServidor } from "@/lib/supabase/server";

// Documento original da importação (B1 e I6 da auditoria do PR #13). Único caminho para abrir o
// arquivo: o banco confere usuário, entidade e arquivo e grava o acesso (registrar_acesso_arquivo,
// com a sessão de quem pede); só depois o servidor busca os bytes com a chave de serviço. O
// armazenamento não tem leitura direta para usuários. Sem registro, sem documento. Sem cache.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEM_CACHE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(_req: Request, ctx: RouteContext<"/liame/entidades/[id]/importacao/[importacao]/arquivo/[arquivo]">) {
  const { id, importacao, arquivo } = await ctx.params;
  if (![id, importacao, arquivo].every((x) => UUID.test(x))) return new Response("Não encontrado", { status: 404, headers: SEM_CACHE });
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("registrar_acesso_arquivo", { p_arquivo: arquivo });
  const r = data as { ok?: boolean; caminho?: string; tipo?: string } | null;
  if (error || !r?.ok || !r.caminho || !r.caminho.startsWith(`${id}/${importacao}/`)) {
    return new Response("Sem acesso a este documento", { status: 403, headers: SEM_CACHE });
  }
  const original = await baixarOriginal(r.caminho);
  if (!original) return new Response("Documento indisponível", { status: 503, headers: SEM_CACHE });
  return new Response(original.stream(), {
    headers: {
      ...SEM_CACHE,
      "Content-Type": r.tipo ?? "application/octet-stream",
      "Content-Disposition": "inline",
    },
  });
}
