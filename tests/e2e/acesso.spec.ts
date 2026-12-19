import { expect, test } from "@playwright/test";

test("rota interna sem sessão leva ao login, guardando o destino", async ({ page }) => {
  await page.goto("/estrutura");
  await expect(page).toHaveURL(/\/login\?volta=%2Festrutura$/);
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  await expect(page.getByLabel("E-mail")).toBeVisible();
  await expect(page.getByLabel("Senha")).toBeVisible();
});

test("a página inicial sem sessão também pede login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
