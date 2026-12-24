import { describe, expect, it } from "vitest";
import { type ContaDeTeste, filtrarContas, mensagemTroca, textoFim } from "./troca";

const conta = (nome: string, entidade: string, caixas: string[]): ContaDeTeste => ({ user_id: nome, nome, entidade, caixas, atual: false });

describe("troca de usuário (tela)", () => {
  it("mostra o horário de Brasília e o tempo restante", () => {
    const agora = Date.parse("2027-01-10T12:00:00Z");
    expect(textoFim("2027-01-10T19:30:00Z", agora)).toBe("termina às 16:30 · faltam 7 h 30 min");
    expect(textoFim("2027-01-10T12:09:00Z", agora)).toBe("termina às 09:09 · faltam 9 min");
    expect(textoFim("2027-01-10T11:00:00Z", agora)).toBe("termina às 08:00 · faltam 0 min");
  });

  it("busca por nome, entidade ou caixa, sem acento", () => {
    const contas = [conta("Gina Moura", "HMTJ", ["HMTJ/HEAL/GEMOD"]), conta("Paulo Prado", "HMTJ", ["HMTJ/DIREX"]), conta("Ana", "FAUR", ["FAUR/UPAN/GEFIN"])];
    expect(filtrarContas(contas, "")).toHaveLength(3);
    expect(filtrarContas(contas, "gemod").map((c) => c.nome)).toEqual(["Gina Moura"]);
    expect(filtrarContas(contas, "faur").map((c) => c.nome)).toEqual(["Ana"]);
    expect(filtrarContas([conta("João Ávila", "HMTJ", [])], "joao avila")).toHaveLength(1);
  });

  it("motivos da função viram texto claro; o resto é genérico", () => {
    expect(mensagemTroca("conta_indisponivel")).toBe("Essa conta de teste não está disponível agora.");
    expect(mensagemTroca("qualquer")).toBe("Não foi possível trocar de usuário. Tente de novo.");
  });
});

describe("saída de uma sessão (B1 da auditoria do PR #21)", () => {
  it("basta uma revogação; com as duas falhando, não sai", async () => {
    const { resultadoSaida } = await import("./troca");
    expect(resultadoSaida(null, true)).toBe(true); // conta comum
    expect(resultadoSaida(true, true)).toBe(true);
    expect(resultadoSaida(false, true)).toBe(true); // encerramento falhou: a saída local apagou a sessão
    expect(resultadoSaida(true, false)).toBe(true); // saída local falhou: o banco já recusa o teste encerrado
    expect(resultadoSaida(false, false)).toBe(false);
    expect(resultadoSaida(null, false)).toBe(false);
  });
});
