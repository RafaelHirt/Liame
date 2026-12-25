import { describe, expect, it, vi } from "vitest";

// I1 da 2ª auditoria do PR #24: paginação de todosOsDocumentos (lotes de 1000), com cliente
// Supabase simulado que, como a API, devolve no máximo 1000 linhas por pedido.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ criarClienteServidor: async () => ({}) }));

const { todosOsDocumentos, LOTE_DOCUMENTOS } = await import("./processos");

function cliente(total: number, falharNoPedido?: number) {
  const pedidos: [number, number][] = [];
  const ordens: string[] = [];
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    order: (coluna: string) => {
      ordens.push(coluna);
      return consulta;
    },
    range: async (de: number, ate: number) => {
      pedidos.push([de, ate]);
      if (falharNoPedido === pedidos.length) return { data: null, error: { message: "falha no lote" } };
      const fim = Math.min(ate + 1, total, de + 1000); // limite da API
      return { data: Array.from({ length: Math.max(0, fim - de) }, (_, i) => ({ id: `d${de + i + 1}` })), error: null };
    },
  };
  return { cliente: { from: () => consulta } as never, pedidos, ordens };
}

describe("todosOsDocumentos", () => {
  it("lote do tamanho do limite da API (1000)", () => {
    expect(LOTE_DOCUMENTOS).toBe(1000);
  });

  for (const [total, pedidosEsperados] of [
    [0, 1],
    [999, 1],
    [1000, 2],
    [1001, 2],
    [2000, 3],
    [2001, 3],
  ] as const) {
    it(`${total} documentos: devolve todos, na ordem, em ${pedidosEsperados} pedido(s)`, async () => {
      const { cliente: c, pedidos, ordens } = cliente(total);
      const r = await todosOsDocumentos(c, "p1");
      expect(r.error).toBeNull();
      expect(r.data).toHaveLength(total);
      if (total) expect((r.data as { id: string }[]).at(-1)!.id).toBe(`d${total}`);
      expect(pedidos).toHaveLength(pedidosEsperados);
      expect(pedidos[0]).toEqual([0, 999]);
      // Sequência completa, na ordem dos lotes (S1 da 3ª auditoria).
      expect((r.data as { id: string }[]).map((d) => d.id)).toEqual(Array.from({ length: total }, (_, i) => `d${i + 1}`));
      // Ordem estável pedida em TODO lote: criado_em, ordem, id.
      expect(ordens).toEqual(Array.from({ length: pedidosEsperados }, () => ["criado_em", "ordem", "id"]).flat());
    });
  }

  it("erro no segundo lote: erro geral, sem resultado parcial", async () => {
    const { cliente: c } = cliente(1500, 2);
    const r = await todosOsDocumentos(c, "p1");
    expect(r.data).toBeNull();
    expect(r.error).toEqual({ message: "falha no lote" });
  });
});
