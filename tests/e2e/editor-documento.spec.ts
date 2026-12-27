import { expect, type Page, test } from "@playwright/test";

// Figma etapa 2 · Editor em tela inteira (precisa do Supabase local). Usa um processo novo da
// GEMOD (dados fictícios), para não mexer nos processos do seed.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const sufixo = Date.now() % 100000;

async function tela(page: Page, nome: string, inteira = true) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: inteira });
}

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("editor: escreve na folha com seção, numeração, alíneas e tabela; salva sem fechar; o despacho finalizado mantém a formatação", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "juliana@hmtj.liame.test");
  const assunto = `Editor de documentos (teste ${sufixo})`;
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício para o teste do editor.");
  await page.getByLabel("Prazo em dias").fill("10");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();

  await page.getByRole("button", { name: /^Elaborar despacho/ }).click();
  const form = page.getByRole("form", { name: "Elaborar despacho" });
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();

  const editor = page.getByRole("dialog", { name: "Editor: Despacho" });
  await expect(editor).toBeVisible();
  await expect(editor.getByTestId("folha")).toContainText("GEMOD");
  const texto = editor.getByRole("textbox", { name: "Texto: Despacho" });
  await texto.click();
  const barra = editor.getByRole("toolbar", { name: "Formatação" });

  await barra.getByRole("button", { name: "Seção", exact: true }).click();
  await page.keyboard.type("Análise do pedido");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Após conferência dos documentos fictícios, a área registra:");
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "1. Numeração" }).click();
  await page.keyboard.type("As planilhas estão completas.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Faltam dois anexos:");
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "Subitem →" }).click();
  await barra.getByRole("button", { name: "a) Alíneas" }).click();
  await page.keyboard.type("relatório de metas;");
  await page.keyboard.press("Enter");
  await page.keyboard.type("comprovante de envio.");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "Seção", exact: true }).click();
  await page.keyboard.type("Quadro de pendências");
  await page.keyboard.press("Enter");
  // Os comandos da tabela só aparecem dentro de uma célula.
  await expect(barra.getByRole("group", { name: "Tabela" })).toHaveCount(0);
  await barra.getByRole("button", { name: "Inserir tabela" }).click();
  await expect(barra.getByRole("group", { name: "Tabela" })).toBeVisible();
  await page.keyboard.type("Item");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Situação");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Prazo");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Anexo 1");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Pendente");
  await page.keyboard.press("Tab");
  await page.keyboard.type("5 dias");

  // Sumário com busca de seção.
  const sumario = editor.getByRole("complementary", { name: "Sumário e dados do documento" });
  await expect(sumario.getByRole("button", { name: "Análise do pedido" })).toBeVisible();
  await sumario.getByLabel("Buscar seção").fill("quadro");
  await expect(sumario.getByRole("button", { name: "Análise do pedido" })).toHaveCount(0);
  await expect(sumario.getByRole("button", { name: "Quadro de pendências" })).toBeVisible();
  await sumario.getByLabel("Buscar seção").fill("");
  await expect(editor.getByText("Mudanças sem salvar")).toBeVisible();
  await tela(page, "54-editor-na-folha", false);

  // Salvar grava a mesma minuta e o editor continua aberto.
  await editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(editor.getByRole("status")).toHaveText("Salvo.");
  await expect(editor).toBeVisible();
  await expect(editor.getByText("Mudanças sem salvar")).toHaveCount(0);

  await editor.getByRole("button", { name: "Prévia do documento" }).click();
  await expect(editor.getByRole("toolbar", { name: "Formatação" })).toHaveCount(0);
  await expect(editor.getByTestId("folha").locator("ol[data-formato='a'] li")).toHaveCount(2);
  await editor.getByRole("button", { name: "Focar no texto" }).click();
  await editor.getByLabel("Escala").selectOption("125");
  await tela(page, "55-editor-previa-foco", false);
  await editor.getByRole("button", { name: "Prévia do documento" }).click();

  // Fechar sem mudanças: não pergunta.
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  await expect(editor).toHaveCount(0);
  await expect(form.getByLabel("Texto do despacho")).toHaveValue(/1\. As planilhas estão completas\./);
  await expect(form.getByLabel("Texto do despacho")).toHaveValue(/a\) relatório de metas;/);

  // Reabrir traz a formatação salva; uma mudança sem salvar faz o × perguntar.
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
  await expect(editor.locator("table")).toBeVisible();
  await editor.getByRole("textbox", { name: "Texto: Despacho" }).press("End");
  await page.keyboard.type(" (revisar)");
  let perguntou = false;
  page.once("dialog", (d) => {
    perguntou = true;
    void d.dismiss();
  });
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  expect(perguntou).toBe(true);
  await expect(editor).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  await expect(editor).toHaveCount(0);

  // Finalizado, o despacho entra no processo com a formatação.
  await form.getByRole("button", { name: "Finalizar despacho" }).click();
  await expect(page.getByRole("status")).toHaveText("Despacho finalizado e incluído no processo.");
  await page.getByRole("link", { name: /Despacho/ }).first().click();
  const doc = page.getByTestId("texto-documento");
  await expect(doc.getByRole("heading", { name: "Análise do pedido" })).toBeVisible();
  await expect(doc.locator("ol[data-formato='a'] li")).toHaveCount(2);
  await expect(doc.locator("table td", { hasText: "Pendente" })).toBeVisible();
  await tela(page, "56-despacho-formatado");
});
