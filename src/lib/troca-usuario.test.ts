import { describe, expect, it } from "vitest";
import { type DepsTroca, encerrar, entrar, projetoPermitido } from "../../supabase/functions/_shared/troca";

// Edge Function trocar-usuario (plano v4): ordem das etapas com dublês (sessões fictícias).

const Q = { user_id: "equipe", sessao: "s-equipe", aal: "aal2" };

function deps(over: Partial<DepsTroca> = {}) {
  const apagadas: string[][] = [];
  const passos: string[] = [];
  const d: DepsTroca = {
    async quemPede() { passos.push("quem"); return Q; },
    async conferir() { passos.push("conferir"); return { ok: true }; },
    async criarSessao() { passos.push("criar"); return { access_token: "a", refresh_token: "r", sessao: "s-nova" }; },
    async registrar() { passos.push("registrar"); return { ok: true, vence_em: "2027-01-01T08:00:00Z", anterior: "s-equipe" }; },
    async encerrar() { passos.push("encerrar"); return ["s-nova", "s-equipe"]; },
    async apagar(s) { passos.push("apagar"); apagadas.push(s); },
    ...over,
  };
  return { d, apagadas, passos };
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

  it("falha ao registrar: apaga a sessão criada e não devolve tokens", async () => {
    const { d, apagadas } = deps({ async registrar() { return { ok: false, erro: "conta_indisponivel" }; } });
    const r = await entrar(d, "conta");
    expect(r).toEqual({ ok: false, erro: "conta_indisponivel" });
    expect(JSON.stringify(r)).not.toContain("refresh");
    expect(apagadas).toEqual([["s-nova"]]);
  });

  it("registro que lança erro também apaga a sessão criada", async () => {
    const { d, apagadas } = deps({ async registrar() { throw new Error("rede"); } });
    expect(await entrar(d, "conta")).toEqual({ ok: false, erro: "falha" });
    expect(apagadas).toEqual([["s-nova"]]);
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

describe("encerrar", () => {
  it("limpa só as sessões daquela sessão de teste", async () => {
    const { d, apagadas } = deps();
    expect(await encerrar(d, "voltou")).toEqual({ ok: true });
    expect(apagadas).toEqual([["s-nova", "s-equipe"]]);
  });

  it("sessão já recusada: nada a limpar", async () => {
    const { d, passos } = deps({ async quemPede() { return null; } });
    expect(await encerrar(d, "saiu")).toEqual({ ok: true });
    expect(passos).toEqual([]);
  });
});
