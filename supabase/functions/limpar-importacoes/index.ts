// Fase 2.5i · Edge Function limpar-importacoes: aplica a retenção (I2; I3 da reauditoria).
// Chamada uma vez por dia pelo workflow "Limpeza das importações" do GitHub, com a chave de serviço
// (qualquer outra chamada é recusada). Não recebe parâmetros: só executa os prazos definidos no
// banco (retencao_importacoes). Arquivos saem pela API do Storage (nunca por SQL).

import { createClient } from "npm:@supabase/supabase-js@2.121.0";

function chavesAceitas(): string[] {
  const novas = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>);
  return [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", ...novas].filter((k) => k.length >= 20);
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
  if (!token || !chavesAceitas().some((k) => iguais(k, token))) return Response.json({ ok: false, erro: "sem_permissao" }, { status: 401 });
  const servico = createClient(Deno.env.get("SUPABASE_URL") ?? "", chaveServico(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await servico.rpc("retencao_importacoes");
  if (error) return Response.json({ ok: false, erro: error.code }, { status: 500 });
  const arquivos = ((data as { arquivos?: { id: string; caminho: string }[] })?.arquivos ?? []).slice(0, 1000);
  let removidos = 0;
  for (let i = 0; i < arquivos.length; i += 100) {
    const lote = arquivos.slice(i, i + 100);
    const { error: e } = await servico.storage.from("importacao").remove(lote.map((a) => a.caminho));
    if (e) continue;
    const { data: n } = await servico.rpc("arquivos_removidos", { p_ids: lote.map((a) => a.id) });
    removidos += Number(n ?? 0);
  }
  return Response.json({ ok: true, limpas: (data as { limpas?: number })?.limpas ?? 0, removidos });
});
