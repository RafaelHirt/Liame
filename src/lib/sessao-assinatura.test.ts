import { afterEach, describe, expect, it, vi } from "vitest";
import { encerrarSessaoDeAssinatura } from "./sessao-assinatura";

const SEGREDO = "token-ficticio-abc.def.ghi";

function clientes(signOut: () => Promise<{ error: unknown }>, rpc: () => Promise<{ data: unknown; error: unknown }>) {
  const auth = { auth: { signOut: vi.fn(signOut) } };
  const assinante = { rpc: vi.fn(rpc) };
  return { auth, assinante };
}

describe("encerrarSessaoDeAssinatura (I2 da auditoria do PR #35)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("saída pelo Auth deu certo: não chama o banco", async () => {
    const c = clientes(async () => ({ error: null }), async () => ({ data: true, error: null }));
    expect(await encerrarSessaoDeAssinatura(c.auth, c.assinante)).toBe(true);
    expect(c.auth.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(c.assinante.rpc).not.toHaveBeenCalled();
  });

  it("Auth devolveu erro: o banco apaga a sessão", async () => {
    const c = clientes(async () => ({ error: { message: SEGREDO } }), async () => ({ data: true, error: null }));
    expect(await encerrarSessaoDeAssinatura(c.auth, c.assinante)).toBe(true);
    expect(c.assinante.rpc).toHaveBeenCalledWith("encerrar_sessao_assinatura");
  });

  it("Auth lançou exceção: o banco apaga a sessão", async () => {
    const c = clientes(async () => { throw new Error(SEGREDO); }, async () => ({ data: true, error: null }));
    expect(await encerrarSessaoDeAssinatura(c.auth, c.assinante)).toBe(true);
    expect(c.assinante.rpc).toHaveBeenCalledTimes(1);
  });

  it("as duas falharam: registra um aviso sem token nem erro recebido", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const c = clientes(async () => { throw new Error(SEGREDO); }, async () => ({ data: null, error: { message: SEGREDO } }));
    expect(await encerrarSessaoDeAssinatura(c.auth, c.assinante)).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(SEGREDO);
  });

  it("banco devolveu false sem erro: não conta como encerrada (I2 da reauditoria)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const c = clientes(async () => ({ error: { message: SEGREDO } }), async () => ({ data: false, error: null }));
    expect(await encerrarSessaoDeAssinatura(c.auth, c.assinante)).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(SEGREDO);
  });
});
