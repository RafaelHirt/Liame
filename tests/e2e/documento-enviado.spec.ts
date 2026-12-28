import { expect, type Page, test } from "@playwright/test";
import JSZip from "jszip";
import { Client } from "pg";

// S2 da auditoria do PR #35: o fluxo inteiro do editor até o documento enviado. Começa de um .docx
// FICTÍCIO montado aqui mesmo (nenhum arquivo real), acrescenta numeração em níveis, quebra de linha,
// negrito e tabela, preenche Para e Assunto (com 200 caracteres: o assunto inteiro fica guardado),
// assina com a senha e envia. O documento enviado mantém a formatação, o assunto e o destinatário,
// e não tem mais como ser editado.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const ROBERTO = "60000000-0000-4000-8000-000000000004"; // HMTJ/HEAL/GEFIN
const GEMOD = "30000000-0000-4000-8000-000000000004"; // HMTJ/HEAL/GEMOD

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

/** .docx mínimo e fictício: um parágrafo com negrito e outro simples. */
async function docxFicticio(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Considerando</w:t></w:r><w:r><w:t xml:space="preserve"> o pedido fictício do Word.</w:t></w:r></w:p>
    <w:p><w:r><w:t>Segundo parágrafo vindo do Word.</w:t></w:r></w:p>
  </w:body>
</w:document>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

test("do .docx ao documento enviado: numeração em níveis, quebra de linha, negrito, tabela, assunto inteiro, destinatário e sem edição depois", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const sufixo = Date.now().toString(36);
  await entrar(page, "roberto@hmtj.liame.test");
  const assuntoProcesso = `Fluxo completo do editor ${sufixo}`;
  await page.goto(`/processos/novo?como=${ROBERTO}`);
  await page.locator('input[name="assunto"]').filter({ visible: true }).fill(assuntoProcesso);
  await page.getByRole("button", { name: "Iniciar processo" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: assuntoProcesso })).toBeVisible();
  const processo = new URL(page.url()).pathname.split("/").pop()!;

  // Incluir documento a partir do .docx fictício.
  await page.getByTestId("incluir-documento").filter({ visible: true }).click();
  const escolha = page.getByRole("dialog", { name: "Incluir documento" });
  await escolha.getByRole("radio", { name: /^Despacho/ }).check();
  await escolha.locator('input[type="file"]').setInputFiles({
    name: "despacho-ficticio.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: await docxFicticio(),
  });
  await escolha.getByRole("button", { name: "Abrir editor" }).click();
  const editor = page.getByTestId("editor-minuta");
  const texto = editor.getByRole("textbox", { name: "Texto: Despacho" });
  await expect(texto.locator("strong").filter({ hasText: "Considerando" })).toBeVisible();
  await expect(texto).toContainText("Segundo parágrafo vindo do Word.");

  // Numeração em níveis (1. e 1.1.) com quebra de linha dentro do item.
  await texto.click();
  await page.keyboard.press("Control+End");
  await texto.press("Enter");
  await editor.getByRole("button", { name: "1.", exact: true }).click();
  await page.keyboard.type("Item principal");
  await texto.press("Enter");
  await texto.press("Tab");
  await page.keyboard.type("Subitem primeira linha");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("subitem segunda linha");
  await expect(texto.locator("ol ol li")).toHaveCount(1);
  await expect(texto.locator("ol ol li br")).toHaveCount(1);
  // Parágrafo sem número com negrito pelo teclado.
  await texto.press("Enter");
  await editor.getByRole("button", { name: "Sem número" }).click();
  await page.keyboard.press("Control+b");
  await page.keyboard.type("Texto em negrito");
  await page.keyboard.press("Control+b");
  await page.keyboard.type(" e normal.");
  await expect(texto.locator("strong").filter({ hasText: "Texto em negrito" })).toBeVisible();
  // Tabela 2 x 3.
  await texto.press("Enter");
  await editor.getByRole("button", { name: "Tabela" }).click();
  const pergunta = page.getByRole("dialog", { name: "Inserir tabela" });
  await pergunta.getByLabel("Linhas").fill("2");
  await pergunta.getByLabel("Colunas").fill("3");
  await pergunta.getByRole("button", { name: "Inserir" }).click();
  // Espera a tabela e o foco voltarem ao editor antes de digitar (no CI o foco demora a voltar).
  await expect(pergunta).toBeHidden();
  const celula = texto.locator("table tr").first().locator("td, th").first();
  await celula.click();
  await page.keyboard.type("Célula fictícia");
  await expect(celula).toContainText("Célula fictícia");
  await expect(texto.locator("table tr")).toHaveCount(2);

  // Para e Assunto com 200 caracteres (o limite): o assunto inteiro é guardado e enviado (S3).
  await editor.getByLabel("Para").selectOption({ label: "HMTJ/HEAL/GEMOD" });
  const assunto = `Assunto completo ${sufixo} `.padEnd(200, "x");
  expect(assunto).toHaveLength(200);
  await editor.getByLabel("Assunto").fill(assunto);
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo às", { timeout: 10_000 });

  // Assina com a senha (uma vez) e envia.
  await editor.getByRole("button", { name: "Assinar" }).click();
  const quem = page.getByRole("dialog", { name: "Quem vai assinar?" });
  await quem.getByLabel("Sua senha", { exact: true }).fill(SENHA);
  await quem.getByRole("button", { name: "Assinar" }).click();
  await expect(editor.getByTestId("situacao-minuta")).toHaveText("Assinado");
  await expect(editor.getByRole("toolbar", { name: "Formatação" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Enviar" }).click();
  await expect(editor).toBeHidden();

  // O documento guardado: assunto inteiro e destinatário (a área do Para), sem minuta sobrando.
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  let doc: { id: string; titulo: string; assunto: string; destino: { tipo: string; areas: { id: string; caminho: string }[] } };
  try {
    doc = (await c.query("select id, titulo, assunto, destino from documento where processo_id = $1 and tipo = 'despacho'", [processo])).rows[0];
    expect((await c.query("select count(*)::int as n from rascunho where processo_id = $1", [processo])).rows[0].n).toBe(0);
  } finally {
    await c.end();
  }
  expect(doc.assunto).toBe(assunto);
  expect(doc.titulo.endsWith(assunto)).toBe(true);
  expect(doc.destino).toEqual({ tipo: "areas", areas: [{ id: GEMOD, caminho: "HMTJ/HEAL/GEMOD" }] });

  // Aberto no processo: formatação preservada, título com o assunto inteiro, nada para editar.
  await page.goto(`/processos/${processo}?como=${ROBERTO}&doc=${doc.id}`);
  const folha = page.locator("#folha-documento").filter({ visible: true });
  await expect(folha.getByRole("heading", { level: 2 })).toHaveText(doc.titulo);
  const lido = folha.getByTestId("texto-documento");
  await expect(lido.locator("strong").filter({ hasText: "Considerando" })).toBeVisible();
  await expect(lido.locator("strong").filter({ hasText: "Texto em negrito" })).toBeVisible();
  await expect(lido.locator("ol ol li")).toHaveCount(1);
  await expect(lido.locator("ol ol li br")).toHaveCount(1);
  await expect(lido.locator("table tr")).toHaveCount(2);
  await expect(lido).toContainText("Célula fictícia");
  await expect(page.getByTestId("editor-minuta")).toHaveCount(0);
  await expect(page.getByTestId("minuta")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Continuar editando|Abrir para enviar/ })).toHaveCount(0);
  // Destinatário: o processo foi para a área do Para.
  await page.goto(`/processos/${processo}?como=${ROBERTO}&doc=raiz`);
  await expect(page.getByTestId("raiz-processo").filter({ visible: true })).toContainText("HMTJ/HEAL/GEMOD");
});
