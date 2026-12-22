import { describe, expect, it } from "vitest";
import {
  custoDaLeitura,
  normalizarSigla,
  siglaDoNome,
  sinaisDeDadosPessoais,
  tipoPelosBytes,
  validarProposta,
  type Proposta,
} from "../../supabase/functions/_shared/importacao";
import { type AreaRef, conferenciaInicial, itensParaAplicar, niveis, ordemDaArvore, pendencias, situacaoNaTela } from "./importacao";

// Fase 2.5i · funções puras da importação com IA (dados fictícios; nenhuma chamada à IA).

const caixa = (ref: string, nome: string, sigla: string, ligada: string | null, diretoria = false) => ({
  ref,
  nome,
  sigla_sugerida: sigla,
  ligada_a_ref: ligada,
  e_diretoria_sugerida: diretoria,
  conferir: false,
  motivo: "",
});

describe("validarProposta (a resposta da IA nunca é confiada sem checagem)", () => {
  it("recusa forma inválida", () => {
    expect(validarProposta(null)).toBeNull();
    expect(validarProposta({ caixas: "x", cargos: [] })).toBeNull();
    expect(validarProposta([])).toBeNull();
  });

  it("refs repetidas, ligação inexistente e ciclo viram 'conferir'", () => {
    const p = validarProposta({
      titulo: "T",
      unidade_sugerida: null,
      caixas: [caixa("a", "Setor A", "SETA", "b"), caixa("b", "Setor B", "SETB", "a"), caixa("a", "Setor C", "SETC", "zz"), caixa("d", "X", "", null)],
      ligacoes_consultivas: [{ de_ref: "a", para_ref: "nada" }],
      cargos: [],
      observacoes: [],
    })!;
    expect(p.caixas.map((c) => c.ref)).toEqual(["a", "b", "a_"]); // "X" tem menos de 2 letras: fora
    expect(p.caixas[2]).toMatchObject({ ligada_a_ref: null, conferir: true });
    // O ciclo a→b→a é quebrado em quem o fecha.
    expect(p.caixas.filter((c) => c.ligada_a_ref === null && c.ref !== "a_")).toHaveLength(1);
    expect(p.ligacoes_consultivas).toEqual([]);
  });

  it("uma diretoria só; cargo repetido sai; sigla ausente é sugerida e marcada", () => {
    const p = validarProposta({
      titulo: "T",
      unidade_sugerida: { nome: "Hospital Fictício do Norte", sigla: "" },
      caixas: [caixa("a", "Diretoria Geral", "DG", null, true), caixa("b", "Diretoria Técnica", "DT", null, true), caixa("c", "Gerência de Enfermagem", "", "a")],
      ligacoes_consultivas: [],
      cargos: [
        { nome: "Enfermeiro", caixa_ref: "c", conferir: false },
        { nome: "enfermeiro", caixa_ref: null, conferir: false },
      ],
      observacoes: [],
    })!;
    expect(p.caixas.filter((c) => c.e_diretoria_sugerida).map((c) => c.ref)).toEqual(["a"]);
    expect(p.caixas[1].conferir).toBe(true);
    expect(p.caixas[2]).toMatchObject({ sigla_sugerida: "GE", conferir: true });
    expect(p.cargos).toEqual([{ nome: "Enfermeiro", caixa_ref: "c", conferir: false }]);
    expect(p.unidade_sugerida).toEqual({ nome: "Hospital Fictício do Norte", sigla: "HFN" });
  });
});

describe("siglas", () => {
  it("normaliza acentos e limita a 12", () => {
    expect(normalizarSigla("gê-fin")).toBe("GEFIN");
    expect(normalizarSigla("a")).toBe("");
    expect(normalizarSigla("ABCDEFGHIJKLMNOP")).toHaveLength(12);
    expect(siglaDoNome("Coordenação de Compras")).toBe("CC");
    expect(siglaDoNome("Jurídico")).toBe("JURI");
  });
});

describe("barreira de dados pessoais (B1)", () => {
  it("CPF válido barra; número qualquer não", () => {
    expect(sinaisDeDadosPessoais("Responsável 529.982.247-25")).toBe("CPF");
    expect(sinaisDeDadosPessoais("Código 111.111.111-11 e 123.456.789-00")).toBeNull();
  });
  it("muitos e-mails, telefones ou matrículas barram; poucos não", () => {
    const emails = Array.from({ length: 5 }, (_, i) => `p${i}@exemplo.test`).join(" ");
    expect(sinaisDeDadosPessoais(emails)).toBe("e-mails");
    expect(sinaisDeDadosPessoais("contato@exemplo.test ouvidoria@exemplo.test")).toBeNull();
    const fones = Array.from({ length: 5 }, (_, i) => `(62) 9${i}000-000${i}`).join(" ");
    expect(sinaisDeDadosPessoais(fones)).toBe("telefones");
    expect(sinaisDeDadosPessoais("Matrícula 12345, matrícula: 23456, Matricula 34567")).toBe("matrículas");
    expect(sinaisDeDadosPessoais("Diretoria Geral → Gerência Administrativa → Compras")).toBeNull();
  });

  it("B2 da auditoria do PR #13: remuneração individual barra; salário por cargo passa", () => {
    const individual = ["Maria da Silva Souza R$ 5.432,10", "Joana Pereira Lima 4.100,00", "Ana Costa R$ 3.900,00"].join("\n");
    expect(sinaisDeDadosPessoais(individual)).toBe("remuneração individual");
    const porCargo = ["Gerente Administrativo R$ 9.000,00", "Enfermeiro Supervisor R$ 6.500,00", "Técnico de Enfermagem R$ 3.200,00", "Auxiliar Administrativo R$ 2.100,00"].join("\n");
    expect(sinaisDeDadosPessoais(porCargo)).toBeNull();
    expect(sinaisDeDadosPessoais("Folha de pagamento: 1.000,00; 2.000,00; 3.000,00")).toBe("remuneração individual");
    expect(sinaisDeDadosPessoais("Tabela salarial: Nível I 2.000,00 Nível II 2.500,00 Nível III 3.000,00")).toBeNull();
  });
});

describe("arquivo e custo", () => {
  it("tipo pelos bytes, não pela extensão", () => {
    expect(tipoPelosBytes(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(tipoPelosBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(tipoPelosBytes(new TextEncoder().encode("<html>"))).toBeNull();
  });
  it("custo pela tabela do modelo; reserva pela mais cara", () => {
    expect(custoDaLeitura("claude-opus-5-6", { input_tokens: 100_000, output_tokens: 10_000 }).usd).toBe(0.6);
    expect(custoDaLeitura("claude-sonnet-5-6", { input_tokens: 100_000, output_tokens: 10_000 }).usd).toBe(0.3);
    expect(custoDaLeitura("reserva", { input_tokens: 250_000, output_tokens: 32_000 }).usd).toBe(2.05);
  });
});

const PROPOSTA: Proposta = {
  titulo: "T",
  unidade_sugerida: { nome: "Hospital Importado", sigla: "HIMP" },
  caixas: [
    caixa("c1", "Conselho", "CONSAD", null),
    caixa("c2", "Diretoria Geral", "DG", null, true),
    caixa("c3", "Gerência Financeira", "GEFIN", "c2"),
    caixa("c4", "Tesouraria", "TES", "c3"),
  ],
  ligacoes_consultivas: [],
  cargos: [{ nome: "Tesoureiro", caixa_ref: "c4", conferir: false }],
  observacoes: [],
};
const UN = "00000000-0000-4000-8000-0000000000aa";
const EXISTENTES: AreaRef[] = [
  { id: "00000000-0000-4000-8000-0000000000d1", sigla: "DIR", nome: "Diretoria", unidade_id: UN, diretoria: true },
  { id: "00000000-0000-4000-8000-0000000000f1", sigla: "GEFIN", nome: "Gerência financeira", unidade_id: UN },
];

describe("conferência", () => {
  it("sigla existente já começa como 'usar a existente'; cargo vale para o destino", () => {
    const c = conferenciaInicial(PROPOSTA, { tipo: "unidade", unidade_id: UN }, EXISTENTES);
    expect(c.unidade).toBeNull();
    expect(c.caixas.find((x) => x.ref === "c3")?.existente).toBe(EXISTENTES[1].id);
    expect(c.cargos[0]).toMatchObject({ unidades: [UN], corporativo: false, nova_unidade: false });
    expect(pendencias(c, { tipo: "unidade", unidade_id: UN }, EXISTENTES)).toEqual([]);
  });

  it("árvore: cada caixa logo abaixo da superior, com recuo", () => {
    const c = conferenciaInicial(PROPOSTA, { tipo: "corporativo", unidade_id: null }, []);
    expect(ordemDaArvore(c.caixas).map((x) => x.ref)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(Object.fromEntries(niveis(c.caixas))).toEqual({ c1: 0, c2: 0, c3: 1, c4: 2 });
  });

  it("linha excluída: a de baixo sobe para a superior incluída", () => {
    const destino = { tipo: "corporativo" as const, unidade_id: null };
    const c = conferenciaInicial(PROPOSTA, destino, []);
    c.caixas = c.caixas.map((x) => (x.ref === "c3" ? { ...x, incluir: false } : x));
    const itens = itensParaAplicar(c, destino);
    expect(itens.caixas.map((x) => x.ref)).toEqual(["c1", "c2", "c4"]);
    expect(itens.caixas.find((x) => x.ref === "c4")).toMatchObject({ ligada_a_ref: "c2", ligada_a_id: null });
    expect(itens.unidade).toBeNull();
  });

  it("pendências: sigla repetida, sem escopo, duas diretorias, unidade nova sem sigla", () => {
    const destino = { tipo: "nova_unidade" as const, unidade_id: null };
    const c = conferenciaInicial(PROPOSTA, destino, []);
    c.unidade = { sigla: "", nome: "Hospital" };
    c.caixas = c.caixas.map((x) => (x.ref === "c4" ? { ...x, sigla: "CONSAD" } : x.ref === "c1" ? { ...x, diretoria: true } : x));
    c.cargos = [{ ...c.cargos[0], nova_unidade: false }];
    expect(pendencias(c, destino, []).map((p) => `${p.ref}:${p.motivo}`)).toEqual([
      "unidade:unidade_invalida",
      "diretoria:diretoria_repetida",
      "c1:sigla_repetida",
      "c4:sigla_repetida",
      "cargo:Tesoureiro:cargo_sem_escopo",
    ]);
  });
});

describe("situação na tela (B3)", () => {
  const agora = Date.parse("2026-12-22T12:00:00Z");
  it("lendo com prazo vencido aparece como interrompida", () => {
    expect(situacaoNaTela("lendo", { situacao: "lendo", prazo: "2026-12-22T11:59:00Z", falha_tipo: null }, agora)).toEqual({ tipo: "interrompida", falha: "interrompida" });
    expect(situacaoNaTela("lendo", { situacao: "lendo", prazo: "2026-12-22T12:05:00Z", falha_tipo: null }, agora)).toEqual({ tipo: "lendo", falha: null });
  });
  it("falha da última tentativa aparece mesmo com proposta anterior", () => {
    expect(situacaoNaTela("proposta", { situacao: "falhou", prazo: "2026-12-22T11:00:00Z", falha_tipo: "recusa" }, agora)).toEqual({ tipo: "proposta", falha: "recusa" });
    expect(situacaoNaTela("erro", { situacao: "expirada", prazo: "2026-12-22T11:00:00Z", falha_tipo: null }, agora)).toEqual({ tipo: "erro", falha: "interrompida" });
  });
});
