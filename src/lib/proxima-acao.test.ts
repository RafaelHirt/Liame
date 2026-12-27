import { describe, expect, it } from "vitest";
import { type EntradaProximaAcao, proximaAcao, rotuloProximaAcao } from "./proxima-acao";

const EU = "11111111-1111-1111-1111-111111111111";
const OUTRA = "22222222-2222-2222-2222-222222222222";

const base: EntradaProximaAcao = {
  concluido: false,
  atuante: true,
  linha: { papel: "providencias", aberta: true, atribuida_a: EU, atribuida_nome: "Eu" },
  usuarioId: EU,
  devolverPara: [],
  diretoriaCompetente: false,
  outrasProvidencias: false,
  retornosPendentes: false,
};
const com = (m: Partial<EntradaProximaAcao>, linha?: Partial<NonNullable<EntradaProximaAcao["linha"]>>) => ({
  ...base,
  ...m,
  linha: m.linha === null ? null : { ...base.linha!, ...linha },
});

describe("próxima ação: cada linha da tabela", () => {
  it("1. respondido ou perfil de consulta: nenhuma", () => {
    expect(proximaAcao(com({ concluido: true }))).toEqual({ tipo: "nenhuma" });
    expect(proximaAcao(com({ atuante: false }))).toEqual({ tipo: "nenhuma" });
  });
  it("2. fechado na área: reabrir (secundária, sem rótulo principal)", () => {
    const a = proximaAcao(com({}, { aberta: false, atribuida_a: null }));
    expect(a).toEqual({ tipo: "reabrir" });
    expect(rotuloProximaAcao(a)).toBeNull();
  });
  it("3. conhecimento: registrar ciência", () => {
    expect(rotuloProximaAcao(proximaAcao(com({}, { papel: "conhecimento", atribuida_a: null })))).toBe("Registrar ciência");
  });
  it("4. providências sem responsável: assumir", () => {
    expect(rotuloProximaAcao(proximaAcao(com({}, { atribuida_a: null, atribuida_nome: null })))).toBe("Assumir processo");
  });
  it("5. atribuído com retorno devido: devolver", () => {
    expect(rotuloProximaAcao(proximaAcao(com({ devolverPara: ["HMTJ/HEAL"] })))).toBe("Devolver para HMTJ/HEAL");
  });
  it("6. diretoria sozinha, sem retornos: responder", () => {
    expect(rotuloProximaAcao(proximaAcao(com({ diretoriaCompetente: true })))).toBe("Enviar o ofício e concluir");
  });
  it("7. atribuído a mim: elaborar despacho", () => {
    expect(rotuloProximaAcao(proximaAcao(base))).toBe("Incluir documento");
  });
  it("8. atribuído a outra pessoa: nenhuma principal, mostra o responsável", () => {
    const a = proximaAcao(com({}, { atribuida_a: OUTRA, atribuida_nome: "Roberto" }));
    expect(a).toEqual({ tipo: "com_outra_pessoa", responsavel: "Roberto" });
    expect(rotuloProximaAcao(a)).toBeNull();
  });
  it("9. nunca passou pela área: nenhuma", () => {
    expect(proximaAcao(com({ linha: null }))).toEqual({ tipo: "nenhuma" });
  });
});

describe("próxima ação: várias condições verdadeiras", () => {
  it("respondido vence tudo, mesmo com retorno devido e sem responsável", () => {
    expect(proximaAcao(com({ concluido: true, devolverPara: ["A"] }, { atribuida_a: null }))).toEqual({ tipo: "nenhuma" });
  });
  it("sem responsável vem antes de devolver e de responder", () => {
    expect(proximaAcao(com({ devolverPara: ["A"], diretoriaCompetente: true }, { atribuida_a: null })).tipo).toBe("assumir");
  });
  it("diretoria com retorno devido: devolver, não responder", () => {
    expect(proximaAcao(com({ diretoriaCompetente: true, devolverPara: ["HMTJ/GEMOD"], retornosPendentes: true })).tipo).toBe(
      "devolver",
    );
  });
  it("diretoria com retorno pendente de outra área (não devido por ela): não responde; segue para despacho", () => {
    expect(proximaAcao(com({ diretoriaCompetente: true, retornosPendentes: true })).tipo).toBe("despacho");
  });
  it("diretoria com outras providências abertas: não responde", () => {
    expect(proximaAcao(com({ diretoriaCompetente: true, outrasProvidencias: true })).tipo).toBe("despacho");
  });
  it("diretoria sozinha atribuída a outra pessoa ainda responde (linha 6 antes da 8)", () => {
    expect(proximaAcao(com({ diretoriaCompetente: true }, { atribuida_a: OUTRA })).tipo).toBe("responder");
  });
  it("devolver vale mesmo atribuído a outra pessoa (linha 5 antes da 8)", () => {
    expect(proximaAcao(com({ devolverPara: ["A", "B"] }, { atribuida_a: OUTRA }))).toEqual({ tipo: "devolver", para: ["A", "B"] });
  });
  it("conhecimento com retorno devido continua ciência", () => {
    expect(proximaAcao(com({ devolverPara: ["A"] }, { papel: "conhecimento" })).tipo).toBe("ciencia");
  });
  it("perfil de consulta com linha aberta: nenhuma", () => {
    expect(proximaAcao(com({ atuante: false }, { atribuida_a: null })).tipo).toBe("nenhuma");
  });
});
