import { describe, expect, it } from "vitest";
import {
  ABAS,
  resumoEntidadePainel,
  abaDaEtapa,
  etapaDaAba,
  abaixoDe,
  andamentoAdministrador,
  CAIXA_L,
  codigoLivre,
  codigosCandidatos,
  codigoSugerido,
  desenharQuadro,
  etapaAtual,
  faltasPessoa,
  formatarCnpj,
  formatarCpf,
  iniciais,
  siglaSugerida,
} from "./funil";

describe("etapaAtual", () => {
  it("usa a etapa da URL, senão a última usada (S1), senão a primeira", () => {
    expect(etapaAtual("4", 2)).toBe(4);
    expect(etapaAtual(undefined, 6)).toBe(6);
    expect(etapaAtual("9", 3)).toBe(3);
    expect(etapaAtual("x", null)).toBe(1);
    expect(etapaAtual(null, 0)).toBe(1);
  });
});

describe("siglaSugerida e codigoSugerido", () => {
  it("usa as iniciais das palavras principais, sem acento", () => {
    expect(siglaSugerida("Setor de Contratos")).toBe("SC");
    expect(siglaSugerida("Gerência Administrativa e Financeira")).toBe("GAF");
    expect(siglaSugerida("Jurídico")).toBe("JURI");
    expect(siglaSugerida("")).toBe("");
  });
  it("código de tema com 2 a 6 letras", () => {
    expect(codigoSugerido("Residência médica")).toBe("RM");
    expect(codigoSugerido("Ouvidoria")).toBe("OUVI");
    expect(codigoSugerido("A")).toBe("A");
  });
});

describe("codigoLivre (código automático do tema)", () => {
  it("usa a sugestão quando está livre e pula as ocupadas", () => {
    expect(codigoLivre("Residência médica", [])).toBe("RM");
    expect(codigoLivre("Residência médica", ["RM"])).toBe("RES");
    expect(codigoLivre("Residência médica", ["rm", "RES", "RESI"])).toBe("RESID");
    expect(codigoLivre("Financeiro", ["FINA", "FIN", "FINAN", "FINANC"])).toBe("FINAA");
  });
  it("nome curto ou sem letras", () => {
    expect(codigoLivre("TI", [])).toBe("TI");
    expect(codigoLivre("A", [])).toBe("AA");
    expect(codigoLivre("123", [])).toBe("");
  });
  it("sempre 2 a 6 letras", () => {
    const usados: string[] = [];
    for (let i = 0; i < 40; i++) {
      const c = codigoLivre("Jurídico", usados);
      expect(c).toMatch(/^[A-Z]{2,6}$/);
      expect(usados).not.toContain(c);
      usados.push(c);
    }
  });
});

describe("codigosCandidatos", () => {
  it("lista sem repetição, na ordem de preferência, todos válidos", () => {
    const c = codigosCandidatos("Recursos Humanos");
    expect(c.slice(0, 3)).toEqual(["RH", "REC", "RECU"]);
    expect(new Set(c).size).toBe(c.length);
    expect(c.length).toBeGreaterThan(40);
    expect(c.every((x) => /^[A-Z]{2,6}$/.test(x))).toBe(true);
    expect(codigosCandidatos("123")).toEqual([]);
  });
});

describe("máscaras", () => {
  it("formata CPF e CNPJ enquanto se digita", () => {
    expect(formatarCpf("52601815906")).toBe("526.018.159-06");
    expect(formatarCpf("5260")).toBe("526.0");
    expect(formatarCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatarCnpj(null)).toBe("");
  });
});

describe("faltasPessoa (D10)", () => {
  const base = { email: "a@x.liame.test", cpf: "52601815906", temCpf: false, cargo: "c", area: "a", administrador: false };
  it("completo não falta nada", () => expect(faltasPessoa(base)).toEqual([]));
  it("lista o que falta", () => {
    expect(faltasPessoa({ ...base, email: "", cpf: "", cargo: "", area: null })).toEqual(["e-mail", "CPF", "cargo", "caixa"]);
  });
  it("administrador sem caixa e CPF já guardado contam como completos", () => {
    expect(faltasPessoa({ ...base, cpf: "", temCpf: true, area: null, administrador: true })).toEqual([]);
  });
});

describe("andamentoAdministrador (I2)", () => {
  const agora = new Date("2026-12-21T12:00:00Z");
  it("segue o convite até a confirmação", () => {
    expect(andamentoAdministrador(null, agora).rotulo).toMatch(/não gerado/);
    expect(andamentoAdministrador({ situacao: "pendente", expira_em: "2026-12-22T00:00:00Z", confirmado_em: null }, agora).rotulo).toBe("Aguardando aceite");
    expect(andamentoAdministrador({ situacao: "pendente", expira_em: "2026-12-20T00:00:00Z", confirmado_em: null }, agora).rotulo).toMatch(/vencido/);
    expect(andamentoAdministrador({ situacao: "aguardando_confirmacao", expira_em: "x", aceito_em: "2026-12-18T00:00:00Z", confirmado_em: null }, agora)).toEqual({
      rotulo: "Aguardando confirmação da equipe Liame",
      confirmar: true,
      renovar: false,
    });
    // I5 (auditoria do PR #11): passou de 7 dias do aceite → não confirma; renova.
    expect(andamentoAdministrador({ situacao: "aguardando_confirmacao", expira_em: "x", aceito_em: "2026-12-10T00:00:00Z", confirmado_em: null }, agora)).toMatchObject({
      confirmar: false,
      renovar: true,
    });
    expect(andamentoAdministrador({ situacao: "revogado", expira_em: "x", confirmado_em: null }, agora).renovar).toBe(true);
    expect(andamentoAdministrador({ situacao: "aceito", expira_em: "x", confirmado_em: "2026-12-21" }, agora).rotulo).toBe("Administrador confirmado");
  });
});

describe("desenharQuadro", () => {
  const c = (id: string, ligada_a_id: string | null, topo = false) => ({ id, ligada_a_id, topo, ordem: id });
  it("põe a raiz centrada sobre as filhas e liga com linhas", () => {
    const { posicoes, segmentos, largura, altura } = desenharQuadro([c("dir", null, true), c("a", "dir"), c("b", "dir"), c("solta", null)]);
    const p = Object.fromEntries(posicoes.map((x) => [x.id, x]));
    expect(p.solta).toBeUndefined();
    expect(p.a!.y).toBeGreaterThan(p.dir!.y);
    expect(p.dir!.x + CAIXA_L / 2).toBe((p.a!.x + p.b!.x) / 2 + CAIXA_L / 2);
    expect(segmentos.length).toBe(4);
    expect(largura).toBeGreaterThan(CAIXA_L);
    expect(altura).toBeGreaterThan(0);
  });
  it("não entra em laço com ciclo", () => {
    const { posicoes } = desenharQuadro([c("a", "b", true), c("b", "a")]);
    expect(posicoes.map((x) => x.id).sort()).toEqual(["a", "b"]);
  });
  it("quadro vazio", () => expect(desenharQuadro([])).toEqual({ posicoes: [], segmentos: [], largura: 0, altura: 0 }));
});

describe("abaixoDe e iniciais", () => {
  it("a caixa e as de baixo dela", () => {
    expect([...abaixoDe("a", [{ id: "a", ligada_a_id: null }, { id: "b", ligada_a_id: "a" }, { id: "c", ligada_a_id: "b" }, { id: "d", ligada_a_id: null }])].sort()).toEqual(["a", "b", "c"]);
  });
  it("iniciais", () => {
    expect(iniciais("Ana Maria Souza")).toBe("AS");
    expect(iniciais("Ana")).toBe("A");
    expect(iniciais(" ")).toBe("?");
  });
});

describe("abas do funil (pacote UX)", () => {
  it("7 etapas em 5 abas, na ordem, sem sobrar etapa", () => {
    expect(ABAS.map((a) => a.rotulo)).toEqual(["Entidade", "Estrutura", "Pessoas", "Temas e destino", "Liberar acesso"]);
    expect(ABAS.flatMap((a) => [...a.etapas])).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("cada etapa cai na aba certa; etapa inválida cai na primeira", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((e) => abaDaEtapa(e).rotulo)).toEqual([
      "Entidade",
      "Estrutura",
      "Estrutura",
      "Pessoas",
      "Temas e destino",
      "Temas e destino",
      "Liberar acesso",
    ]);
    expect(abaDaEtapa(99).rotulo).toBe("Entidade");
  });
  it("a aba abre na primeira etapa dela", () => {
    expect(ABAS.map(etapaDaAba)).toEqual([1, 2, 4, 5, 7]);
  });
});

describe("resumo da entidade no painel (I1 da auditoria do PR #26)", () => {
  it("em implantação: aba onde parou e pendências", () => {
    expect(resumoEntidadePainel("implantacao", 2, 7)).toBe("Parou em: Liberar acesso · 2 pendências");
    expect(resumoEntidadePainel("implantacao", 1, 3)).toBe("Parou em: Estrutura · 1 pendência");
    expect(resumoEntidadePainel("implantacao", 0, 6)).toBe("Parou em: Temas e destino · pronta para ativar");
  });
  it("etapa desconhecida não vira 'Entidade'", () => {
    for (const e of [null, 0, 8, 2.5, Number.NaN]) {
      expect(resumoEntidadePainel("implantacao", 1, e)).toBe("Etapa não carregada · 1 pendência");
    }
  });
  it("ativa e suspensa não mostram pendências nem etapa", () => {
    expect(resumoEntidadePainel("ativa", 3, 2)).toBe("Implantação concluída");
    expect(resumoEntidadePainel("suspensa", 3, 2)).toBe("Acesso suspenso");
  });
});
