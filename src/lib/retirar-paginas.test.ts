import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { analisarConteudo, retirarPaginasComDados } from "./retirar-paginas";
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

// ------------------------------------------------------------------------------------------------
// Reauditoria do PR #14 (bb863c6): recursos aninhados, texto em hexadecimal e nomes com "#xx".
// Montagem livre de objetos: `objs` são os corpos (1 = catálogo, 2 = páginas, já preenchidos).
function pdfLivre(objs: string[], paginas: number[]): Uint8Array {
  const todos = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${paginas.map((k) => `${k} 0 R`).join(" ")}] /Count ${paginas.length} >>`, ...objs];
  let s = "%PDF-1.4\n";
  const pos: number[] = [];
  todos.forEach((o, i) => {
    pos.push(s.length);
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = s.length;
  s += `xref\n0 ${todos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  s += `trailer\n<< /Size ${todos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(s, "latin1"));
}
const stream = (c: string, extra = "") => `<< ${extra}/Length ${c.length} >>\nstream\n${c}\nendstream`;
const hex = (t: string) => `<${Buffer.from(t, "latin1").toString("hex")}>`;
const FONTE = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

/** Página renderizada (pixels RGBA) com o pdf.js + canvas, para comparar antes e depois. */
async function pixels(bytes: Uint8Array, pagina: number): Promise<Buffer> {
  const { renderPageAsImage } = await import("unpdf");
  const png = await renderPageAsImage(bytes.slice(0), pagina, { canvasImport: () => import("@napi-rs/canvas"), scale: 1 });
  const { loadImage, createCanvas } = await import("@napi-rs/canvas");
  const img = await loadImage(Buffer.from(png as Uint8Array));
  const c = createCanvas(img.width, img.height);
  c.getContext("2d").drawImage(img, 0, 0);
  return Buffer.from(c.getContext("2d").getImageData(0, 0, img.width, img.height).data);
}

/** Quantos bytes de pixel mudaram na página renderizada (0 = idêntica). */
async function diferenca(a: Uint8Array, b: Uint8Array, pagina: number): Promise<number> {
  const [x, y] = [await pixels(a, pagina), await pixels(b, pagina)];
  if (x.length !== y.length) return Math.max(x.length, y.length);
  let n = 0;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) n++;
  return n;
}

describe("reauditoria do PR #14: reconstrução segura", () => {
  it("B1: formulário mantido que carrega, nos recursos, o formulário do protocolo (texto em hexadecimal) não leva o protocolo", async () => {
    // 3 fonte · 4 Fb protocolo (hex) · 5 Fa organograma (recursos incluem Fb, sem desenhar) · 6/7 conteúdo e página 1 · 8/9 página 2
    const protocolo = `BT /F1 11 Tf 40 700 Td ${hex("Protocolo de assinaturas - Fulano de Tal")} Tj 0 -15 Td ${hex("CPF 529.982.247-25 fulano@exemplo.test")} Tj ET`;
    const original = pdfLivre(
      [
        FONTE,
        stream(protocolo, "/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> "),
        stream("BT /F1 11 Tf 40 760 Td (Organograma ficticio - Diretoria Geral) Tj ET", "/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Fb 4 0 R >> >> "),
        stream("/Fa Do"),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /XObject << /Fa 5 0 R >> >> >>",
        stream("/Fb Do"),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 8 0 R /Resources << /XObject << /Fb 4 0 R >> >> >>",
      ],
      [7, 9],
    );
    const r = await retirarPaginasComDados(original);
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [{ pagina: 2 }] });
    if (!r.ok) return;
    const t = latin1(r.bytes);
    expect(t).not.toContain(Buffer.from("529.982.247-25", "latin1").toString("hex"));
    expect(t).not.toContain(Buffer.from("fulano", "latin1").toString("hex"));
    semVestigio(r.bytes);
    expect(t).toContain("Organograma ficticio");
    expect(await diferenca(r.bytes, original, 1)).toBe(0);
  });

  it("I1: imagem com nome codificado (/Im#201) continua na página mantida, que não fica em branco", async () => {
    const px = "\xff\x00\x00\x00\x00\xff".repeat(2); // 2x2 vermelho/azul
    const original = pdfLivre(
      [
        FONTE,
        stream(px, "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 "),
        stream("q 300 0 0 300 150 300 cm /Im#201 Do Q BT /F1 11 Tf 40 760 Td (Organograma ficticio) Tj ET"),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Im#201 4 0 R >> >> >>",
        stream(`BT /F1 11 Tf 40 760 Td (${ASSINATURAS[0]}) Tj 0 -15 Td (${ASSINATURAS[1]}) Tj ET`),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 7 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
      ],
      [6, 8],
    );
    const r = await retirarPaginasComDados(original);
    expect(r).toMatchObject({ ok: true, paginas: 1 });
    if (!r.ok) return;
    semVestigio(r.bytes);
    expect(await diferenca(r.bytes, original, 1)).toBe(0);
  });

  it("B1: fluxos comprimidos (Flate) com o protocolo em UTF-16 dentro de formulário aninhado também não vão junto", async () => {
    const utf16 = (t: string) => `<feff${[...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("")}>`;
    const z = (c: string) => Buffer.from(deflateSync(Buffer.from(c, "latin1"))).toString("latin1");
    const protocolo = z(`BT /F1 11 Tf 40 700 Td ${utf16("Protocolo de assinaturas - CPF 529.982.247-25 fulano@exemplo.test")} Tj ET`);
    const org = z("BT /F1 11 Tf 40 760 Td (Organograma ficticio - Diretoria Geral) Tj ET");
    const original = pdfLivre(
      [
        FONTE,
        stream(protocolo, "/Filter /FlateDecode /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> "),
        stream(org, "/Filter /FlateDecode /Type /XObject /Subtype /Form /BBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Fb 4 0 R >> >> "),
        stream("/Fa Do"),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /XObject << /Fa 5 0 R /Fb 4 0 R >> >> >>",
        stream(`BT /F1 11 Tf 40 760 Td (${ASSINATURAS[1]} - fim) Tj ET /Fb Do`),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 8 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Fb 4 0 R >> >> >>",
      ],
      [7, 9],
    );
    const r = await retirarPaginasComDados(original);
    expect(r).toMatchObject({ ok: true, paginas: 1 });
    if (!r.ok) return;
    expect(latin1(r.bytes)).not.toContain(protocolo); // o fluxo comprimido do protocolo não foi junto
    expect(await diferenca(r.bytes, original, 1)).toBe(0);
  });
  it("B1 (reauditoria em dd701f6): XMP de formulário e de imagem mantidos, com o e-mail em UTF-16, não vai junto", async () => {
    const xmp = (t: string) => `<?xpacket?><x:xmpmeta><dc:creator>${t}</dc:creator></x:xmpmeta>`;
    const be = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(xmp("fulano@exemplo.test"), "utf16le").swap16()]).toString("latin1");
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xmp("Fulano de Tal fulano@exemplo.test"), "utf16le")]).toString("latin1");
    const px = "\xff\x00\x00\x00\x00\xff".repeat(2);
    const original = pdfLivre(
      [
        FONTE,
        stream(be, "/Type /Metadata /Subtype /XML "),
        stream(le, "/Type /Metadata /Subtype /XML "),
        stream(px, "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Metadata 5 0 R "),
        stream("BT /F1 11 Tf 40 760 Td (Organograma ficticio - Diretoria Geral) Tj ET", "/Type /XObject /Subtype /Form /BBox [0 0 612 792] /Metadata 4 0 R /PieceInfo << /App << /Private (fulano@exemplo.test) >> >> /Resources << /Font << /F1 3 0 R >> >> "),
        stream("/Fa Do q 200 0 0 200 150 300 cm /Im1 Do Q"),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 8 0 R /Resources << /XObject << /Fa 7 0 R /Im1 6 0 R >> >> >>",
        stream(`BT /F1 11 Tf 40 760 Td (${ASSINATURAS[0]}) Tj 0 -15 Td (${ASSINATURAS[1]}) Tj 0 -15 Td (${ASSINATURAS[2]}) Tj ET`),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 10 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
      ],
      [9, 11],
    );
    const r = await retirarPaginasComDados(original);
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [{ pagina: 2 }] });
    if (!r.ok) return;
    const b = Buffer.from(r.bytes);
    for (const t of ["fulano@exemplo.test", "Fulano de Tal"]) {
      expect(b.includes(Buffer.from(t, "latin1"))).toBe(false);
      expect(b.includes(Buffer.from(t, "utf16le"))).toBe(false);
      expect(b.includes(Buffer.from(t, "utf16le").swap16())).toBe(false);
    }
    expect(latin1(r.bytes)).not.toContain("/Metadata");
    expect(await diferenca(r.bytes, original, 1)).toBe(0);
  });
  it("CRER (homologação): palavra da página retirada dentro de outra palavra na licença da fonte não é vazamento; palavra inteira continua sendo", async () => {
    const montar = (licenca: string) =>
      pdfLivre(
        [
          "<< /Type /Font /Subtype /TrueType /BaseFont /Fonte /FirstChar 32 /LastChar 126 /FontDescriptor 4 0 R >>",
          "<< /Type /FontDescriptor /FontName /Fonte /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent -100 /CapHeight 700 /StemV 80 /FontFile2 5 0 R >>",
          stream(`fonte ficticia - ${licenca}`),
          stream("BT /F1 11 Tf 40 760 Td (Organograma ficticio - Diretoria Geral) Tj ET"),
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
          stream("BT /F2 11 Tf 40 760 Td (Protocolo de assinaturas - Document) Tj 0 -15 Td (Fulano 529.982.247-25) Tj ET"),
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 8 0 R /Resources << /Font << /F2 ${10} 0 R >> >> >>`,
          FONTE,
        ],
        [7, 9],
      );
    const r = await retirarPaginasComDados(montar("and associated documentation files (the software)"));
    expect(r).toMatchObject({ ok: true, paginas: 1, retiradas: [{ pagina: 2, sinal: "CPF" }] });
    // A mesma palavra inteira num fluxo mantido ainda é tratada como possível vazamento.
    expect(await retirarPaginasComDados(montar("see the Document for details"))).toEqual({ ok: false, motivo: "retirada_incompleta", paginas: [2] });
  });

  it("I1 do PR #15: palavra inteira nas duas etapas (sobrenome dentro de outra palavra da página mantida)", async () => {
    // Página mantida com "Cargo equivalente"; assinaturas com o sobrenome "Valente".
    const montar = (recurso: string, mantida = "Cargo equivalente - Diretoria Geral") =>
      pdfLivre(
        [
          FONTE,
          // Texto só numa propriedade interna do recurso (não aparece na página).
          stream("0 0 10 10 re f", `/Type /XObject /Subtype /Form /BBox [0 0 10 10] /Rotulo (${recurso}) `),
          stream(`BT /F1 11 Tf 40 760 Td (${mantida}) Tj ET /Fx Do`),
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /Fx 4 0 R >> >> >>",
          stream("BT /F1 11 Tf 40 760 Td (Protocolo de assinaturas) Tj 0 -15 Td (Fulano Valente 529.982.247-25) Tj ET"),
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 7 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
        ],
        [6, 8],
      );
    // O sobrenome inteiro num recurso da página mantida: recusa.
    expect(await retirarPaginasComDados(montar("Assinado: Valente"))).toEqual({ ok: false, motivo: "retirada_incompleta", paginas: [2] });
    // Só dentro de outra palavra (como no texto visível): passa.
    expect(await retirarPaginasComDados(montar("Quadro equivalente"))).toMatchObject({ ok: true, paginas: 1, retiradas: [{ pagina: 2 }] });
    // Palavra inteira também na página mantida: não é exclusiva da retirada; passa.
    expect(await retirarPaginasComDados(montar("Assinado: Valente", "Cargo equivalente - Sala Valente"))).toMatchObject({ ok: true, paginas: 1 });
    // CPF só com dígitos, colado no meio de outra sequência: recusa.
    expect(await retirarPaginasComDados(montar("ref X52998224725Y"))).toEqual({ ok: false, motivo: "retirada_incompleta", paginas: [2] });
  });

});

describe("analisador de conteúdo", () => {
  const usos = (c: string) => analisarConteudo(new Uint8Array(Buffer.from(c, "latin1"))).usos;
  it("nomes com #xx, operadores certos e só os recursos usados", () => {
    const u = usos("/GS#201 gs /F#31 12 Tf (texto com /Falso Do dentro) Tj /CS0 cs /P0 scn /Im#201 Do /Span <</MCID 0>> BDC /Pr1 BDC EMC");
    expect([...u.XObject]).toEqual(["Im 1"]);
    expect([...u.Font]).toEqual(["F1"]);
    expect([...u.ExtGState]).toEqual(["GS 1"]);
    expect([...u.ColorSpace]).toEqual(["CS0"]);
    expect([...u.Pattern]).toEqual(["P0"]);
    expect([...u.Properties]).toEqual([]);
  });
  it("strings literais com parênteses e escapes, hexadecimais e imagem embutida pulada", () => {
    // No PDF: \\ é uma barra, \051 é ")"; a imagem embutida tem "EI" e "Do" no meio dos bytes.
    const r = analisarConteudo(new Uint8Array(Buffer.from(String.raw`BT (a (b) \\ c\051) Tj <4142 43> Tj ET BI /W 1 /H 1 /CS /Cs9 /BPC 8 ID .EI.Do EI Q /Fm1 Do`, "latin1")));
    expect(r.strings.map((x) => Buffer.from(x).toString("latin1"))).toEqual(["a (b) \\ c)", "ABC"]);
    expect([...r.usos.ColorSpace]).toEqual(["Cs9"]);
    expect([...r.usos.XObject]).toEqual(["Fm1"]);
  });
});
