import { describe, expect, it } from "vitest";
import { aplicarCabecalho, lerCabecalho, linhasCabecalho } from "./cabecalho-oficio";

const TEXTO = "Senhor(a),\n\nEncaminhamos as informações.";

describe("cabeçalho do ofício ao ente", () => {
  it("monta as linhas só do que foi preenchido", () => {
    expect(linhasCabecalho("SES", { area: "  COFIN ", destino: "", numero: "" })).toEqual(["Área destinatária: SES — COFIN"]);
    expect(linhasCabecalho("SES", { area: "", destino: "novo", numero: "" })).toEqual(["Processo no órgão: novo processo"]);
    expect(linhasCabecalho("SES", { area: "", destino: "existente", numero: "2026.0042" })).toEqual([
      "Processo no órgão: incluir no processo nº 2026.0042",
    ]);
    expect(linhasCabecalho("SES", { area: "", destino: "existente", numero: " " })).toEqual([]);
  });

  it("põe no topo e troca sem duplicar; o corpo nunca muda", () => {
    const um = aplicarCabecalho(TEXTO, "SES", { area: "COFIN", destino: "novo", numero: "" });
    expect(um).toBe(`Área destinatária: SES — COFIN\nProcesso no órgão: novo processo\n\n${TEXTO}`);
    const dois = aplicarCabecalho(um, "SES", { area: "SUPLAN", destino: "existente", numero: "77" });
    expect(dois).toBe(`Área destinatária: SES — SUPLAN\nProcesso no órgão: incluir no processo nº 77\n\n${TEXTO}`);
    expect(aplicarCabecalho(dois, "SES", { area: "", destino: "", numero: "" })).toBe(TEXTO);
  });

  it("minuta reaberta: lê o cabeçalho do texto; mudar só o número mantém a área (auditoria do PR #28, I1)", () => {
    const salvo = aplicarCabecalho(TEXTO, "SES", { area: "COFIN", destino: "existente", numero: "42" });
    const lido = lerCabecalho(salvo, "SES");
    expect(lido).toEqual({ area: "COFIN", destino: "existente", numero: "42" });
    expect(aplicarCabecalho(salvo, "SES", { ...lido, numero: "43" })).toBe(
      `Área destinatária: SES — COFIN\nProcesso no órgão: incluir no processo nº 43\n\n${TEXTO}`,
    );
    expect(lerCabecalho(aplicarCabecalho(TEXTO, "SES", { area: "", destino: "novo", numero: "" }), "SES")).toEqual({ area: "", destino: "novo", numero: "" });
    expect(lerCabecalho(TEXTO, "SES")).toEqual({ area: "", destino: "", numero: "" });
    // Linha no corpo, fora do topo, não conta.
    expect(lerCabecalho(`Senhor(a),\nProcesso no órgão: novo processo`, "SES").destino).toBe("");
  });

  it("conferência do PR #28 (I1): linha escrita à mão em outro formato nunca some ao mudar um campo", () => {
    const texto = "Área destinatária: SES — JUR\nProcesso no órgão: 2026/42\n\nCorpo";
    const lido = lerCabecalho(texto, "SES");
    expect(lido).toEqual({ area: "JUR", destino: "", numero: "" });
    const novo = aplicarCabecalho(texto, "SES", { ...lido, area: "COFIN" });
    expect(novo).toBe("Área destinatária: SES — COFIN\n\nProcesso no órgão: 2026/42\n\nCorpo");
    expect(novo).toContain("2026/42");
    // Escolher depois "Novo processo" acrescenta a linha do sistema e mantém a escrita à mão.
    const comNovo = aplicarCabecalho(novo, "SES", { ...lerCabecalho(novo, "SES"), destino: "novo" });
    expect(comNovo).toBe("Área destinatária: SES — COFIN\nProcesso no órgão: novo processo\n\nProcesso no órgão: 2026/42\n\nCorpo");
    // Tirar a área não leva a linha escrita à mão junto.
    expect(aplicarCabecalho(texto, "SES", { ...lido, area: "" })).toBe("Processo no órgão: 2026/42\n\nCorpo");
  });
});
