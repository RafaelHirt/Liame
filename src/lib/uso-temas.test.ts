import { describe, expect, it } from "vitest";
import { carregarUsoDosTemas, type UsoTema } from "./uso-temas";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const linhas: UsoTema[] = Array.from({ length: 1105 }, (_, i) => ({ especialidade_id: id(i), entidades: (i % 3) + 1 }));

describe("carregarUsoDosTemas", () => {
  it("1.105 temas usados: busca todas as páginas e não perde os últimos", async () => {
    const pedidos: [number, number][] = [];
    const uso = await carregarUsoDosTemas(async (de, ate) => {
      pedidos.push([de, ate]);
      return { data: linhas.slice(de, ate + 1), error: null };
    });
    expect(pedidos).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(uso?.size).toBe(1105);
    expect(uso?.get(id(1104))).toBe(1104 % 3 + 1);
    expect(uso?.get(id(1000))).toBe(1000 % 3 + 1);
  });

  it("qualquer página com erro: uso indisponível (null), nunca uma lista parcial", async () => {
    const uso = await carregarUsoDosTemas(async (de, ate) =>
      de === 0 ? { data: linhas.slice(de, ate + 1), error: null } : { data: null, error: { message: "falha" } },
    );
    expect(uso).toBeNull();
  });
});
