import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { codigoTotp } from "./totp";

// Caixa de Ideias do Ambiente Liame: anotar, dar o check (vai para "Já implementado") e voltar.
// Conta FICTÍCIA da equipe, criada aqui e desligada no fim.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const SENHA = "LiameDemo2026"; // senha FICTÍCIA
const sufixo = String(Date.now() % 100_000);
const EMAIL = `ideias.${sufixo}@liame.test`;
const IDEIA = `Exportar o Controle em planilha (teste ${sufixo})`;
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
  await banco("insert into equipe_liame (user_id, nome) values ($1, 'Equipe das Ideias (fictícia)')", [userId]);
});

test.afterAll(async () => {
  await banco("update equipe_liame set ativo = false where user_id = $1", [userId]);
});

async function entrar(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(EMAIL);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  if (!page.url().includes("/liame/segundo-fator")) await page.goto("/liame");
  // Cadastra o autenticador. Enquanto o PR #30 não entra, a main ainda pede o de contingência;
  // depois dele, um só basta.
  const cadastrar = async (nome: string) => {
    await page.getByLabel("Nome do fator").filter({ visible: true }).fill(nome);
    await page.getByRole("button", { name: "Gerar QR code" }).filter({ visible: true }).click();
    const segredo = (await page.getByTestId("segredo-totp").filter({ visible: true }).textContent())!.trim();
    await page.getByLabel("Código de 6 números").filter({ visible: true }).fill(codigoTotp(segredo));
    await page.getByRole("button", { name: "Confirmar fator" }).filter({ visible: true }).click();
    return segredo;
  };
  await cadastrar("Celular");
  const pedeContingencia = page.getByRole("heading", { name: "Cadastre o fator de contingência" });
  await expect(page.getByRole("heading", { name: "Painel das entidades" }).or(pedeContingencia)).toBeVisible();
  if (await pedeContingencia.isVisible()) await cadastrar("Contingência");
  await expect(page).toHaveURL(/\/liame$/);
}

const lista = (page: Page) => page.getByTestId("ideias").filter({ visible: true });

test("equipe anota uma ideia, dá o check e ela vai para Já implementado; desmarcar devolve", async ({ page }) => {
  await entrar(page);
  await page.getByRole("navigation", { name: "Ambiente Liame" }).getByRole("link", { name: "Caixa de Ideias" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { name: "Caixa de Ideias" })).toBeVisible();

  await page.getByLabel("Ideia", { exact: true }).fill(IDEIA);
  await page.getByLabel("Categoria").selectOption("usabilidade");
  await page.getByLabel("Detalhes").fill("Pedido fictício de teste.");
  await page.getByRole("button", { name: "Anotar ideia" }).click();
  await expect(lista(page)).toContainText(IDEIA);
  await expect(lista(page)).toContainText("Usabilidade");
  await page.screenshot({ path: "test-results/telas/52-liame-caixa-de-ideias.png", fullPage: true });

  // Check: some das ideias e aparece em Já implementado.
  await page.getByRole("button", { name: `Marcar como feita: ${IDEIA}` }).click();
  await expect(page.getByText(IDEIA)).toHaveCount(0);
  await page.getByRole("link", { name: /Já implementado/ }).click();
  await expect(lista(page)).toContainText(IDEIA);
  await expect(lista(page)).toContainText("por Equipe das Ideias (fictícia)");
  await page.screenshot({ path: "test-results/telas/53-liame-ja-implementado.png", fullPage: true });

  // Desmarcar devolve à lista de ideias.
  await page.getByRole("button", { name: `Voltar para as ideias: ${IDEIA}` }).click();
  await expect(page.getByText(IDEIA)).toHaveCount(0);
  await page.getByRole("link", { name: /^Ideias/ }).click();
  await expect(lista(page)).toContainText(IDEIA);

  // Mais de mil ideias já feitas: contagem exata e a última página alcançável.
  // 1.105 ideias fictícias já feitas, com datas antigas (ficam depois das recentes). Passa do limite
  // de 1.000 linhas da API: a página é feita no banco (auditoria do PR #31, I1).
  await banco(
    `insert into ideia (titulo, categoria, criada_em, implementada_em, implementada_por, implementada_por_nome)
     select 'Ideia antiga ${sufixo} nº ' || g, 'melhoria', timestamptz '2020-01-01' + g * interval '1 minute',
            timestamptz '2020-01-01' + g * interval '1 minute', $1, 'Equipe das Ideias (fictícia)'
       from generate_series(1, 1105) g`,
    [userId],
  );
  const total = Number((await banco("select count(*)::int as n from ideia where implementada_em is not null"))[0]!.n);
  const ultima = Math.ceil(total / 50);
  await page.goto("/liame/ideias?aba=feitas");
  await expect(page.getByTestId("contagem-ideias").filter({ visible: true }).nth(1)).toHaveText(total.toLocaleString("pt-BR"));
  await page.goto(`/liame/ideias?aba=feitas&pagina=${ultima}`);
  await expect(lista(page).locator("li")).toHaveCount(total - 50 * (ultima - 1));
  // A mais antiga de todas (nº 1) está na última página, e não há "Mais antigas" depois dela.
  await expect(lista(page).getByText(`Ideia antiga ${sufixo} nº 1`, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mais antigas" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Mais recentes" }).filter({ visible: true })).toBeVisible();
});
