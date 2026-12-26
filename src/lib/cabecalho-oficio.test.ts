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
});
