import { AuthApiError, AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Cada resultado de encerrarSessaoAnterior (C16; auditorias do PR #23), com o Supabase simulado.
// Nenhum dado real: token aleatório no formato do link.

const supabase = {
  rpc: vi.fn(),
  auth: { getUser: vi.fn(), signOut: vi.fn() },
};
const apagarCookie = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ criarClienteServidor: async () => supabase }));
vi.mock("@/lib/supabase/admin", () => ({ clienteAdministrativo: () => ({}) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ delete: apagarCookie }) }));

const { encerrarSessaoAnterior } = await import("./actions");

const TOKEN = "a".repeat(43);
const USUARIO = { data: { user: { id: "u1" } }, error: null };
const SEM_SESSAO = { data: { user: null }, error: new AuthSessionMissingError() };

beforeEach(() => {
  vi.clearAllMocks();
  supabase.rpc.mockResolvedValue({ data: { valido: true }, error: null });
  supabase.auth.getUser.mockResolvedValue(USUARIO);
  supabase.auth.signOut.mockResolvedValue({ error: null });
});

describe("encerrarSessaoAnterior", () => {
  it("token malformado: convite_invalido, sem consultar nem sair", async () => {
    expect(await encerrarSessaoAnterior("curto demais")).toBe("convite_invalido");
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("convite inexistente ou vencido, com alguém conectado: convite_invalido e ninguém sai", async () => {
    supabase.rpc.mockResolvedValue({ data: { valido: false }, error: null });
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("convite_invalido");
    expect(supabase.rpc).toHaveBeenCalledWith("consultar_convite", { p_token: TOKEN });
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("erro ao consultar o convite: convite_invalido e ninguém sai", async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { message: "falha" } });
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("convite_invalido");
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("ninguém conectado: sem_sessao", async () => {
    supabase.auth.getUser.mockResolvedValue(SEM_SESSAO);
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("sem_sessao");
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("alguém conectado: sai só deste navegador (scope local) e apaga a entidade escolhida", async () => {
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("encerrada");
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(apagarCookie).toHaveBeenCalledTimes(1);
  });

  it("falha do serviço em getUser: não vira sem_sessao; tenta a saída local", async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("indisponível", 503, "unexpected_failure") });
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("encerrada");
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("falha em getUser e na saída: falhou", async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("indisponível", 503, "unexpected_failure") });
    supabase.auth.signOut.mockResolvedValue({ error: new AuthApiError("indisponível", 503, "unexpected_failure") });
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("falhou");
    expect(apagarCookie).not.toHaveBeenCalled();
  });

  it("falha em signOut: falhou, sem apagar nada", async () => {
    supabase.auth.signOut.mockResolvedValue({ error: new AuthApiError("indisponível", 503, "unexpected_failure") });
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("falhou");
    expect(apagarCookie).not.toHaveBeenCalled();
  });

  it("exceção inesperada: falhou", async () => {
    supabase.auth.getUser.mockRejectedValue(new Error("rede"));
    expect(await encerrarSessaoAnterior(TOKEN)).toBe("falhou");
  });
});
