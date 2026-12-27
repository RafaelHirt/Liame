import { expect, type Page, test } from "@playwright/test";

// Documentos (docs/PLANO-documentos.md, P1–P4): Incluir documento → editor em tela cheia com Para
// e Assunto na folha, numeração 1. / 1.1., salvamento automático, assinatura com a senha, bloco de
// assinatura (o ofício precisa da diretoria), envio só assinado e despacho que encaminha. Dados
// fictícios do seed local.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const ROBERTO = "60000000-0000-4000-8000-000000000004"; // HMTJ/HEAL/GEFIN
const CARLOS = "60000000-0000-4000-8000-000000000002"; // diretoria do HEAL

async function entrar(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}
const tela = (page: Page, nome: string) => page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: false });

async function iniciar(page: Page, assunto: string) {
  await page.goto(`/processos/novo?como=${ROBERTO}`);
  await page.locator('input[name="assunto"]').filter({ visible: true }).fill(assunto);
  await page.getByRole("button", { name: "Iniciar processo" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  return new URL(page.url()).pathname.split("/").pop()!;
}

async function escrever(page: Page, tipo: "Ofício" | "Despacho") {
  await page.getByTestId("incluir-documento").filter({ visible: true }).click();
  const escolha = page.getByRole("dialog", { name: "Incluir documento" });
  await escolha.getByRole("radio", { name: new RegExp(`^${tipo}`) }).check();
  await escolha.getByRole("button", { name: "Abrir editor" }).click();
  const editor = page.getByTestId("editor-minuta");
  await expect(editor).toBeVisible();
  return editor;
}

test("ofício: folha no item 1, 1.1., Para do ente, bloco com a diretoria, envio só assinado", async ({ page }) => {
  test.setTimeout(120_000);
  const sufixo = Date.now().toString(36);
  await entrar(page, "roberto@hmtj.liame.test");
  const id = await iniciar(page, `Prestação de contas fictícia ${sufixo}`);

  const editor = await escrever(page, "Ofício");
  const texto = editor.getByRole("textbox", { name: "Texto: Ofício" });
  // Folha em branco já começa no item 1; Tab desce para 1.1.
  await texto.pressSequentially("Objeto da prestação");
  await texto.press("Enter");
  await texto.press("Tab");
  await texto.pressSequentially("Escopo fictício");
  await expect(texto.locator("ol ol li")).toHaveCount(1);
  await editor.getByLabel("Para").selectOption({ label: "COFIN · Coordenação de Finanças" });
  await editor.getByLabel("Assunto").fill(`Contas do trimestre ${sufixo}`);
  await expect(editor.getByTestId("rodape-folha")).toContainText("Processo nº");
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo às", { timeout: 10_000 });
  await tela(page, "documentos-1-editor-oficio");

  // Assinar: ofício ao ente pede a diretoria; Roberto põe Carlos no bloco.
  await editor.getByRole("button", { name: "Assinar" }).click();
  const quem = page.getByRole("dialog", { name: "Quem vai assinar?" });
  await tela(page, "documentos-2-quem-assina");
  await quem.getByRole("radio", { name: /Colocar no bloco/ }).check();
  await quem.getByLabel("Adicionar pessoa").selectOption({ label: "Carlos Mendes · HMTJ/HEAL/DIR" });
  await quem.getByRole("button", { name: "Colocar no bloco" }).click();
  await expect(editor).toBeHidden();
  const minuta = page.getByTestId("minuta").filter({ visible: true }).first();
  await expect(minuta).toContainText("Aguardando assinatura");

  // Carlos assina em "Para assinar", com a senha.
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto(`/assinaturas?como=${CARLOS}`);
  await page.getByTestId("para-assinar").filter({ visible: true }).getByRole("link", { name: new RegExp(`Contas do trimestre ${sufixo}`) }).click();
  await expect(page.getByText("Objeto da prestação").filter({ visible: true })).toBeVisible();
  await tela(page, "documentos-3-para-assinar");
  await page.getByRole("button", { name: "Assinar" }).filter({ visible: true }).click();
  await page.getByPlaceholder("Sua senha").filter({ visible: true }).fill("senha-errada-ficticia");
  await page.getByRole("button", { name: "Confirmar assinatura" }).filter({ visible: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Senha incorreta" }).filter({ visible: true })).toBeVisible();
  await page.getByPlaceholder("Sua senha").filter({ visible: true }).fill(SENHA);
  await page.getByRole("button", { name: "Confirmar assinatura" }).filter({ visible: true }).click();
  await expect(page.getByText("Você já assinou").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/Assinado por Carlos Mendes/).filter({ visible: true })).toBeVisible();

  // Roberto envia.
  await entrar(page, "roberto@hmtj.liame.test");
  await page.goto(`/processos/${id}?como=${ROBERTO}`);
  const assinado = page.getByTestId("minuta").filter({ visible: true }).first();
  await expect(assinado).toContainText("Assinado");
  await assinado.getByRole("button", { name: "Abrir para enviar" }).click();
  const aberto = page.getByTestId("editor-minuta");
  await expect(aberto.getByTestId("assinaturas")).toContainText("Assinado por Carlos Mendes");
  await tela(page, "documentos-4-assinado");
  await aberto.getByRole("button", { name: "Enviar" }).click();
  await expect(aberto).toBeHidden();
  await expect(page.getByTestId("aviso-documentos").filter({ visible: true })).toContainText("Documento enviado");
  await expect(page.getByRole("link", { name: /Ofício nº/ }).filter({ visible: true }).first()).toBeVisible();
  await tela(page, "documentos-5-enviado");
});

test("despacho: eu assino com a senha e o envio encaminha para a área do Para", async ({ page }) => {
  test.setTimeout(90_000);
  const sufixo = Date.now().toString(36);
  await entrar(page, "roberto@hmtj.liame.test");
  const id = await iniciar(page, `Pedido interno fictício ${sufixo}`);

  const editor = await escrever(page, "Despacho");
  await editor.getByRole("textbox", { name: "Texto: Despacho" }).pressSequentially("Encaminho para análise da área.");
  await editor.getByLabel("Para").selectOption({ label: "HMTJ/HEAL/GEMOD" });
  await editor.getByLabel("Assunto").fill(`Análise ${sufixo}`);
  await editor.getByRole("button", { name: "Assinar" }).click();
  const quem = page.getByRole("dialog", { name: "Quem vai assinar?" });
  await quem.getByLabel("Sua senha", { exact: true }).fill(SENHA);
  await quem.getByRole("button", { name: "Assinar" }).click();
  await expect(editor.getByTestId("situacao-minuta")).toHaveText("Assinado");
  // Assinado não se edita sem cancelar a assinatura.
  await expect(editor.getByRole("toolbar", { name: "Formatação" })).toHaveCount(0);
  await editor.getByRole("button", { name: "Enviar" }).click();
  await expect(editor).toBeHidden();
  await page.goto(`/processos/${id}?como=${ROBERTO}&doc=raiz`);
  await expect(page.getByTestId("raiz-processo").filter({ visible: true })).toContainText("HMTJ/HEAL/GEMOD");
  // Encaminhar fecha na minha caixa (não marcou "manter aberto").
  await expect(page.getByTestId("raiz-processo").filter({ visible: true })).not.toContainText("HMTJ/HEAL/GEFIN");
});
