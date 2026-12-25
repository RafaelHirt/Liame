import { randomBytes } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

/**
 * C16 do plano de melhorias, auditoria do PR #23 (B1, B2, I1): o que acontece com a conta aberta no
 * navegador quando chega um link de convite. Convite fictício criado direto no banco local, para uma
 * pessoa fictícia (nunca aceito: o mesmo link serve para todos os testes daqui).
 */
test.skip(!process.env.E2E_SUPABASE, "Requer Supabase local");
test.describe.configure({ mode: "serial" });

const SENHA = "LiameDemo2026";
const ENTIDADE = "10000000-0000-4000-8000-000000000001"; // Instituto Horizonte (fictício, ativa)
const TOKEN = randomBytes(32).toString("base64url");
const INVALIDO = randomBytes(32).toString("base64url"); // formato certo, convite inexistente

async function banco<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** E-mail da conta conectada (cookie de sessão do Supabase), ou null. */
async function emailDaSessao(page: Page): Promise<string | null> {
  const partes = (await page.context().cookies())
    .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  if (!partes.length) return null;
  const bruto = partes.map((c) => c.value).join("");
  const json = bruto.startsWith("base64-") ? Buffer.from(bruto.slice(7), "base64url").toString("utf8") : decodeURIComponent(bruto);
  try {
    return (JSON.parse(json) as { user?: { email?: string } }).user?.email ?? null;
  } catch {
    return null;
  }
}

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test.beforeAll(async () => {
  const sufixo = TOKEN.slice(0, 8).toLowerCase().replace(/[^a-z0-9]/g, "x");
  const email = `convidada.${sufixo}@ihs.liame.test`;
  const [p] = await banco<{ id: string }>(
    "insert into pessoa (entidade_id, nome, email, situacao) values ($1, 'Pessoa convidada (fictícia)', $2, 'convidada') returning id",
    [ENTIDADE, email],
  );
  await banco(
    `insert into convite (entidade_id, pessoa_id, email, nome, token_hash, expira_em, criado_por, criado_por_tipo)
     values ($1, $2, $3, 'Pessoa convidada (fictícia)', privado.hash_token($4), now() + interval '1 day', gen_random_uuid(), 'equipe')`,
    [ENTIDADE, p!.id, email, TOKEN],
  );
});

test("convite inválido com alguém conectado: avisa e não desconecta ninguém", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto(`/convite#${INVALIDO}`);
  await expect(page.getByTestId("convite-invalido")).toBeVisible();
  expect(await emailDaSessao(page)).toBe("juliana@hmtj.liame.test");
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
});

test("B2: convite válido logo trocado por um inválido na mesma aba não desconecta ninguém", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/convite");
  await expect(page.getByTestId("convite-invalido")).toContainText("link completo");
  // Os dois "#" em sequência, antes de a primeira leitura voltar do servidor.
  await page.evaluate(
    ([a, b]) => {
      window.location.hash = a!;
      setTimeout(() => (window.location.hash = b!), 0);
    },
    [TOKEN, INVALIDO],
  );
  await expect(page.getByTestId("convite-invalido")).toContainText("não vale mais");
  await page.waitForTimeout(1500); // nenhuma saída atrasada da leitura substituída
  expect(await emailDaSessao(page)).toBe("juliana@hmtj.liame.test");
  await expect(page.getByTestId("convite-saiu")).toHaveCount(0);
});

test("I1: se a saída da conta aberta falhar, o formulário não aparece e a conta continua", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  // 1ª Server Action = consultar o convite; 2ª = encerrar a sessão anterior: esta cai.
  let acoes = 0;
  await page.route("**/convite**", async (route) => {
    const r = route.request();
    if (r.method() === "POST" && r.headers()["next-action"] && ++acoes === 2) return route.abort("failed");
    await route.continue();
  });
  await page.goto(`/convite#${TOKEN}`);
  await expect(page.getByTestId("convite-falha-saida")).toBeVisible();
  await expect(page.getByLabel("Seu e-mail")).toHaveCount(0);
  expect(await emailDaSessao(page)).toBe("juliana@hmtj.liame.test");
});

test("C16: convite válido desconecta só este navegador; outra sessão da mesma conta continua", async ({ page, browser }) => {
  const outro = await browser.newContext();
  const outraPagina = await outro.newPage();
  await entrar(outraPagina, "juliana@hmtj.liame.test");
  await entrar(page, "juliana@hmtj.liame.test");

  await page.goto(`/convite#${TOKEN}`);
  await expect(page.getByTestId("convite-saiu")).toBeVisible();
  await expect(page.getByLabel("Seu e-mail")).toBeVisible();
  expect(await emailDaSessao(page)).toBeNull();

  // A outra sessão (outro navegador) segue conectada (signOut com scope "local").
  await outraPagina.goto("/processos");
  await expect(outraPagina).toHaveURL(/\/processos$/);
  expect(await emailDaSessao(outraPagina)).toBe("juliana@hmtj.liame.test");
  await outro.close();
});
