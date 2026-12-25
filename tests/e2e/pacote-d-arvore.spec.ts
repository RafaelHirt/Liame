import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

// Pacote D, etapa 1: árvore do processo no estilo do SEI, invertida (último documento em cima, a
// raiz com o número do processo embaixo), e a raiz mostra em que áreas o processo está aberto.
// As bordas das pastas de 20 (20, 21, 40, 41) estão nos testes de unidade (src/lib/arvore.test.ts);
// aqui, 41 documentos reais. Todo processo nasce com um documento: não há processo sem documentos.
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

test("auditoria do PR #24: 41 documentos reais em pastas, navegação, pasta fechada à mão e registro de acesso", async ({ page }) => {
  test.setTimeout(120_000);
  await entrar(page, "juliana@hmtj.liame.test");
  const assunto = `Árvore com pastas ${Date.now() % 100000} (fictício)`;
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício do documento que abre o processo da árvore.");
  await page.getByLabel("Prazo em dias").fill("5");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const como = new URL(page.url()).searchParams.get("como");

  // +40 despachos fictícios na MESMA transação (mesmo criado_em: a ordem desempata), um com título longo.
  await banco(
    `insert into documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto)
     select d.entidade_id, d.processo_id, 'despacho',
            case when n = 7 then 'Despacho com um título bem longo para conferir que a árvore corta o texto sem quebrar o desenho da lista ' || n
                 else 'Despacho fictício ' || n end,
            d.autor_area_id, d.autor_caminho, d.autor_nome, 'Texto fictício do despacho ' || n
       from documento d, generate_series(2, 41) n
      where d.processo_id = $1`,
    [id],
  );
  const [doc] = await banco<{ id: string; n: number }>(
    "select (array_agg(id order by criado_em, ordem))[5] as id, count(*)::int as n from documento where processo_id = $1",
    [id],
  );
  expect(doc!.n).toBe(41);
  const acessos = async () =>
    (await banco<{ n: number }>(
      "select count(*)::int as n from acesso_documento a join documento d on d.id = a.documento_id where d.processo_id = $1",
      [id],
    ))[0]!.n;

  const arvore = page.getByRole("navigation", { name: "Árvore do processo" });
  const pasta = (r: string) => arvore.locator(`details[data-pasta="${r}"]`);
  const abertas = async () => ({ III: await pasta("III").evaluate((e) => (e as HTMLDetailsElement).open), II: await pasta("II").evaluate((e) => (e as HTMLDetailsElement).open), I: await pasta("I").evaluate((e) => (e as HTMLDetailsElement).open) });

  // Raiz: nenhum acesso registrado.
  const antes = await acessos();
  await page.goto(`/processos/${id}?como=${como}&doc=raiz`);
  await expect(page.getByTestId("raiz-processo")).toBeVisible();
  await expect(page.getByTestId("com-quem-esta")).toHaveCount(0); // S3: sem quadro repetido
  expect(await acessos()).toBe(antes);

  // Pastas III, II, I de cima para baixo; a mais recente aberta.
  await expect(arvore.locator("details[data-pasta]")).toHaveCount(3);
  expect(await arvore.locator("details[data-pasta]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pasta")))).toEqual(["III", "II", "I"]);
  expect(await abertas()).toEqual({ III: true, II: false, I: false });
  await expect(pasta("III").locator("li[data-doc-numero]")).toHaveCount(1);
  await expect(pasta("II").locator("li[data-doc-numero]").first()).toHaveAttribute("data-doc-numero", "40");
  // Os links da árvore mantêm a área em uso (?como=).
  const hrefs = await arvore.locator("a[href*='doc=']").evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
  expect(hrefs.length).toBe(42); // 41 documentos e a raiz
  expect(hrefs.every((h) => h.includes(`como=${como}`))).toBe(true);

  // Documento numa pasta antiga (5, na I): abre a I, registra um acesso.
  await pasta("I").locator("summary").click();
  await pasta("I").locator('li[data-doc-numero="5"] a').click();
  await expect(page).toHaveURL(new RegExp(`doc=${doc!.id}`));
  await expect(page.getByTestId("texto-documento")).toContainText("Texto fictício do despacho 5");
  await expect(pasta("I").locator('li[data-doc-numero="5"] a')).toHaveAttribute("aria-current", "true");
  expect(await abertas()).toEqual({ III: true, II: false, I: true });
  await expect.poll(acessos).toBe(antes + 1);

  // Fechar a III à mão e navegar (teclado) para o 3: o estado volta à regra (III e a do selecionado).
  await pasta("III").locator("summary").click();
  expect((await abertas()).III).toBe(false);
  await pasta("I").locator('li[data-doc-numero="3"] a').focus();
  await page.keyboard.press("Enter");
  await expect(pasta("I").locator('li[data-doc-numero="3"] a')).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("texto-documento")).toContainText("Texto fictício do despacho 3");
  expect(await abertas()).toEqual({ III: true, II: false, I: true });
  // S2 da 2ª auditoria: quem navega pelo teclado continua no item que abriu.
  await expect(pasta("I").locator('li[data-doc-numero="3"] a')).toBeFocused();
  await expect.poll(acessos).toBe(antes + 2);

  // Pasta II: abre e navega para o 30.
  await pasta("II").locator("summary").click();
  await pasta("II").locator('li[data-doc-numero="30"] a').click();
  await expect(pasta("II").locator('li[data-doc-numero="30"] a')).toHaveAttribute("aria-current", "true");
  expect(await abertas()).toEqual({ III: true, II: true, I: false });
  await expect.poll(acessos).toBe(antes + 3);

  // De volta à raiz: nenhum acesso novo.
  await arvore.getByTestId("arvore-raiz").click();
  await expect(page.getByTestId("raiz-processo")).toBeVisible();
  expect(await acessos()).toBe(antes + 3);

  // ?doc= inválido: abre o último (41) e registra o acesso dele.
  await page.goto(`/processos/${id}?como=${como}&doc=nao-existe`);
  await expect(pasta("III").locator('li[data-doc-numero="41"] a')).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("texto-documento")).toContainText("Texto fictício do despacho 41");
  await expect.poll(acessos).toBe(antes + 4);
  const [ultimo] = await banco<{ n: number }>(
    `select count(*)::int as n from acesso_documento a where a.documento_id =
       (select id from documento where processo_id = $1 order by criado_em desc, ordem desc limit 1)`,
    [id],
  );
  expect(ultimo!.n).toBe(1);

  // Título longo (pacote UX, molde do Figma): quebra em linhas e aparece inteiro, sem estourar a árvore.
  const longo = pasta("I").locator('li[data-doc-numero="7"] a');
  await pasta("I").locator("summary").click();
  const caixa = (await longo.boundingBox())!;
  const arvoreCaixa = (await page.getByTestId("arvore").boundingBox())!;
  expect(caixa.x + caixa.width).toBeLessThanOrEqual(arvoreCaixa.x + arvoreCaixa.width);
  expect(await longo.evaluate((a) => a.scrollWidth <= a.clientWidth)).toBe(true);

  // Sem área em uso (monitora): vê a árvore, o texto não abre e nada é registrado.
  const registrados = await acessos();
  await page.context().clearCookies();
  await entrar(page, "bianca@liame.test");
  await page.goto(`/processos/${id}?doc=${doc!.id}`);
  await expect(page.getByRole("navigation", { name: "Árvore do processo" })).toBeVisible();
  await expect(page.getByTestId("texto-documento")).toHaveCount(0);
  expect(await acessos()).toBe(registrados);

  // Outra entidade: o processo não existe para ela.
  await page.context().clearCookies();
  await entrar(page, "helena@faur.liame.test");
  await page.goto(`/processos/${id}?doc=raiz`);
  await expect(page.getByRole("heading", { name: "Processo não encontrado" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Árvore do processo" })).toHaveCount(0);
});
