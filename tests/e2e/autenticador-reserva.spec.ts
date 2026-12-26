import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { codigoTotp, proximoPasso } from "./totp";

// Autenticador de reserva da equipe Liame (auditoria do PR #30, I2): um autenticador basta; o de
// reserva é opcional, entra no lugar do principal e permite remover o perdido. Conta FICTÍCIA própria,
// criada aqui e desligada no fim.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");
test.describe.configure({ mode: "serial", timeout: 180_000 });

const SENHA = "LiameDemo2026"; // senha FICTÍCIA
const EMAIL = `reserva.${String(Date.now() % 100_000)}@liame.test`;
let userId = "";

async function banco(sql: string, params: unknown[] = []) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

test.beforeAll(async () => {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.createUser({ email: EMAIL, password: SENHA, email_confirm: true });
  if (error || !data.user) throw new Error("não criou a conta fictícia");
  userId = data.user.id;
  await banco("insert into equipe_liame (user_id, nome) values ($1, 'Equipe da Reserva (fictícia)')", [userId]);
});

test.afterAll(async () => {
  await banco("update equipe_liame set ativo = false where user_id = $1", [userId]);
});

async function entrarComSenha(page: Page) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(EMAIL);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  if (!page.url().includes("/liame/segundo-fator")) await page.goto("/liame");
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);
}

/** Cadastra um autenticador no formulário visível e devolve a chave (faz o papel do aplicativo). */
async function cadastrar(page: Page, nome: string): Promise<string> {
  await page.getByLabel("Nome do fator").filter({ visible: true }).fill(nome);
  await page.getByRole("button", { name: "Gerar QR code" }).filter({ visible: true }).click();
  const segredo = (await page.getByTestId("segredo-totp").filter({ visible: true }).textContent())!.trim();
  await page.getByLabel("Código de 6 números").filter({ visible: true }).fill(codigoTotp(segredo));
  await page.getByRole("button", { name: "Confirmar fator" }).filter({ visible: true }).click();
  return segredo;
}

const fatores = (page: Page) => page.getByTestId("fatores").filter({ visible: true }).getByRole("listitem");

test("cadastra a reserva, entra com ela, remove o principal e continua entrando só com a reserva", async ({ page }) => {
  // 1. Primeiro acesso: um autenticador basta para entrar.
  await entrarComSenha(page);
  await cadastrar(page, "Celular");
  await expect(page).toHaveURL(/\/liame$/);

  // 2. Com um só, a tela não oferece "Remover" e orienta cadastrar a reserva antes.
  await page.goto("/liame/seguranca");
  await expect(fatores(page)).toHaveCount(1);
  await expect(fatores(page).getByRole("button", { name: "Remover" })).toHaveCount(0);
  await expect(page.getByTestId("remover-so-com-reserva").filter({ visible: true })).toBeVisible();

  // 3. Cadastra a reserva (opcional) em "Meu segundo fator".
  await proximoPasso();
  const reserva = await cadastrar(page, "Reserva");
  await expect(page).toHaveURL(/\/liame$/);
  await page.goto("/liame/seguranca");
  await expect(fatores(page)).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Autenticador de reserva (opcional)" })).toHaveCount(0);

  // 4. Reentra escolhendo a reserva.
  await entrarComSenha(page);
  await page.getByRole("radio", { name: "Reserva" }).check();
  await page.getByLabel("Código de 6 números").filter({ visible: true }).fill(codigoTotp(reserva));
  await page.getByRole("button", { name: "Entrar no Ambiente Liame" }).click();
  await expect(page).toHaveURL(/\/liame$/);

  // 5. Remove o principal (celular perdido).
  await page.goto("/liame/seguranca");
  await fatores(page).filter({ hasText: "Celular" }).getByRole("button", { name: "Remover" }).click();
  const dialogo = page.getByRole("dialog", { name: "Remover autenticador" });
  await expect(dialogo).toContainText("Você continua entrando com o autenticador restante");
  await dialogo.getByRole("button", { name: "Remover" }).click();
  await expect(page).toHaveURL(/\/liame$/);

  // 6. Resta só a reserva: de novo sem "Remover", com a orientação.
  await page.goto("/liame/seguranca");
  await expect(fatores(page)).toHaveCount(1);
  await expect(fatores(page)).toContainText("Reserva");
  await expect(fatores(page).getByRole("button", { name: "Remover" })).toHaveCount(0);
  await expect(page.getByTestId("remover-so-com-reserva").filter({ visible: true })).toBeVisible();

  // 7. O principal deixou de existir no Auth; reentra só com a reserva (sem escolha de fator).
  expect(await banco("select friendly_name from auth.mfa_factors where user_id = $1 and status = 'verified'", [userId])).toEqual([
    { friendly_name: "Reserva" },
  ]);
  await entrarComSenha(page);
  await expect(page.getByRole("radio")).toHaveCount(0);
  await proximoPasso();
  await page.getByLabel("Código de 6 números").filter({ visible: true }).fill(codigoTotp(reserva));
  await page.getByRole("button", { name: "Entrar no Ambiente Liame" }).click();
  await expect(page).toHaveURL(/\/liame$/);

  // A remoção e os cadastros ficaram no registro administrativo, com autoria do titular.
  const eventos = await banco(
    "select operacao from registro_administrativo where afetado = $1 and operacao like 'mfa.fator_%' order by id",
    [userId],
  );
  expect(eventos.map((e) => e.operacao)).toEqual(["mfa.fator_cadastrado", "mfa.fator_cadastrado", "mfa.fator_removido"]);
});
