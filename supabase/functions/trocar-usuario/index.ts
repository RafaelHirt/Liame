// Troca de usuário na homologação · Edge Function trocar-usuario (Deno, Supabase). Plano v4:
// docs/PLANO-troca-de-usuario.md.
//
// Só o servidor do Liame chama (ação do servidor, POST), com o token de quem pede:
//   { "acao": "entrar", "conta": "<uuid>" } → tokens da conta fictícia, só depois do registro;
//   { "acao": "encerrar", "motivo": "voltou" | "saiu" } → encerra a sessão de teste e limpa.
// O link de uso único nunca sai daqui (nem vai para log); erros são genéricos. Recusa fora do
// projeto de homologação (I3). NUNCA publicar em produção. SUPABASE_URL e as chaves o Supabase
// injeta; o único segredo próprio é TROCA_TOKEN_SERVIDOR (I2 da auditoria do PR #21), o mesmo do
// servidor Next.js, enviado no cabeçalho x-liame-servidor: sem ele, nenhum token sai daqui.

import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { type DepsTroca, encerrar, entrar, projetoPermitido, type QuemPede, servidorAutorizado } from "../_shared/troca.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEM_SESSAO = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function chavePublica() {
  return Deno.env.get("SUPABASE_ANON_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default ?? "";
}
function chaveServico() {
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "";
}
function claims(token: string): Record<string, unknown> {
  const parte = token.split(".")[1] ?? "";
  return JSON.parse(atob(parte.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(parte.length / 4) * 4, "=")));
}
const sessaoDoToken = (token: string) => String(claims(token).session_id ?? "");
const dica = (e: { hint?: string | null } | null) => (e?.hint && /^[a-z_]+$/.test(e.hint) ? e.hint : "falha");

Deno.serve(async (req) => {
  if (req.method !== "POST") return resposta({ ok: false, erro: "metodo" }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  if (!projetoPermitido(url)) return resposta({ ok: false, erro: "ambiente" }, 403);
  if (!servidorAutorizado(req.headers.get("x-liame-servidor"), Deno.env.get("TROCA_TOKEN_SERVIDOR"))) {
    return resposta({ ok: false, erro: "sem_permissao" }, 401);
  }
  const token = req.headers.get("Authorization") ?? "";
  if (!token.startsWith("Bearer ")) return resposta({ ok: false, erro: "sem_sessao" }, 401);
  let corpo: { acao?: unknown; conta?: unknown; motivo?: unknown } = {};
  try {
    corpo = await req.json();
  } catch {
    // corpo inválido: cai nas checagens abaixo
  }

  const usuario = createClient(url, chavePublica(), { global: { headers: { Authorization: token } }, auth: SEM_SESSAO });
  const servico = createClient(url, chaveServico(), { auth: SEM_SESSAO });

  const deps: DepsTroca = {
    async quemPede() {
      const { data, error } = await usuario.rpc("troca_quem_pede");
      const q = data as QuemPede | null;
      return error || !q?.user_id || !q?.sessao ? null : q;
    },
    async identificar() {
      // Direto no Auth: valida o token e a existência da sessão (a API de dados já recusaria uma
      // sessão de teste vencida). 401/403/404 = a sessão não existe mais; outra falha lança.
      const jwt = token.slice("Bearer ".length);
      const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: chavePublica(), Authorization: `Bearer ${jwt}` } });
      // Só "sessão não existe" conta como já encerrada (I1 da reauditoria); qualquer outra recusa
      // (configuração, rota, token inválido) é falha.
      if (!r.ok) {
        const e = (await r.json().catch(() => ({}))) as { error_code?: string };
        if (e.error_code === "session_not_found") return null;
        throw new Error("auth");
      }
      const u = (await r.json()) as { id?: string };
      const c = claims(jwt);
      const sessao = String(c.session_id ?? "");
      if (!u.id || u.id !== c.sub || !UUID.test(sessao)) return null;
      return { user_id: u.id, sessao, aal: String(c.aal ?? "") };
    },
    async conferir(q, conta) {
      const { error } = await servico.rpc("troca_conferir", { p_solicitante: q.user_id, p_sessao: q.sessao, p_aal: q.aal, p_conta: conta });
      return error ? { ok: false, erro: dica(error) } : { ok: true };
    },
    async criarSessao(conta) {
      const { data: u } = await servico.auth.admin.getUserById(conta);
      const email = u?.user?.email;
      if (!email) return null;
      const { data: link, error } = await servico.auth.admin.generateLink({ type: "magiclink", email });
      const hash = link?.properties?.hashed_token;
      if (error || !hash) return null;
      // Cliente em memória: a sessão nova não vai para cookie, URL nem log.
      const memoria = createClient(url, chavePublica(), { auth: SEM_SESSAO });
      const { data: v } = await memoria.auth.verifyOtp({ type: "magiclink", token_hash: hash });
      const s = v?.session;
      if (!s) return null;
      const nova = { access_token: s.access_token, refresh_token: s.refresh_token, sessao: sessaoDoToken(s.access_token) };
      // I2 da reauditoria: a sessão criada é exatamente da conta pedida (o banco confere de novo ao
      // registrar). Divergência: descarta e falha.
      if (s.user?.id !== conta || claims(s.access_token).sub !== conta || !UUID.test(nova.sessao)) {
        await servico.auth.admin.signOut(s.access_token, "local").catch(() => undefined);
        return null;
      }
      return nova;
    },
    async registrar(q, conta, nova) {
      const { data, error } = await servico.rpc("troca_registrar", {
        p_solicitante: q.user_id, p_sessao: q.sessao, p_aal: q.aal, p_conta: conta, p_sessao_nova: nova,
      });
      if (error) return { ok: false, erro: dica(error) };
      const r = data as { vence_em: string; anterior: string };
      return { ok: true, vence_em: r.vence_em, anterior: r.anterior };
    },
    async descartar(nova, conta) {
      // Revoga pelo Auth só esta sessão; depois confere no banco (e apaga, se ainda estiver lá).
      await servico.auth.admin.signOut(nova.access_token, "local").catch(() => undefined);
      const { data, error } = await servico.rpc("troca_descartar_sessao", { p_conta: conta, p_sessao: nova.sessao });
      return !error && data === true;
    },
    async encerrar(q, motivo) {
      const { data, error } = await servico.rpc("troca_encerrar", { p_solicitante: q.user_id, p_sessao: q.sessao, p_motivo: motivo });
      const r = data as { estado?: string; sessoes?: string[] } | null;
      if (error || !r?.estado || !Array.isArray(r.sessoes)) throw new Error("encerrar");
      return r as Awaited<ReturnType<DepsTroca["encerrar"]>>;
    },
    async apagar(sessoes) {
      const { error } = await servico.rpc("troca_apagar_sessoes", { p_sessoes: sessoes });
      if (error) throw new Error("limpeza");
    },
  };

  try {
    if (corpo.acao === "entrar") {
      const conta = String(corpo.conta ?? "");
      if (!UUID.test(conta)) return resposta({ ok: false, erro: "pedido_invalido" }, 400);
      const r = await entrar(deps, conta);
      return resposta(r, r.ok ? 200 : r.erro === "sem_sessao" ? 401 : 409);
    }
    if (corpo.acao === "encerrar" && (corpo.motivo === "voltou" || corpo.motivo === "saiu")) {
      const r = await encerrar(deps, corpo.motivo);
      return resposta(r, r.ok ? 200 : 503);
    }
    return resposta({ ok: false, erro: "pedido_invalido" }, 400);
  } catch (e) {
    console.error("trocar-usuario", e instanceof Error ? e.name : "erro");
    return resposta({ ok: false, erro: "falha" }, 500);
  }
});
