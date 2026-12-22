import { describe, expect, it } from "vitest";
import { analisarPdf } from "./verificacao-pdf";

// B1 e I1 da reauditoria do PR #13: PDFs fictícios de verdade, lidos pelo mesmo extrator do
// servidor (unpdf). Página "digitalizada" = página só com desenho (sem texto), como uma imagem.

type Pagina = { linhas: string[] } | { umaLinha: string[] } | "digitalizada";

function pdf(paginas: Pagina[]): Uint8Array {
  const conteudos = paginas.map((p) => {
    if (p === "digitalizada") return "0.5 g 60 300 480 400 re f"; // só um retângulo cinza
    if ("linhas" in p) return `BT /F1 12 Tf 50 750 Td ${p.linhas.map((l, i) => `${i ? "0 -16 Td " : ""}(${l}) Tj`).join(" ")} ET`;
    // Tudo na mesma linha (como certas tabelas saem do extrator).
    return `BT /F1 9 Tf 20 750 Td ${p.umaLinha.map((l) => `(${l} ) Tj`).join(" ")} ET`;
  });
  const n = paginas.length;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${paginas.map((_, i) => `${4 + 2 * i} 0 R`).join(" ")}] /Count ${n} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...conteudos.flatMap((c, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${c.length} >>\nstream\n${c}\nendstream`,
    ]),
  ];
  let s = "%PDF-1.4\n";
  const pos: number[] = [];
  objetos.forEach((o, i) => {
    pos.push(s.length);
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = s.length;
  s += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  s += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(s, "latin1"));
}

const INSTITUCIONAL = ["Apresentacao institucional (ficticia)", "Diretoria Geral", "Gerencia Administrativa", "Coordenacao de Compras"];

describe("análise do PDF no servidor", () => {
  it("B1: PDF misto (uma página com texto, outra digitalizada) conta como sem texto", async () => {
    const r = await analisarPdf(pdf([{ linhas: [...INSTITUCIONAL, "Texto suficiente para compensar a media de caracteres por pagina."] }, "digitalizada", "digitalizada"]));
    expect(r).toMatchObject({ paginas: 3, paginasSemTexto: 2, semTexto: true });
  });

  it("PDF só com texto: verificável; totalmente digitalizado: sem texto", async () => {
    expect(await analisarPdf(pdf([{ linhas: INSTITUCIONAL }, { linhas: INSTITUCIONAL }]))).toEqual({ paginas: 2, paginasSemTexto: 0, semTexto: false, sinal: null });
    expect((await analisarPdf(pdf(["digitalizada"]))).semTexto).toBe(true);
  });

  it("I1: uma ou duas remunerações individuais barram, em linhas separadas, na mesma linha ou em maiúsculas", async () => {
    expect((await analisarPdf(pdf([{ linhas: [...INSTITUCIONAL, "Maria da Silva - R$ 5.432,10"] }]))).sinal).toBe("remuneração individual");
    expect((await analisarPdf(pdf([{ linhas: ["Relacao (ficticia)", "Joao Pereira - R$ 4.100,00"] }]))).sinal).toBe("remuneração individual");
    expect((await analisarPdf(pdf([{ umaLinha: ["Equipe (ficticia)", "Maria da Silva", "R$ 5.432,10", "Joao Pereira", "R$ 4.100,00"] }]))).sinal).toBe(
      "remuneração individual",
    );
    expect((await analisarPdf(pdf([{ linhas: ["RELACAO (FICTICIA)", "ANA PAULA COSTA   3.900,00"] }]))).sinal).toBe("remuneração individual");
  });

  it("I1 da conferência final: cargo antes do nome não esconde a remuneração individual", async () => {
    expect((await analisarPdf(pdf([{ linhas: ["Relacao (ficticia)", "Gerente Administrativo Maria da Silva R$ 5.432,10"] }]))).sinal).toBe("remuneração individual");
    expect((await analisarPdf(pdf([{ linhas: ["Relacao (ficticia)", "Enfermeira Ana Paula Costa R$ 3.900,00"] }]))).sinal).toBe("remuneração individual");
    expect((await analisarPdf(pdf([{ umaLinha: ["EQUIPE (FICTICIA)", "TECNICO DE ENFERMAGEM", "JOAO PEREIRA", "R$ 3.200,00"] }]))).sinal).toBe("remuneração individual");
  });

  it("salário por cargo (plano de cargos) passa, em linhas ou numa linha só", async () => {
    const cargos = ["Gerente Administrativo R$ 9.000,00", "Enfermeiro Supervisor R$ 6.500,00", "Tecnico de Enfermagem R$ 3.200,00", "Copeiro Hospitalar R$ 1.900,00", "Nivel I 2.000,00", "Tecnico de Enfermagem Plantao Noturno R$ 3.400,00", "Coordenador de Unidade Assistencial R$ 8.100,00"];
    expect((await analisarPdf(pdf([{ linhas: ["Plano de cargos (ficticio)", ...cargos] }]))).sinal).toBeNull();
    expect((await analisarPdf(pdf([{ umaLinha: ["PLANO DE CARGOS (FICTICIO)", "GERENTE ADMINISTRATIVO", "R$ 9.000,00", "ENFERMEIRO SUPERVISOR", "R$ 6.500,00"] }]))).sinal).toBeNull();
  });
});
