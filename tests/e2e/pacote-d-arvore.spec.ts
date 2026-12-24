import { expect, type Page, test } from "@playwright/test";

// Pacote D, etapa 1: árvore do processo no estilo do SEI, invertida (último documento em cima, a
// raiz com o número do processo embaixo), e a raiz mostra em que áreas o processo está aberto.
// As pastas de 20 em romanos estão nos testes de unidade (src/lib/arvore.test.ts).
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("árvore invertida: último documento em cima e aberto; a raiz mostra as áreas com o processo", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  await page.locator("[data-nup] a").first().click();
  const arvore = page.getByRole("navigation", { name: "Árvore do processo" });
  await expect(arvore).toBeVisible();

  const itens = arvore.locator("li[data-doc-numero]");
  const total = await itens.count();
  expect(total).toBeGreaterThan(0);
  const numeros = await itens.evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-doc-numero"))));
  expect(numeros).toEqual([...numeros].sort((a, b) => b - a)); // do último para o primeiro
  expect(numeros[0]).toBe(total);
  // O documento aberto por padrão é o último, que está em cima.
  await expect(itens.first().getByRole("link")).toHaveAttribute("aria-current", "true");
  // O primeiro (o que abriu o processo) fica embaixo, logo acima da raiz.
  await expect(itens.last()).toHaveAttribute("data-doc-numero", "1");

  const nup = (await page.getByTestId("nup").textContent())!;
  const raiz = arvore.getByTestId("arvore-raiz");
  await expect(raiz).toContainText(nup);
  await raiz.click();
  await expect(raiz).toHaveAttribute("aria-current", "true");
  const painel = page.getByTestId("raiz-processo");
  await expect(painel).toContainText(/Processo aberto nas áreas:|Processo concluído\.|Processo sem área aberta\./);
  await expect(page.getByTestId("texto-documento")).toHaveCount(0);

  // Abrir o primeiro documento pela árvore.
  await itens.last().getByRole("link").click();
  await expect(itens.last().getByRole("link")).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("texto-documento")).toBeVisible();
  await page.screenshot({ path: "test-results/telas/90-processo-arvore.png", fullPage: true });
});
