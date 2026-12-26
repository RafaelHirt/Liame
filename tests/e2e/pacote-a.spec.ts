import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

// Pacote A do plano de melhorias da homologação: ver a senha (C1), máscara do CNPJ (C4), erro que
// não apaga o formulário (U15) e copiar o link do processo (U4). O segundo convite no mesmo
// navegador (C16) está na jornada de implantacao.spec.ts. Dados fictícios do seed local.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local

async function banco<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Atrasa as Server Actions (POST) da página, para simular servidor lento. */
async function servidorLento(page: Page, ms: number) {
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  });
}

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
  const olho = page.getByRole("button", { name: "Mostrar o que foi digitado" });
  await expect(olho).toHaveAttribute("aria-pressed", "false");
  await olho.click();
  await expect(senha).toHaveAttribute("type", "text");
  await expect(olho).toHaveAttribute("aria-pressed", "true");
  await expect(olho).toHaveAttribute("aria-controls", (await senha.getAttribute("id"))!);
  await olho.click();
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
  // Pacote Cliente (item 1.8): copiar link e WhatsApp ficam dentro de Compartilhar.
  await page.getByTestId("compartilhar").click();
  await page.getByTestId("copiar-link").click();
  await expect(page.getByTestId("copiar-link")).toHaveText("Link copiado ✓");
  const copiado = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiado).toBe(`${new URL(page.url()).origin}/processos/${id}`);
  // WhatsApp: abre wa.me só com o link (nenhum conteúdo do processo).
  const [aba] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId("whatsapp").click()]);
  expect(decodeURIComponent(new URL(aba.url()).searchParams.get("text") ?? aba.url())).toContain(`/processos/${id}`);
  await aba.close();

  // Quem recebe o link e não tem acesso (outra entidade) não abre o processo.
  await page.context().clearCookies();
  await entrar(page, "helena@faur.liame.test");
  await page.goto(copiado);
  await expect(page.getByRole("heading", { name: "Processo não encontrado" })).toBeVisible();
});

test("I3 e I4 (auditoria do PR #23): duplo clique com servidor lento cria um processo só, e os campos travam no envio", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  const assunto = `Duplo clique fictício ${Date.now() % 100000}`;
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício do documento recebido para o teste de duplo clique.");
  await page.getByLabel("Prazo em dias").fill("5");
  await servidorLento(page, 1500);
  await page.getByRole("button", { name: "Iniciar processo" }).dblclick();
  // Durante o envio, nada se edita (o que se digitasse seria perdido).
  await expect(page.getByLabel("Assunto")).toBeDisabled();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible({ timeout: 15_000 });
  const [n] = await banco<{ n: number }>("select count(*)::int as n from processo where assunto = $1", [assunto]);
  expect(n?.n).toBe(1);
});

test("I6 da 2ª auditoria: dois envios no mesmo instante (antes de a tela reagir) mandam uma Server Action só", async ({ page }) => {
  // Formulário que NÃO sai da página ao dar certo (cadastro de órgão): numa tela que navega, a
  // navegação descartaria o segundo envio da fila e o teste passaria mesmo sem a trava (conferido
  // com a trava removida, 3ª auditoria).
  await entrar(page, "helena@faur.liame.test");
  await page.goto("/estrutura");
  const sigla = `D${String(Date.now() % 10000).padStart(4, "0")}`;
  await page.getByText("Novo órgão", { exact: true }).click();
  await page.getByLabel("Sigla do órgão").fill(sigla);
  await page.getByLabel("Nome do órgão").fill(`Órgão fictício do envio duplo ${sigla}`);
  let acoes = 0;
  await page.route("**/estrutura**", async (route) => {
    if (route.request().method() === "POST" && route.request().headers()["next-action"]) acoes++;
    await route.continue();
  });
  // requestSubmit duas vezes no mesmo trecho de código: o botão ainda está habilitado no segundo.
  await page.getByRole("button", { name: "Cadastrar órgão" }).evaluate((b) => {
    const f = (b as HTMLButtonElement).form!;
    f.requestSubmit(b as HTMLButtonElement);
    f.requestSubmit(b as HTMLButtonElement);
  });
  await expect(page.getByText(`Órgão fictício do envio duplo ${sigla}`)).toBeVisible();
  await page.waitForLoadState("networkidle"); // sem a trava, o 2º envio sairia depois do 1º
  expect(acoes).toBe(1);
  await expect(page.locator("form").getByRole("alert")).toHaveCount(0); // nada de "sigla já existe"
});

test("U15: Formulario limpa depois do sucesso e mantém o digitado no erro (cadastro de órgão)", async ({ page }) => {
  await entrar(page, "helena@faur.liame.test");
  await page.goto("/estrutura");
  const sigla = `T${String(Date.now() % 10000).padStart(4, "0")}`;
  await page.getByText("Novo órgão", { exact: true }).click();
  await page.getByLabel("Sigla do órgão").fill(sigla);
  await page.getByLabel("Nome do órgão").fill("Órgão fictício do teste de limpeza");
  await page.getByRole("button", { name: "Cadastrar órgão" }).click();
  await expect(page.getByRole("status").filter({ hasText: /./ }).first()).toBeVisible();
  await expect(page.getByLabel("Sigla do órgão")).toHaveValue("");
  await expect(page.getByLabel("Nome do órgão")).toHaveValue("");
  // A mesma sigla de novo: o banco recusa e nada do que foi digitado some.
  await page.getByLabel("Sigla do órgão").fill(sigla);
  await page.getByLabel("Nome do órgão").fill("Órgão fictício repetido");
  await page.getByRole("button", { name: "Cadastrar órgão" }).click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Sigla do órgão")).toHaveValue(sigla);
  await expect(page.getByLabel("Nome do órgão")).toHaveValue("Órgão fictício repetido");
});

test("despacho: salvar e excluir minuta não criam documento nem concluem; finalizar cria um despacho só", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  // Processo novo do próprio teste (não mexe nos processos do seed que outros testes usam).
  const assunto = `Minuta fictícia ${Date.now() % 100000}`;
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício do documento recebido para o teste da minuta.");
  await page.getByLabel("Prazo em dias").fill("5");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const contar = async () =>
    (await banco<{ docs: number; concluido: boolean }>(
      "select (select count(*)::int from documento where processo_id = $1) as docs, (select concluido_em is not null from processo where id = $1) as concluido",
      [id],
    ))[0]!;
  const antes = await contar();
  expect(antes.concluido).toBe(false);

  await page.getByRole("button", { name: /^Elaborar despacho/ }).click();
  let form = page.getByRole("form", { name: "Elaborar despacho" });
  await form.getByLabel("Texto do despacho").fill("Minuta fictícia de despacho.");
  await form.getByRole("button", { name: "Salvar minuta" }).click();
  await expect(page.getByRole("status")).toHaveText("Minuta salva. Só a sua área vê.");
  expect(await contar()).toEqual(antes);

  await page.getByRole("button", { name: "Elaborar despacho (minuta salva)" }).click();
  form = page.getByRole("form", { name: "Elaborar despacho" });
  await expect(form.getByLabel("Texto do despacho")).toHaveValue("Minuta fictícia de despacho.");
  await form.getByRole("button", { name: "Excluir minuta" }).click();
  await expect(page.getByRole("status")).toContainText("Minuta excluída.");
  expect(await contar()).toEqual(antes);

  // Espera a tela refletir a exclusão (o botão perde o "(minuta salva)") antes de reabrir.
  await page.getByRole("button", { name: "Elaborar despacho", exact: true }).click();
  form = page.getByRole("form", { name: "Elaborar despacho" });
  await form.getByLabel("Texto do despacho").fill("Despacho fictício finalizado no teste.");
  await form.getByRole("button", { name: "Finalizar despacho" }).click();
  await expect(page.getByRole("status")).toHaveText("Despacho finalizado e incluído no processo.");
  await expect.poll(contar).toEqual({ docs: antes.docs + 1, concluido: false });
});

test("auditoria do PR #23 (B1): o formulário de login envia por POST, nunca com os campos no endereço", async ({ page }) => {
  // Sem JavaScript o formulário nem é montado (vem do navegador); com ele, o envio é da Server
  // Action. method="post" é a defesa a mais para qualquer envio nativo.
  await page.goto("/login");
  await expect(page.locator("form", { has: page.getByLabel("Senha") })).toHaveAttribute("method", "post");
});
