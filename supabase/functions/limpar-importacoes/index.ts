// Fase 2.5i · Edge Function limpar-importacoes: aplica a retenção (I2; I3 da reauditoria; I1 e I2
// da auditoria do PR #13). Chamada uma vez por dia pelo workflow "Limpeza das importações" do
// GitHub, com o token próprio da limpeza (qualquer outra chamada é recusada). Sem parâmetros: só executa os prazos
// do banco. Encerra leituras abandonadas, limpa dados e percorre TODOS os originais vencidos em
// lotes; qualquer falha devolve erro (status 500) e fica no registro administrativo. Repetir é
// seguro. Arquivos saem pela API do Storage (nunca por SQL).

import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { type ArquivoVencido, limparOriginais } from "../_shared/limpeza.ts";

/**
 * Credencial própria da limpeza (I1 da auditoria do PR #13): um token aleatório que só serve para
 * chamar esta função, guardado nos segredos das Edge Functions (LIMPEZA_TOKEN) e no ambiente
 * "supabase-limpeza" do GitHub. Não dá acesso ao banco nem ao Storage; a chave de serviço fica só
 * dentro do Supabase.
 */
function tokenDaLimpeza(): string {
  const t = Deno.env.get("LIMPEZA_TOKEN") ?? "";
  return t.length >= 32 ? t : "";
}

function chaveServico() {
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "";
}

/** Comparação sem atalho (o tempo não revela quantos caracteres conferem). */
function iguais(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Use POST", { status: 405 });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const esperado = tokenDaLimpeza();
  if (!esperado || !token || !iguais(esperado, token)) return Response.json({ ok: false, erro: "sem_permissao" }, { status: 401 });
  const servico = createClient(Deno.env.get("SUPABASE_URL") ?? "", chaveServico(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await servico.rpc("retencao_importacoes");
  if (error) return Response.json({ ok: false, erro: error.code }, { status: 500 });
  const ret = data as { limpas?: number; expiradas?: number };

  const r = await limparOriginais(
    {
      async listar(depois, limite) {
        const { data: l, error: e } = await servico.rpc("arquivos_para_remover", { p_depois: depois, p_limite: limite });
        if (e) throw new Error(e.code);
        return (l ?? []) as ArquivoVencido[];
      },
      async remover(caminhos) {
        const { data: d, error: e } = await servico.storage.from("importacao").remove(caminhos);
        if (e) return { erro: e.name };
        // O Storage devolve os objetos efetivamente removidos (I2 da reauditoria).
        return { removidos: (d ?? []).map((o: { name: string }) => o.name) };
      },
      async ausentes(caminhos) {
        // Confere um a um, listando a pasta da importação pelo nome do arquivo.
        const fora: string[] = [];
        for (const c of caminhos) {
          const i = c.lastIndexOf("/");
          const { data: l, error: e } = await servico.storage.from("importacao").list(c.slice(0, i), { search: c.slice(i + 1), limit: 10 });
          if (!e && !(l ?? []).some((o: { name: string }) => o.name === c.slice(i + 1))) fora.push(c);
        }
        return fora;
      },
      async marcar(ids) {
        const { data: n, error: e } = await servico.rpc("arquivos_removidos", { p_ids: ids });
        if (e) throw new Error(e.code);
        return Number(n ?? 0);
      },
      agora: () => Date.now(),
    },
    100_000,
  ).catch(() => null);

  const falhas = r ? r.falhas + (r.completa ? 0 : 1) : 1;
  if (falhas > 0) await servico.rpc("registrar_limpeza", { p_removidos: r?.removidos ?? 0, p_falhas: falhas });
  const corpo = { ok: !!r?.ok, limpas: ret?.limpas ?? 0, expiradas: ret?.expiradas ?? 0, removidos: r?.removidos ?? 0, falhas, completa: !!r?.completa };
  return Response.json(corpo, { status: corpo.ok ? 200 : 500 });
});
