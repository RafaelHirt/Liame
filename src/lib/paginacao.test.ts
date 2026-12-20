import { describe, expect, it } from "vitest";
import { todasAsLinhas } from "./paginacao";

/** Simula o PostgREST: devolve no máximo `max` linhas do intervalo pedido. */
function fonte(total: number, max = 1000) {
  const chamadas: [number, number][] = [];
  const linhas = Array.from({ length: total }, (_, i) => ({ id: i }));
  const pagina = async (de: number, ate: number) => {
    chamadas.push([de, ate]);
    return { data: linhas.slice(de, Math.min(ate + 1, de + max)), error: null };
  };
  return { pagina, chamadas };
}

describe("todasAsLinhas", () => {
  it("junta as páginas além do limite de 1.000 (1.200 áreas)", async () => {
    const f = fonte(1200);
    const r = await todasAsLinhas(f.pagina);
    expect(r).toHaveLength(1200);
    expect(r.at(-1)).toEqual({ id: 1199 });
    expect(f.chamadas).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it("lista pequena: uma consulta só", async () => {
    const f = fonte(37);
    expect(await todasAsLinhas(f.pagina)).toHaveLength(37);
    expect(f.chamadas).toHaveLength(1);
  });

  it("múltiplo exato do limite: uma consulta a mais, vazia", async () => {
    const f = fonte(2000);
    expect(await todasAsLinhas(f.pagina)).toHaveLength(2000);
    expect(f.chamadas).toHaveLength(3);
  });

  it("erro do banco não vira lista parcial", async () => {
    await expect(todasAsLinhas(async () => ({ data: null, error: { message: "x" } }))).rejects.toThrow();
  });
});
