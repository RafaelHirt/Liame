import { describe, expect, it } from "vitest";
import { retirarPaginasComDados } from "./retirar-paginas";
import { analisarPdf } from "./verificacao-pdf";

// PDFs fictícios de verdade, sem compressão, para dar para procurar o texto nos bytes. O CPF
// 529.982.247-25 é o exemplo público de CPF válido.
//
// Cada página pode desenhar texto direto e/ou um formulário (XObject) com texto. Com
// `compartilhado`, todas as páginas usam UM dicionário de recursos com todos os formulários (como
// alguns geradores fazem): o formulário da página retirada não pode ir junto.
type Pagina = { linhas?: string[]; form?: string[]; imagem?: boolean };

function pdf(paginas: Pagina[], compartilhado = false): Uint8Array {
  const objetos: string[] = [];
  const novo = (o: string) => objetos.push(o);
  novo("<< /Type /Catalog /Pages 2 0 R >>");
  novo(""); // 2: Pages (preenchido no fim)
  novo("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"); // 3
  const texto = (linhas: string[]) => `BT /F1 11 Tf 40 760 Td ${linhas.map((l, i) => `${i ? "0 -15 Td " : ""}(${l}) Tj`).join(" ")} ET`;
  const fluxo = (c: string, extra = "") => `<< ${extra}/Length ${c.length} >>\nstream\n${c}\nendstream`;
  const forms = paginas.map((p) => {
    if (!p.form) return null;
    novo(fluxo(texto(p.form), "/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> "));
    return objetos.length;
  });
  const imagens = paginas.map((p) => {
    if (!p.imagem) return null;
    const px = "\x80\x40\x20".repeat(4); // 2x2 RGB
    novo(fluxo(px, "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 "));
    return objetos.length;
  });
  const recursos = (i: number) => {
    const xs = (compartilhado ? paginas.map((_, k) => k) : [i])
      .flatMap((k) => [forms[k] ? `/Fm${k} ${forms[k]} 0 R` : "", imagens[k] ? `/Im${k} ${imagens[k]} 0 R` : ""])
      .join(" ");
    return `<< /Font << /F1 3 0 R >> /XObject << ${xs} >> >>`;
  };
  const kids: number[] = [];
  paginas.forEach((p, i) => {
    const c = [p.linhas ? texto(p.linhas) : "", p.form ? `/Fm${i} Do` : "", p.imagem ? `q 300 0 0 300 150 200 cm /Im${i} Do Q` : ""].join("\n");
    novo(fluxo(c));
    const conteudo = objetos.length;
    novo(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${conteudo} 0 R /Resources ${recursos(i)} >>`);
    kids.push(objetos.length);
  });
  objetos[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let s = "%PDF-1.4\n";
  const pos: number[] = [];
  objetos.forEach((o, i) => {
    pos.push(s.length);
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = s.length;
  s += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  s += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info << /Author (Fulano de Tal) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(s, "latin1"));
}

const ORGANOGRAMA = ["Organograma (ficticio)", "Diretoria Geral", "Gerencia Administrativa", "Coordenacao de Compras"];
const ASSINATURAS = ["Protocolo de assinaturas (ficticio)", "Nome: Fulano de Tal - CPF/CNPJ: 529.982.247-25", "E-mail: fulano@exemplo.test"];
const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

/** Nada do que só a página retirada tinha pode estar nos bytes (B1 da auditoria do PR #14). */
function semVestigio(bytes: Uint8Array) {
  const t = latin1(bytes);
  for (const f of ["529.982.247-25", "52998224725", "fulano@exemplo", "Protocolo de assinaturas", "Fulano de Tal"]) expect(t).not.toContain(f);
}

describe("páginas com dados pessoais saem no navegador, num PDF novo", () => {
  it("B1: o protocolo de assinaturas some de verdade (bytes, objetos, metadados), não só da visualização", async () => {
    const r = await retirarPaginasComDados(pdf([{ linhas: ORGANOGRAMA }, { linhas: ORGANOGRAMA }, { linhas: ASSINATURAS }]));
    expect(r).toMatchObject({ ok: true, paginas: 2, paginasOriginais: 3, retiradas: [{ pagina: 3, sinal: "CPF" }] });
    if (!r.ok) return;
    semVestigio(r.bytes);
    expect(await analisarPdf(r.bytes)).toMatchObject({ paginas: 2, sinal: null, semTexto: false });
  });

  it("B1: recurso compartilhado entre páginas não leva junto o formulário com CPF da página retirada", async () => {
    const r = await retirarPaginasComDados(
      pdf([{ linhas: ["Organograma (ficticio)"], form: ["Diretoria Geral", "Gerencia Administrativa"] }, { form: ASSINATURAS }], true),
    );
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [{ pagina: 2 }] });
    if (!r.ok) return;
    semVestigio(r.bytes);
    // O formulário da página que ficou continua lá (o organograma não perde conteúdo).
    expect(latin1(r.bytes)).toContain("Gerencia Administrativa");
  });

  it("página em imagem que fica é preservada (mesma imagem, mesma ordem)", async () => {
    const r = await retirarPaginasComDados(
      pdf([{ linhas: ["Organograma parte 1 (ficticio)"] }, { linhas: ["Organograma parte 2 (ficticio)"], imagem: true }, { linhas: ASSINATURAS }]),
    );
    expect(r).toMatchObject({ ok: true, paginas: 2 });
    if (!r.ok) return;
    const t = latin1(r.bytes);
    expect(t).toContain("\x80\x40\x20".repeat(4));
    expect(t.indexOf("parte 1")).toBeLessThan(t.indexOf("parte 2"));
  });

  it("sem dados pessoais: o arquivo segue igual, byte a byte", async () => {
    const original = pdf([{ linhas: ORGANOGRAMA }]);
    const r = await retirarPaginasComDados(original);
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [] });
    if (r.ok) expect(r.bytes).toBe(original);
  });

  it("todas as páginas com dados: recusa (nada sobra para ler)", async () => {
    expect(await retirarPaginasComDados(pdf([{ linhas: ASSINATURAS }]))).toEqual({ ok: false, motivo: "sinal", sinal: "CPF" });
  });

  it("sinal que só aparece somando páginas (6 e-mails em 2 páginas): recusa como antes", async () => {
    const tres = (n: number) => [1, 2, 3].map((i) => `contato${n}${i}@exemplo.test`);
    expect(await retirarPaginasComDados(pdf([{ linhas: tres(1) }, { linhas: tres(2) }]))).toEqual({ ok: false, motivo: "sinal", sinal: "e-mails" });
  });

  it("I1: protocolo de assinaturas só com nome e um e-mail (sem CPF), ou com CPF mascarado, também sai", async () => {
    for (const assinatura of [
      ["Protocolo de assinaturas (ficticio)", "Assinado por Beltrano Souza", "beltrano@exemplo.test"],
      ["Documento assinado eletronicamente (ficticio)", "Signatario: Beltrano Souza - CPF ***.153.462-**"],
    ]) {
      const r = await retirarPaginasComDados(pdf([{ linhas: ORGANOGRAMA }, { linhas: assinatura }]));
      expect(r).toMatchObject({ ok: true, paginas: 1 });
      if (r.ok) expect(latin1(r.bytes)).not.toContain("Beltrano");
    }
  });

  it("I1: rodapé de assinatura sem identificador de pessoa não tira a página do organograma", async () => {
    const r = await retirarPaginasComDados(pdf([{ linhas: [...ORGANOGRAMA, "Documento assinado eletronicamente pela Diretoria Geral"] }]));
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [] });
  });

  it("I2: plano de cargos hospitalar legítimo fica inteiro", async () => {
    const cargos = [
      "Plano de cargos (ficticio)",
      "Coordenador de Seguranca do Paciente R$ 5.432,10",
      "Analista de Tecnologia da Informacao R$ 4.800,00",
      "Enfermeiro da Terapia Intensiva R$ 6.100,00",
      "Gerente de Pessoas e Desenvolvimento Humano R$ 9.500,00",
      "Tecnico de Enfermagem do Centro Cirurgico R$ 3.300,00",
    ];
    const r = await retirarPaginasComDados(pdf([{ linhas: cargos }, { linhas: cargos }]));
    expect(r).toMatchObject({ ok: true, paginas: 2, retiradas: [] });
  });

  it("I2: salário de pessoa identificada não some em silêncio: recusa com o número da página", async () => {
    const r = await retirarPaginasComDados(pdf([{ linhas: ORGANOGRAMA }, { linhas: ["Relacao (ficticia)", "Maria da Silva R$ 5.432,10"] }]));
    expect(r).toEqual({ ok: false, motivo: "sinal", sinal: "remuneração individual", pagina: 2 });
  });
});
