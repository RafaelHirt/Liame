import { describe, expect, it } from "vitest";
import { pendenciasDaCaixa, resumoPorUnidade, type Substituicao, substituicoesDaUnidade } from "./painel-caixas";

const area = (sigla: string) => ({ id: sigla, sigla, nome: sigla, caminho: `HMTJ/${sigla}` });
const sub = (nup: string, unidade: string, iria: string | null): Substituicao => ({
  processo_id: nup,
  nup,
  assunto: "Assunto fictício",
  unidade: { id: unidade, sigla: unidade },
  caixa: area("DEX"),
  no_lugar_de: area(`${unidade}/DIR`),
  iria_agora: iria ? area(iria) : null,
  vencido: false,
});

describe("painel das caixas sem ninguém", () => {
  it("filtra por unidade (a caixa máxima que substitui duas unidades vê cada uma separada)", () => {
    const lista = [sub("1", "HEAL", "HEAL/DIR"), sub("2", "HCRI", null), sub("3", "HEAL", null)];
    expect(substituicoesDaUnidade(lista, "HEAL").map((s) => s.nup)).toEqual(["1", "3"]);
    expect(substituicoesDaUnidade(lista, null)).toHaveLength(3);
  });
  it("nunca inclui processo próprio (sem 'no lugar de')", () => {
    expect(substituicoesDaUnidade([{ ...sub("9", "HEAL", null), no_lugar_de: null }], "HEAL")).toEqual([]);
  });
  it("resume por unidade, contando os que já podem voltar", () => {
    expect(resumoPorUnidade([sub("1", "HEAL", "HEAL/DIR"), sub("2", "HCRI", null), sub("3", "HEAL", null)])).toEqual([
      { id: "HCRI", sigla: "HCRI", total: 1, prontos: 0 },
      { id: "HEAL", sigla: "HEAL", total: 2, prontos: 1 },
    ]);
  });
  it("soma as pendências da caixa", () => {
    expect(pendenciasDaCaixa({ area: area("X"), unidade_id: null, abertos: 2, aguardando_retorno: 1, para_devolver: 3, vencidos: 1 })).toBe(6);
  });
});
