import { describe, expect, it } from "vitest";
import { diaDaMensagem, itemEntrada, perfilQueConta, situacaoDaBusca, textoPara, textoSituacao } from "./entrada";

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

  it("menu: Entrada só no perfil em uso que confere; contador só por ele", () => {
    const e = { perfis: ["p-direx", "p-admin"] };
    expect(itemEntrada(null, null)).toBeNull();
    expect(itemEntrada({ perfis: [] }, null)).toBeNull();
    expect(itemEntrada(e, "p-gemod", 3)).toBeNull();
    expect(itemEntrada(e, "p-admin", 3)).toEqual({ href: "/entrada?como=p-admin", rotulo: "Entrada", contador: 3 });
    // Tela sem perfil: o item leva o primeiro perfil, sem número.
    expect(itemEntrada(e, null, 3)).toEqual({ href: "/entrada?como=p-direx", rotulo: "Entrada" });
    expect(perfilQueConta(e, "p-gemod")).toBeNull();
    expect(perfilQueConta(e, null)).toBeNull();
    expect(perfilQueConta(e, "p-direx")).toBe("p-direx");
  });
});
