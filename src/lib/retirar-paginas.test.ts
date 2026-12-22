import { describe, expect, it } from "vitest";
import { nomeSemPaginas, retirarPaginasComDados } from "./retirar-paginas";
import { analisarPdf } from "./verificacao-pdf";

// PDFs fictícios de verdade (o CPF 529.982.247-25 é o exemplo público de CPF válido).
function pdf(paginas: string[][]): Uint8Array {
  const conteudos = paginas.map((linhas) => `BT /F1 12 Tf 50 750 Td ${linhas.map((l, i) => `${i ? "0 -16 Td " : ""}(${l}) Tj`).join(" ")} ET`);
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${paginas.map((_, i) => `${4 + 2 * i} 0 R`).join(" ")}] /Count ${paginas.length} >>`,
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

const ORGANOGRAMA = ["Organograma (ficticio)", "Diretoria Geral", "Gerencia Administrativa", "Coordenacao de Compras"];
const ASSINATURAS = ["Protocolo de assinaturas (ficticio)", "Nome: Fulano de Tal - CPF/CNPJ: 529.982.247-25", "E-mail: fulano@exemplo.test"];

describe("páginas com dados pessoais saem no navegador", () => {
  it("protocolo de assinaturas com CPF na última página: só ela sai, o resto segue limpo", async () => {
    const r = await retirarPaginasComDados(pdf([ORGANOGRAMA, ORGANOGRAMA, ASSINATURAS]));
    expect(r).toMatchObject({ ok: true, paginas: 2, retiradas: [{ pagina: 3, sinal: "CPF" }] });
    if (!r.ok) return;
    // O que sobra passa pela mesma verificação do servidor sem sinal.
    expect(await analisarPdf(r.bytes)).toMatchObject({ paginas: 2, sinal: null, semTexto: false });
    expect(nomeSemPaginas("015 - Organograma.pdf", r.retiradas)).toBe("015 - Organograma (sem pág. 3).pdf");
  });

  it("sem dados pessoais: o arquivo segue igual, byte a byte", async () => {
    const original = pdf([ORGANOGRAMA]);
    const r = await retirarPaginasComDados(original);
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [] });
    if (r.ok) expect(r.bytes).toBe(original);
  });

  it("todas as páginas com dados: recusa (nada sobra para ler)", async () => {
    expect(await retirarPaginasComDados(pdf([ASSINATURAS]))).toEqual({ ok: false, sinal: "CPF" });
  });

  it("sinal que só aparece somando páginas (6 e-mails em 2 páginas): recusa como antes", async () => {
    const tres = (n: number) => [1, 2, 3].map((i) => `contato${n}${i}@exemplo.test`);
    expect(await retirarPaginasComDados(pdf([tres(1), tres(2)]))).toEqual({ ok: false, sinal: "e-mails" });
  });
});
