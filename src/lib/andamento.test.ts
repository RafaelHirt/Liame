import { describe, expect, it } from "vitest";
import { juntar, textoAndamento } from "./andamento";

describe("andamento", () => {
  it("junta listas em português", () => {
    expect(juntar([])).toBe("");
    expect(juntar(["A"])).toBe("A");
    expect(juntar(["A", "B", "C"])).toBe("A, B e C");
  });

  it.each([
    ["autuado", { orgao: "SES/GEMOD", prazo: "2026-12-29", prazo_tipo: "corridos", prazo_dias: 10 },
      "Processo autuado a partir do documento de SES/GEMOD. Prazo final 29/12/2026 (10 dias corridos)."],
    ["encaminhado", { providencias: ["HMTJ/HEAL/GEMOD"], conhecimento: ["HMTJ/HEAL/DIR", "HMTJ/HEAL/GAS"] },
      "Encaminhado para HMTJ/HEAL/GEMOD (providências) e para HMTJ/HEAL/DIR e HMTJ/HEAL/GAS (conhecimento)."],
    ["encaminhado", { providencias: ["HMTJ/HEAL/DIR"], conhecimento: [] }, "Encaminhado para HMTJ/HEAL/DIR (providências)."],
    ["tramitado", { destinos: ["HMTJ/HEAL/GEFIN", "HMTJ/HCRI/GEMOD"], manteve_aberto: true },
      "Tramitado para HMTJ/HEAL/GEFIN e HMTJ/HCRI/GEMOD, mantido aberto na área de origem."],
    ["despacho", { resumo: "Notas anexadas." }, "Despacho registrado: Notas anexadas."],
    ["ciencia", {}, "Ciência registrada."],
    ["devolvido_diretoria", { diretoria: "HMTJ/HEAL/DIR" },
      "Sem providências em aberto: devolvido para HMTJ/HEAL/DIR para resposta ao órgão."],
    ["respondido", { orgao: "SES/COFIN", no_prazo: true, atraso_dias: 0 },
      "Resposta registrada para SES/COFIN. Processo concluído dentro do prazo."],
    ["respondido", { orgao: "SES/COFIN", no_prazo: false, atraso_dias: 1 },
      "Resposta registrada para SES/COFIN. Processo concluído com atraso de 1 dia."],
    ["redistribuido", { origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/DIRG" },
      "Redistribuído de HMTJ/HEAL/DIR para HMTJ/HEAL/DIRG (reorganização da estrutura)."],
  ] as const)("%s", (acao, detalhe, esperado) => {
    expect(textoAndamento(acao, detalhe)).toBe(esperado);
  });
});
