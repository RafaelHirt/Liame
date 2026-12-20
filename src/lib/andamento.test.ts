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
    ["tramitado", { destinos: ["HMTJ/HEAL/GEFIN"], manteve_aberto: false, retorno: "2026-12-29", devolvido_para: [] },
      "Tramitado para HMTJ/HEAL/GEFIN. Retorno programado até 29/12/2026."],
    ["tramitado", { destinos: ["HMTJ/HEAL/DIR"], manteve_aberto: false, retorno: null, devolvido_para: ["HMTJ/HEAL/DIR"] },
      "Tramitado para HMTJ/HEAL/DIR. Retorno devolvido para HMTJ/HEAL/DIR."],
    ["recebido", {}, "Processo recebido na área."],
    ["atribuido", { para: "Juliana Prado" }, "Atribuído a Juliana Prado."],
    ["atribuido", { para: null }, "Atribuição removida."],
    ["reaberto", {}, "Processo reaberto na área."],
    ["retorno_prorrogado", { destino: "HMTJ/HEAL/GEFIN", de: "2026-12-20", para: "2026-12-29" },
      "Retorno programado de HMTJ/HEAL/GEFIN prorrogado de 20/12/2026 para 29/12/2026."],
    ["retorno_cancelado", { destino: "HMTJ/HEAL/GEFIN", data: "2026-12-20" }, "Retorno programado de HMTJ/HEAL/GEFIN cancelado."],
    ["rascunho_excluido", { tipo: "despacho" }, "Minuta de despacho excluída."],
    ["rascunho_excluido", { tipo: "oficio_resposta" }, "Minuta de ofício de resposta excluída."],
    ["atribuido", { para: null, de: "Juliana Costa", area: "HMTJ/HEAL/GEMOD", motivo: "perfil_inativo" },
      "Atribuição de Juliana Costa removida: o perfil na área foi desativado ou transferido."],
    ["retorno_cancelado", { destino: "HMTJ/HCRI/GEMOD", origem: "HMTJ/HCRI/DIR", data: "2026-12-18", motivo: "redistribuicao", de: "HMTJ/HCRI/GEMOD", para: "HMTJ/HCRI/DIR" },
      "Retorno programado de HMTJ/HCRI/GEMOD para HMTJ/HCRI/DIR (até 18/12/2026) cancelado na reorganização da estrutura (HMTJ/HCRI/GEMOD redistribuída para HMTJ/HCRI/DIR)."],
    ["retorno_cancelado", { destino: "HMTJ/HEAL/GEMOD", origem: "HMTJ/HEAL/DIR", data: "2026-12-24", motivo: "redistribuicao_ciclo", de: "HMTJ/HEAL/DIR", para: "HMTJ/HEAL/GEFIN" },
      "Retorno programado de HMTJ/HEAL/GEMOD para HMTJ/HEAL/DIR (até 24/12/2026) cancelado na reorganização da estrutura, para não criar retorno circular (HMTJ/HEAL/DIR redistribuída para HMTJ/HEAL/GEFIN)."],
    ["retorno_redistribuido", { papel: "destino", de: "HMTJ/HEAL/GEFIN", para: "HMTJ/HEAL/GEPES", outra: "HMTJ/HEAL/DIR", data: "2026-12-20" },
      "Retorno programado até 20/12/2026 devido por HMTJ/HEAL/GEFIN passou para HMTJ/HEAL/GEPES (reorganização da estrutura)."],
    ["conclusao_excepcional", { documento_id: "x", providencias: ["HMTJ/HEAL/GEFIN"], retornos: [{ origem: "A", destino: "B", data: "2026-12-20" }] },
      "Conclusão excepcional pela diretoria, com justificativa nos autos. Pendências encerradas: providências abertas em HMTJ/HEAL/GEFIN e 1 retorno programado pendente."],
    ["despacho", { documento_id: "x" }, "Despacho registrado."],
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

  it("relacionar e desfazer citam o NUP do outro processo", () => {
    expect(textoAndamento("relacionado", { nup: "LIA-2026.000431" })).toBe("Relacionado ao processo LIA-2026.000431.");
    expect(textoAndamento("relacionamento_desfeito", { nup: "LIA-2026.000431" })).toBe("Desfeito o vínculo com o processo LIA-2026.000431.");
  });
});
