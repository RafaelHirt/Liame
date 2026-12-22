import { describe, expect, it } from "vitest";
import { caixasDoDestino } from "./importacao-dados";

// I5 da auditoria do PR #13: 1.105 caixas na unidade de destino e outras em outra unidade. O dublê
// imita o PostgREST: aplica os filtros e a ordem pedidos e corta em 1.000 linhas por pedido.

type Linha = { id: string; sigla: string; nome: string; unidade_id: string | null; e_diretoria: boolean; e_diretoria_executiva: boolean; entidade_id: string; ativa: boolean };

function banco(linhas: Linha[]) {
  const pedidos: string[] = [];
  const cliente = {
    from() {
      return {
        select() {
          const filtros: ((l: Linha) => boolean)[] = [];
          const ordem: string[] = [];
          let faixa: [number, number] = [0, 999];
          const q = {
            eq(c: keyof Linha, v: unknown) {
              filtros.push((l) => l[c] === v);
              return q;
            },
            is(c: keyof Linha, v: null) {
              filtros.push((l) => l[c] === v);
              return q;
            },
            order(c: string) {
              ordem.push(c);
              return q;
            },
            range(de: number, ate: number) {
              faixa = [de, ate];
              return q;
            },
            then<R>(ok: (r: { data: Linha[]; error: null }) => R) {
              pedidos.push(`${ordem.join(",")}:${faixa.join("-")}`);
              const ordenadas = linhas
                .filter((l) => filtros.every((f) => f(l)))
                .sort((a, b) => ordem.reduce((r, c) => r || String(a[c as keyof Linha]).localeCompare(String(b[c as keyof Linha])), 0));
              const fim = Math.min(faixa[1], faixa[0] + 999); // teto de 1.000 por pedido
              return Promise.resolve(ok({ data: ordenadas.slice(faixa[0], fim + 1), error: null }));
            },
          };
          return q;
        },
      };
    },
  };
  return { cliente, pedidos };
}

const ENT = "e1";
const linha = (n: number, unidade: string | null, extra: Partial<Linha> = {}): Linha => ({
  id: `id-${String(n).padStart(5, "0")}`,
  sigla: `C${n % 37}`, // siglas repetidas entre unidades: a ordem por id desempata
  nome: `Caixa fictícia ${n}`,
  unidade_id: unidade,
  e_diretoria: false,
  e_diretoria_executiva: false,
  entidade_id: ENT,
  ativa: true,
  ...extra,
});

describe("caixas do destino da conferência", () => {
  const linhas = [
    ...Array.from({ length: 1105 }, (_, n) => linha(n, "u1")),
    ...Array.from({ length: 900 }, (_, n) => linha(5000 + n, "u2")),
    ...Array.from({ length: 50 }, (_, n) => linha(8000 + n, null)),
    linha(9000, "u1", { ativa: false }),
    linha(9001, "u1", { entidade_id: "outra" }),
  ];

  it("1.105 caixas na unidade: todas, sem repetir, filtradas no banco, em duas páginas", async () => {
    const { cliente, pedidos } = banco(linhas);
    const r = await caixasDoDestino(cliente, ENT, { tipo: "unidade", unidade_id: "u1" });
    expect(r).toHaveLength(1105);
    expect(new Set(r.map((x) => x.id)).size).toBe(1105);
    expect(r.every((x) => x.unidade_id === "u1")).toBe(true);
    expect(pedidos).toEqual(["sigla,id:0-999", "sigla,id:1000-1999"]);
  });

  it("Corporativo: só as caixas sem unidade; unidade nova: nenhuma consulta", async () => {
    const { cliente } = banco(linhas);
    expect(await caixasDoDestino(cliente, ENT, { tipo: "corporativo", unidade_id: null })).toHaveLength(50);
    const nova = banco(linhas);
    expect(await caixasDoDestino(nova.cliente, ENT, { tipo: "nova_unidade", unidade_id: null })).toEqual([]);
    expect(nova.pedidos).toEqual([]);
  });
});
