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

/**
 * Sessão do Supabase guardada no cookie, ou null se não há cookie de sessão. Cookie que existe mas
 * não se lê FALHA o teste (S2 da 2ª auditoria): não pode passar por "desconectado".
 */
async function sessaoDoCookie(page: Page): Promise<{ user?: { email?: string }; refresh_token?: string } | null> {
  const partes = (await page.context().cookies())
    .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  if (!partes.length) return null;
  const bruto = partes.map((c) => c.value).join("");
  const json = bruto.startsWith("base64-") ? Buffer.from(bruto.slice(7), "base64url").toString("utf8") : decodeURIComponent(bruto);
  return JSON.parse(json) as { user?: { email?: string }; refresh_token?: string };
}

async function emailDaSessao(page: Page): Promise<string | null> {
  const sessao = await sessaoDoCookie(page);
  if (sessao && !sessao.user?.email) throw new Error("Cookie de sessão sem e-mail: formato inesperado.");
  return sessao?.user?.email ?? null;
}

/** Ações do servidor (Server Actions) desta página cujo corpo leva o texto dado. */
function acoesCom(page: Page, texto: string) {
  const vistas: string[] = [];
  return {
    vistas,
    rota: (segurar?: (n: number) => Promise<void> | void) =>
      page.route("**/convite**", async (route) => {
        const r = route.request();
        if (r.method() === "POST" && r.headers()["next-action"] && (r.postData() ?? "").includes(texto)) {
          vistas.push(r.headers()["next-action"]!);
          await segurar?.(vistas.length);
        }
        await route.continue();
      }),
  };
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

test("B2: leitura de convite válido substituída antes da saída não desconecta ninguém (ordem controlada)", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/convite");
  await expect(page.getByTestId("convite-invalido")).toContainText("link completo");
  // A consulta do convite válido fica presa no caminho até o inválido chegar.
  let soltar!: () => void;
  const presa = new Promise<void>((r) => (soltar = r));
  let chegou!: () => void;
  const emAndamento = new Promise<void>((r) => (chegou = r));
  const comToken = acoesCom(page, TOKEN);
  await comToken.rota(async (n) => {
    if (n === 1) {
      chegou();
      await presa;
    }
  });
  await page.evaluate((a) => (window.location.hash = a), TOKEN);
  await emAndamento; // a consulta do válido está no servidor
  await page.evaluate((b) => (window.location.hash = b), INVALIDO);
  soltar();
  await expect(page.getByTestId("convite-invalido")).toContainText("não vale mais");
  // A fila só lê o inválido depois de terminar a leitura do válido: se ela tivesse pedido a saída,
  // o pedido (com o token do válido) já teria passado por aqui.
  expect(comToken.vistas).toHaveLength(1);
  expect(await emailDaSessao(page)).toBe("juliana@hmtj.liame.test");
  await expect(page.getByTestId("convite-saiu")).toHaveCount(0);
});

test("I1 da 2ª auditoria: saída já pedida se completa; a tela do convite seguinte avisa", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/convite");
  await expect(page.getByTestId("convite-invalido")).toContainText("link completo");
  // 1ª ação com o token = consulta; 2ª = saída: esta fica presa até o inválido chegar.
  let soltar!: () => void;
  const presa = new Promise<void>((r) => (soltar = r));
  let chegou!: () => void;
  const saidaPedida = new Promise<void>((r) => (chegou = r));
  const comToken = acoesCom(page, TOKEN);
  await comToken.rota(async (n) => {
    if (n === 2) {
      chegou();
      await presa;
    }
  });
  await page.evaluate((a) => (window.location.hash = a), TOKEN);
  await saidaPedida;
  await page.evaluate((b) => (window.location.hash = b), INVALIDO);
  soltar();
  await expect(page.getByTestId("convite-invalido")).toContainText("não vale mais");
  await expect(page.getByTestId("convite-saiu")).toContainText("desconectada");
  expect(await emailDaSessao(page)).toBeNull();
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
  // I5 da 2ª auditoria: o token de acesso ainda valeria por um tempo mesmo com saída global; o que
  // prova a saída local é a RENOVAÇÃO da outra sessão funcionar (com "global", ela é revogada).
  const refresh = (await sessaoDoCookie(outraPagina))!.refresh_token!;
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: refresh }),
  });
  expect(r.status).toBe(200);
  expect(((await r.json()) as { user?: { email?: string } }).user?.email).toBe("juliana@hmtj.liame.test");
  await outro.close();
});
