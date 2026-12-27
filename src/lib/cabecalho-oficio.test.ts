import { describe, expect, it } from "vitest";
import { juntarCabecalho, lerCabecalho, linhasCabecalho, mudarCampo, separarCabecalho } from "./cabecalho-oficio";

const TEXTO = "Senhor(a),\n\nEncaminhamos a resposta fictícia.";
const VAZIO = { area: "", destino: "" as const, numero: "" };

describe("cabeçalho do ofício ao ente", () => {
  it("monta as linhas do formato do sistema", () => {
    expect(linhasCabecalho("SES", { area: "  COFIN ", destino: "", numero: "" })).toEqual(["Área destinatária: SES — COFIN"]);
    expect(linhasCabecalho("SES", { area: "", destino: "novo", numero: "" })).toEqual(["Processo no órgão: novo processo"]);
    expect(linhasCabecalho("SES", { area: "", destino: "existente", numero: "2026.0042" })).toEqual([
      "Processo no órgão: incluir no processo nº 2026.0042",
    ]);
    expect(linhasCabecalho("SES", { area: "", destino: "existente", numero: " " })).toEqual([]);
  });

  it("preencher, trocar e limpar os campos mexe só no topo; o corpo nunca muda", () => {
    const um = mudarCampo(TEXTO, "SES", "area", { ...VAZIO, area: "COFIN" });
    expect(um).toBe(`Área destinatária: SES — COFIN\n\n${TEXTO}`);
    const dois = mudarCampo(um, "SES", "processo", { area: "COFIN", destino: "novo", numero: "" });
    expect(dois).toBe(`Área destinatária: SES — COFIN\nProcesso no órgão: novo processo\n\n${TEXTO}`);
    const tres = mudarCampo(dois, "SES", "processo", { area: "COFIN", destino: "existente", numero: "77" });
    expect(tres).toBe(`Área destinatária: SES — COFIN\nProcesso no órgão: incluir no processo nº 77\n\n${TEXTO}`);
    const semArea = mudarCampo(tres, "SES", "area", { ...lerCabecalho(tres, "SES"), area: "" });
    expect(mudarCampo(semArea, "SES", "processo", VAZIO)).toBe(TEXTO);
  });

  it("I1: minuta reaberta lê o cabeçalho; mudar só o número mantém a área", () => {
    const salvo = `Área destinatária: SES — COFIN\nProcesso no órgão: incluir no processo nº 42\n\n${TEXTO}`;
    const lido = lerCabecalho(salvo, "SES");
    expect(lido).toEqual({ area: "COFIN", destino: "existente", numero: "42" });
    expect(mudarCampo(salvo, "SES", "processo", { ...lido, numero: "43" })).toBe(salvo.replace("nº 42", "nº 43"));
    expect(lerCabecalho(TEXTO, "SES")).toEqual(VAZIO);
    // Só o topo conta: uma linha parecida no meio do texto não é cabeçalho.
    expect(lerCabecalho(`Senhor(a),\nProcesso no órgão: novo processo`, "SES").destino).toBe("");
  });

  it("número escrito à mão em outro formato fica como está ao mudar a área ou o processo", () => {
    const texto = "Área destinatária: SES — JUR\nProcesso no órgão: 2026/42\n\nCorpo";
    const lido = lerCabecalho(texto, "SES");
    expect(lido).toEqual({ area: "JUR", destino: "", numero: "" });
    expect(mudarCampo(texto, "SES", "area", { ...lido, area: "COFIN" })).toBe("Área destinatária: SES — COFIN\nProcesso no órgão: 2026/42\n\nCorpo");
    expect(mudarCampo(texto, "SES", "processo", { ...lido, destino: "novo" })).toBe(
      "Área destinatária: SES — JUR\nProcesso no órgão: novo processo\nProcesso no órgão: 2026/42\n\nCorpo",
    );
    expect(mudarCampo(texto, "SES", "area", { ...lido, area: "" })).toBe("Processo no órgão: 2026/42\n\nCorpo");
  });

  it("conferência do PR #28 (I1): área escrita à mão em outro formato não perde a sigla ao mudar o número", () => {
    const texto = "Área destinatária: COFIN — Coordenação Financeira\nProcesso no órgão: incluir no processo nº 42\n\nCorpo";
    const lido = lerCabecalho(texto, "SES");
    expect(lido.area).toBe("COFIN — Coordenação Financeira");
    expect(mudarCampo(texto, "SES", "processo", { ...lido, numero: "43" })).toBe(
      "Área destinatária: COFIN — Coordenação Financeira\nProcesso no órgão: incluir no processo nº 43\n\nCorpo",
    );
  });

  it("conferência do PR #28 (I2): linhas repetidas ficam; só a do campo mudado é trocada", () => {
    const processos = "Processo no órgão: incluir no processo nº 42\nProcesso no órgão: incluir no processo nº 43\n\nCorpo";
    expect(mudarCampo(processos, "SES", "area", { ...lerCabecalho(processos, "SES"), area: "COFIN" })).toBe(
      `Área destinatária: SES — COFIN\n${processos}`,
    );
    expect(lerCabecalho(processos, "SES").numero).toBe("42");
    const areas = "Área destinatária: SES — COFIN\nÁrea destinatária: SES — JUR\n\nCorpo";
    expect(mudarCampo(areas, "SES", "processo", { ...lerCabecalho(areas, "SES"), destino: "existente", numero: "9" })).toBe(
      "Área destinatária: SES — COFIN\nProcesso no órgão: incluir no processo nº 9\nÁrea destinatária: SES — JUR\n\nCorpo",
    );
    expect(mudarCampo(areas, "SES", "area", { ...lerCabecalho(areas, "SES"), area: "SUPLAN" })).toBe(
      "Área destinatária: SES — SUPLAN\nÁrea destinatária: SES — JUR\n\nCorpo",
    );
  });

  it("modelo troca só o corpo: o topo atual fica literalmente igual", () => {
    const atual = "Área destinatária: COFIN — Coordenação\nProcesso no órgão: 2026/42\n\nTexto antigo";
    expect(juntarCabecalho(separarCabecalho(atual).linhas, separarCabecalho("Corpo do modelo").corpo)).toBe(
      "Área destinatária: COFIN — Coordenação\nProcesso no órgão: 2026/42\n\nCorpo do modelo",
    );
    expect(separarCabecalho("Área destinatária: SES — X\n\n").corpo).toBe("");
  });

  it("conferência do PR #28 (S1): limpar e escrever de novo a área não toma o lugar da outra linha de área", () => {
    const texto = "Área destinatária: SES — JUR\nÁrea destinatária: SES — COFIN\n\nCorpo";
    const antes = lerCabecalho(texto, "SES");
    const limpo = mudarCampo(texto, "SES", "area", { ...antes, area: "" }, antes);
    expect(limpo).toBe("Área destinatária: SES — COFIN\n\nCorpo");
    // O campo mostra vazio (a pessoa acabou de apagar); digitar acrescenta uma linha nova.
    const mostrado = { ...antes, area: "" };
    const f = mudarCampo(limpo, "SES", "area", { ...mostrado, area: "F" }, mostrado);
    expect(f).toBe("Área destinatária: SES — F\nÁrea destinatária: SES — COFIN\n\nCorpo");
    const fin = mudarCampo(f, "SES", "area", { ...mostrado, area: "FIN" }, { ...mostrado, area: "F" });
    expect(fin).toBe("Área destinatária: SES — FIN\nÁrea destinatária: SES — COFIN\n\nCorpo");
  });

  it("conferência do PR #28 (I1): o corpo separado uma vez não é lido de novo como cabeçalho", () => {
    const atual = "Área destinatária: SES — COFIN\n\nProcesso no órgão: 2026/42\n\nCorpo";
    const { linhas, corpo } = separarCabecalho(atual);
    expect(linhas).toEqual(["Área destinatária: SES — COFIN"]);
    expect(corpo).toBe("Processo no órgão: 2026/42\n\nCorpo");
    expect(juntarCabecalho(linhas, `${corpo}Modelo`)).toBe(`${atual}Modelo`);
  });

  it("conferência do PR #28 (I1): processos repetidos antes da área; apagar o 42 e digitar 50 mantém o 43", () => {
    const texto =
      "Processo no órgão: incluir no processo nº 42\nProcesso no órgão: incluir no processo nº 43\nÁrea destinatária: SES — JUR\n\nCorpo";
    let mostrado = lerCabecalho(texto, "SES");
    expect(mostrado).toEqual({ area: "JUR", destino: "existente", numero: "42" });
    let atual = texto;
    // Apaga caractere por caractere e digita de novo, como no campo.
    for (const numero of ["4", "", "5", "50"]) {
      const novo = { ...mostrado, numero, destino: "existente" as const };
      atual = mudarCampo(atual, "SES", "processo", novo, mostrado);
      mostrado = novo;
    }
    expect(atual).toBe(
      "Processo no órgão: incluir no processo nº 50\nProcesso no órgão: incluir no processo nº 43\nÁrea destinatária: SES — JUR\n\nCorpo",
    );
  });

  it("corpo colado no topo (sem linha em branco) continua colado ao trocar um campo (conferência do PR #33, I1)", () => {
    const c = { area: "JUR", destino: "existente" as const, numero: "43" };
    expect(mudarCampo("Área destinatária: SES — JUR\nProcesso no órgão: incluir no processo nº 42\nCorpo", "SES", "processo", c, { ...c, numero: "42" })).toBe(
      "Área destinatária: SES — JUR\nProcesso no órgão: incluir no processo nº 43\nCorpo",
    );
    // Sem topo antes: a primeira linha entra com a linha em branco, como sempre.
    expect(mudarCampo("Corpo", "SES", "processo", c, { area: "", destino: "", numero: "" })).toBe("Processo no órgão: incluir no processo nº 43\n\nCorpo");
  });
});

