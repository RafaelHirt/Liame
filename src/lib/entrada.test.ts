import { describe, expect, it } from "vitest";
import { diaDaMensagem, situacaoDaBusca, textoPara, textoSituacao } from "./entrada";

describe("entrada simulada", () => {
  it("dia da mensagem no fuso de São Paulo", () => {
    expect(diaDaMensagem("2026-12-23T02:30:00Z")).toBe("2026-12-22");
    expect(diaDaMensagem("2026-12-23T12:00:00Z")).toBe("2026-12-23");
  });
  it("aba da busca e textos", () => {
    expect(situacaoDaBusca("iniciada")).toBe("iniciada");
    expect(situacaoDaBusca("qualquer")).toBe("nova");
    expect(textoPara({ para: null })).toBe("Para: não informado");
    expect(textoPara({ para: { id: "x", sigla: "HEAL", nome: "Hospital" } })).toBe("Para: HEAL");
    expect(textoSituacao({ situacao: "nao_processo", motivo: "duplicada", processo: null })).toBe("Não é processo · Duplicada");
    expect(textoSituacao({ situacao: "iniciada", motivo: null, processo: { id: "p", nup: "LIA-2026.000001" } })).toBe("Processo LIA-2026.000001");
    expect(textoSituacao({ situacao: "nova", motivo: null, processo: null })).toBe("Nova");
  });
});
