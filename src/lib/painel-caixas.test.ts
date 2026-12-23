import { describe, expect, it } from "vitest";
import { faixaDaPagina, linkPainel, paginaDaBusca, pendenciasDaCaixa, textoAbertos } from "./painel-caixas";

const area = (sigla: string) => ({ id: sigla, sigla, nome: sigla, caminho: `HMTJ/${sigla}` });

describe("painel das caixas sem usuários habilitados", () => {
  it("separa providências de ciência (S1)", () => {
    expect(textoAbertos({ providencias: 1, ciencia: 8 })).toBe("1 providência · 8 para ciência");
    expect(textoAbertos({ providencias: 2, ciencia: 0 })).toBe("2 providências");
    expect(textoAbertos({ providencias: 0, ciencia: 1 })).toBe("1 para ciência");
    expect(textoAbertos({ providencias: 0, ciencia: 0 })).toBeNull();
  });
  it("soma as pendências da caixa", () => {
    expect(
      pendenciasDaCaixa({ area: area("X"), unidade_id: null, providencias: 2, ciencia: 1, aguardando_retorno: 1, para_devolver: 3, vencidos: 1 }),
    ).toBe(7);
  });
  it("faixa da página: primeira, última e lista que cabe numa página", () => {
    expect(faixaDaPagina({ total: 1105, pagina: 1, por_pagina: 50 })).toBe("1–50 de 1.105");
    expect(faixaDaPagina({ total: 1105, pagina: 23, por_pagina: 50 })).toBe("1.101–1.105 de 1.105");
    expect(faixaDaPagina({ total: 50, pagina: 1, por_pagina: 50 })).toBeNull();
  });
  it("página da URL e endereço do painel", () => {
    expect(paginaDaBusca("3")).toBe(3);
    expect(paginaDaBusca("0")).toBe(1);
    expect(paginaDaBusca("abc")).toBe(1);
    expect(paginaDaBusca(undefined)).toBe(1);
    expect(linkPainel({})).toBe("/caixas");
    expect(linkPainel({ unidade: "u1", sub: 2, nao: 1 })).toBe("/caixas?unidade=u1&sub=2");
  });
});

describe("unidadesDoFiltro (I3 da reauditoria do PR #17)", () => {
  it("inclui unidade que só tem envios não entregues", async () => {
    const { unidadesDoFiltro, rotuloDoFiltro } = await import("./painel-caixas");
    const u = unidadesDoFiltro({
      resumo_unidades: [{ id: "a", sigla: "HMTJ", total: 3, prontos: 1 }],
      resumo_nao_entregues: [
        { id: "b", sigla: "HCRI", total: 2 },
        { id: "a", sigla: "HMTJ", total: 1 },
      ],
    });
    expect(u.map((x) => x.sigla)).toEqual(["HCRI", "HMTJ"]);
    expect(rotuloDoFiltro(u[0]!)).toBe("HCRI · 2 não entregues");
    expect(rotuloDoFiltro(u[1]!)).toBe("HMTJ · 3 recebidos (1 já pode voltar) · 1 não entregue");
  });
});
