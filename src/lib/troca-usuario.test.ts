import { describe, expect, it } from "vitest";
import { type DepsTroca, encerrar, entrar, lerSessaoDoAuth, projetoPermitido, servidorAutorizado } from "../../supabase/functions/_shared/troca";

// Edge Function trocar-usuario (plano v4): ordem das etapas com dublês (sessões fictícias).

const Q = { user_id: "equipe", sessao: "s-equipe", aal: "aal2" };

function deps(over: Partial<DepsTroca> = {}) {
  const apagadas: string[][] = [];
  const descartadas: string[] = [];
  const passos: string[] = [];
  const d: DepsTroca = {
    async quemPede() { passos.push("quem"); return Q; },
    async identificar() { passos.push("identificar"); return Q; },
    async descartar(n) { passos.push("descartar"); descartadas.push(n.sessao); return true; },
    async conferir() { passos.push("conferir"); return { ok: true }; },
    async criarSessao() { passos.push("criar"); return { access_token: "a", refresh_token: "r", sessao: "s-nova" }; },
    async registrar() { passos.push("registrar"); return { ok: true, vence_em: "2027-01-01T08:00:00Z", anterior: "s-equipe" }; },
    async encerrar() { passos.push("encerrar"); return { estado: "encerrada", sessoes: ["s-nova", "s-equipe"] }; },
    async apagar(s) { passos.push("apagar"); apagadas.push(s); },
    ...over,
  };
  return { d, apagadas, descartadas, passos };
}

describe("projeto permitido (I3)", () => {
  it("só a homologação e a pilha local", () => {
    expect(projetoPermitido("https://lzofmkqwiyklhdmqjbmv.supabase.co")).toBe(true);
    expect(projetoPermitido("http://kong:8000")).toBe(true);
    expect(projetoPermitido("http://127.0.0.1:54321")).toBe(true);
    expect(projetoPermitido("https://outroprojeto.supabase.co")).toBe(false);
    expect(projetoPermitido("https://lzofmkqwiyklhdmqjbmv.supabase.co.exemplo.com")).toBe(false);
    expect(projetoPermitido("")).toBe(false);
  });
});

describe("entrar (B1)", () => {
  it("entrega os tokens só depois do registro e apaga só a sessão anterior", async () => {
    const { d, apagadas, passos } = deps();
    expect(await entrar(d, "conta")).toEqual({ ok: true, access_token: "a", refresh_token: "r", vence_em: "2027-01-01T08:00:00Z" });
    expect(passos).toEqual(["quem", "conferir", "criar", "registrar", "apagar"]);
    expect(apagadas).toEqual([["s-equipe"]]);
  });

  it("falha ao registrar: revoga a sessão criada (I1) e não devolve tokens", async () => {
    const { d, apagadas, descartadas } = deps({ async registrar() { return { ok: false, erro: "conta_indisponivel" }; } });
    const r = await entrar(d, "conta");
    expect(r).toEqual({ ok: false, erro: "conta_indisponivel" });
    expect(JSON.stringify(r)).not.toContain("refresh");
    expect(descartadas).toEqual(["s-nova"]);
    expect(apagadas).toEqual([]);
  });

  it("registro que lança erro também revoga a sessão criada", async () => {
    const { d, descartadas } = deps({ async registrar() { throw new Error("rede"); } });
    expect(await entrar(d, "conta")).toEqual({ ok: false, erro: "falha" });
    expect(descartadas).toEqual(["s-nova"]);
  });

  it("sem confirmar que a sessão criada sumiu: falha genérica (I1)", async () => {
    const naoSumiu = deps({ async registrar() { return { ok: false, erro: "conta_indisponivel" }; }, async descartar() { return false; } });
    expect(await entrar(naoSumiu.d, "conta")).toEqual({ ok: false, erro: "falha" });
    const lancou = deps({ async registrar() { return { ok: false, erro: "conta_indisponivel" }; }, async descartar() { throw new Error("rede"); } });
    expect(await entrar(lancou.d, "conta")).toEqual({ ok: false, erro: "falha" });
  });

  it("recusa na conferência não cria sessão", async () => {
    const { d, passos } = deps({ async conferir() { return { ok: false, erro: "sem_permissao" }; } });
    expect(await entrar(d, "conta")).toEqual({ ok: false, erro: "sem_permissao" });
    expect(passos).not.toContain("criar");
  });

  it("sem sessão válida de quem pede: recusa", async () => {
    const { d, passos } = deps({ async quemPede() { return null; } });
    expect(await entrar(d, "conta")).toEqual({ ok: false, erro: "sem_sessao" });
    expect(passos).toEqual([]);
  });

  it("falha na limpeza da anterior não impede a troca (o banco já a recusa)", async () => {
    const { d } = deps({ async apagar() { throw new Error("rede"); } });
    expect((await entrar(d, "conta")).ok).toBe(true);
  });
});

describe("encerrar (B1)", () => {
  it("limpa só as sessões daquela sessão de teste", async () => {
    const { d, apagadas } = deps();
    expect(await encerrar(d, "voltou")).toEqual({ ok: true, estado: "encerrada" });
    expect(apagadas).toEqual([["s-nova", "s-equipe"]]);
  });

  it("sessão que já saiu do Auth: nada a encerrar por ela", async () => {
    const { d, passos } = deps({ async identificar() { return null; } });
    expect(await encerrar(d, "saiu")).toEqual({ ok: true, estado: "sem_sessao" });
    expect(passos).toEqual([]);
  });

  it("falha no banco ou no Auth nunca vira sucesso", async () => {
    const banco = deps({ async encerrar() { throw new Error("banco fora"); } });
    expect(await encerrar(banco.d, "voltou")).toEqual({ ok: false, erro: "falha" });
    expect(banco.apagadas).toEqual([]);
    const auth = deps({ async identificar() { throw new Error("auth fora"); } });
    expect(await encerrar(auth.d, "voltou")).toEqual({ ok: false, erro: "falha" });
  });

  it("repetir é seguro; falha só na limpeza não desfaz o encerramento gravado", async () => {
    const ja = deps({ async encerrar() { return { estado: "ja_encerrada", sessoes: ["s-nova"] }; } });
    expect(await encerrar(ja.d, "voltou")).toEqual({ ok: true, estado: "ja_encerrada" });
    const limpeza = deps({ async apagar() { throw new Error("rede"); } });
    expect(await encerrar(limpeza.d, "saiu")).toEqual({ ok: true, estado: "encerrada" });
  });
});

describe("resposta do Auth ao identificar (I1 e I2 das auditorias)", () => {
  const S = "11111111-2222-4333-8444-555555555555";
  it("só session_not_found explícito é 'sem sessão'", () => {
    expect(lerSessaoDoAuth(false, { error_code: "session_not_found" }, {})).toBeNull();
    expect(() => lerSessaoDoAuth(false, { error_code: "bad_jwt" }, {})).toThrow();
    expect(() => lerSessaoDoAuth(false, null, {})).toThrow();
  });
  it("identidade inconsistente é falha, não 'sem sessão'", () => {
    expect(lerSessaoDoAuth(true, { id: "u" }, { sub: "u", session_id: S, aal: "aal2" })).toEqual({ user_id: "u", sessao: S, aal: "aal2" });
    expect(() => lerSessaoDoAuth(true, {}, { sub: "u", session_id: S })).toThrow();
    expect(() => lerSessaoDoAuth(true, { id: "outro" }, { sub: "u", session_id: S })).toThrow();
    expect(() => lerSessaoDoAuth(true, { id: "u" }, { sub: "u", session_id: "x" })).toThrow();
    expect(() => lerSessaoDoAuth(true, null, { sub: "u", session_id: S })).toThrow();
  });
  it("com identidade inconsistente e saída local falhando, a saída não é confirmada", async () => {
    const { resultadoSaida } = await import("./troca");
    const r = await encerrar(deps({ async identificar() { return lerSessaoDoAuth(true, { id: "outro" }, { sub: "u", session_id: S }); } }).d, "saiu");
    expect(r).toEqual({ ok: false, erro: "falha" });
    expect(resultadoSaida(r.ok ? r.estado : null, false)).toBe(false);
  });
});

describe("só o servidor do Liame (I2)", () => {
  const segredo = "s".repeat(48);
  it("exige o segredo exato; sem segredo configurado, recusa", () => {
    expect(servidorAutorizado(segredo, segredo)).toBe(true);
    expect(servidorAutorizado("s".repeat(47), segredo)).toBe(false);
    expect(servidorAutorizado(`${segredo}x`, segredo)).toBe(false);
    expect(servidorAutorizado(null, segredo)).toBe(false);
    expect(servidorAutorizado(segredo, undefined)).toBe(false);
    expect(servidorAutorizado("curto", "curto")).toBe(false);
  });
});
