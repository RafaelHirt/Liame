import { expect, type Page, test } from "@playwright/test";

// Pacote A do plano de melhorias da homologação: ver a senha (C1), máscara do CNPJ (C4), erro que
// não apaga o formulário (U15) e copiar o link do processo (U4). O segundo convite no mesmo
// navegador (C16) está na jornada de implantacao.spec.ts. Dados fictícios do seed local.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("C1 e U15: o olho mostra a senha, e a senha errada não apaga o que foi digitado", async ({ page }) => {
  await page.goto("/login");
  const senha = page.getByLabel("Senha");
  await page.getByLabel("E-mail").fill("juliana@hmtj.liame.test");
  await senha.fill("SenhaErradaFicticia1");
  await expect(senha).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Mostrar o que foi digitado" }).click();
  await expect(senha).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ocultar o que foi digitado" }).click();
  await expect(senha).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("E-mail")).toHaveValue("juliana@hmtj.liame.test");
  await expect(senha).toHaveValue("SenhaErradaFicticia1");
});

test("U15: em Iniciar processo, o erro do servidor mantém tudo o que foi digitado", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Nº do documento").fill("Ofício nº 9.001/2026");
  await page.getByLabel("Assunto").fill("Assunto fictício que não pode sumir");
  // Texto curto demais: o servidor recusa ("Cole o texto do documento recebido.").
  await page.getByLabel("Texto do documento").fill("curto");
  await page.getByLabel("Prazo em dias").fill("7");
  await page.getByRole("button", { name: "Iniciar processo" }).click();

  await expect(page.locator("form").getByRole("alert")).toContainText("Cole o texto do documento recebido.");
  await expect(page.getByLabel("Assunto")).toHaveValue("Assunto fictício que não pode sumir");
  await expect(page.getByLabel("Nº do documento")).toHaveValue("Ofício nº 9.001/2026");
  await expect(page.getByLabel("Órgão de origem").locator("option:checked")).toHaveText("SES/COFIN · Coordenação Financeira");
  await expect(page.getByLabel("Prazo em dias")).toHaveValue("7");
  await expect(page).toHaveURL(/\/processos\/novo/);
});

test("U4: copiar o link do processo copia o endereço sem a área de quem copiou", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  await page.locator("[data-nup] a").first().click();
  await expect(page.getByTestId("nup")).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop();
  await page.getByTestId("copiar-link").click();
  await expect(page.getByTestId("copiar-link")).toHaveText("Link copiado ✓");
  const copiado = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiado).toBe(`${new URL(page.url()).origin}/processos/${id}`);
});
