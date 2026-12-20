import { expect, type Page, test } from "@playwright/test";

// Fluxos da Fase 2 (precisam do Supabase local). Rodam depois de estrutura.spec.ts, que troca a
// diretoria da HEAL e move o Roberto para a GEMOD: por isso nada aqui depende do caminho da diretoria.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local

async function tela(page: Page, nome: string) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true });
}

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

const andamento = (page: Page) => page.getByTestId("andamento");

test.describe.serial("tramitação ponta a ponta", () => {
  const assunto = `Plano de contingência para festas (teste ${Date.now() % 100000})`;
  let urlProcesso = "";
  let nup = "";

  test("área autua a demanda com prazo em dias úteis", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Nova demanda" }).click();
    await expect(page.getByRole("heading", { name: "Nova demanda" })).toBeVisible();

    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Nº do documento").fill("Ofício nº 3.402/2026");
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill(
      "Solicitamos o plano de contingência da unidade para o período de festas, no prazo de 5 dias úteis.",
    );
    await page.getByLabel("Dias úteis").check();
    await page.getByLabel("Prazo em dias").fill("5");
    await page.getByLabel("Providências: HMTJ/HEAL/GEMOD").check();
    await tela(page, "06-nova-demanda");
    await page.getByRole("button", { name: "Autuar e encaminhar" }).click();

    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    nup = (await page.getByTestId("nup").textContent()) ?? "";
    expect(nup).toMatch(/^LIA-\d{4}\.\d{6}$/);
    urlProcesso = page.url().split("?")[0]!;
    await expect(page.getByTestId("resumo-processo")).toContainText("5 dias úteis");
    await expect(page.getByTestId("resumo-processo")).toContainText("Providências: HMTJ/HEAL/GEMOD");
    await expect(andamento(page)).toContainText("Processo autuado a partir do documento de SES/COFIN.");
    await expect(andamento(page)).toContainText("Encaminhado para HMTJ/HEAL/GEMOD (providências)");
    await expect(page.getByTestId("texto-documento")).toContainText("plano de contingência");
    await expect(page.getByText("Seu acesso a este documento foi registrado.")).toBeVisible();
  });

  test("tramita para duas áreas de unidades diferentes, mantendo aberto, e registra despacho", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto(urlProcesso);
    await page.getByRole("button", { name: "Tramitar", exact: true }).click();
    const form = page.getByRole("form", { name: "Tramitar processo" });
    await form.getByLabel("Tramitar para HMTJ/HEAL/GEPES").check();
    await form.getByLabel("Tramitar para HMTJ/HCRI/GEMOD").check();
    await form.getByLabel("Orientação para a área").fill("Levantar a escala e os leitos de retaguarda.");
    await form.getByLabel(/Manter aberto na minha área/).check();
    await form.getByRole("button", { name: "Tramitar" }).click();
    await expect(page.getByRole("status")).toHaveText("Processo tramitado.");
    await expect(andamento(page)).toContainText(
      "Tramitado para HMTJ/HCRI/GEMOD e HMTJ/HEAL/GEPES, mantido aberto na área de origem.",
    );
    await expect(page.getByRole("link").filter({ hasText: "Despacho" }).filter({ hasText: "HMTJ/HEAL/GEMOD" })).toBeVisible();

    await page.getByRole("button", { name: "Despacho / anotação" }).click();
    await page.getByLabel("Texto do despacho").fill("Planilhas de faturamento anexadas.");
    await page.getByRole("button", { name: "Registrar despacho" }).click();
    await expect(page.getByRole("status")).toHaveText("Despacho registrado.");
    // O andamento não copia o texto: o conteúdo só aparece abrindo o documento (acesso registrado).
    await expect(andamento(page)).toContainText("Despacho registrado.");
    await expect(andamento(page)).not.toContainText("Planilhas de faturamento anexadas.");
  });

  test("área conclui a sua parte; as outras seguem com o processo", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto(urlProcesso);
    await page.getByRole("button", { name: "Concluir nesta área" }).click();
    await expect(page.getByRole("status")).toHaveText("Registrado.");
    await expect(page.getByTestId("resumo-processo")).toContainText("Providências: HMTJ/HCRI/GEMOD, HMTJ/HEAL/GEPES");
    await expect(page.getByRole("button", { name: "Concluir nesta área" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Tramitar", exact: true })).toHaveCount(0);
    await expect(andamento(page)).toContainText("Concluído nesta área.");
    await tela(page, "07-processo-tramitado");
  });

  test("administração registra a resposta e o processo é concluído", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await page.goto("/demandas");
    await page.getByLabel("Buscar processo").fill(nup);
    await page.getByLabel("Buscar processo").press("Enter");
    await page.getByRole("link", { name: nup }).click();
    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();

    await page.getByRole("button", { name: "Responder ao órgão" }).click();
    const form = page.getByRole("form", { name: "Responder ao órgão" });
    await expect(form.getByLabel("Texto do ofício de resposta")).toHaveValue(/Em atenção ao Ofício nº 3\.402\/2026/);
    await expect(form).toContainText("nada sai do Liame automaticamente");
    await form.getByRole("button", { name: "Registrar resposta e concluir" }).click();

    await expect(page.getByTestId("resumo-processo")).toContainText("Processo concluído.");
    await expect(page.getByText("Respondido no prazo")).toBeVisible();
    await expect(andamento(page)).toContainText("Resposta registrada para SES/COFIN. Processo concluído dentro do prazo.");
    await expect(page.getByRole("link").filter({ hasText: "Ofício de resposta" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Responder ao órgão" })).toHaveCount(0);
    await tela(page, "08-processo-respondido");
  });

  test("caixa: respondido sai de 'Em aberto' e aparece em 'Respondidos'", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto("/demandas");
    await expect(page.locator(`[data-nup="${nup}"]`)).toHaveCount(0);
    await page.getByRole("link", { name: "Respondidos" }).click();
    await expect(page.locator(`[data-nup="${nup}"]`)).toContainText("Respondido no prazo");
  });

  test("outra entidade não encontra o processo, nem pelo endereço", async ({ page }) => {
    await entrar(page, "helena@faur.liame.test");
    await page.goto(`/demandas?filtro=todos&q=${encodeURIComponent(nup)}`);
    await expect(page.getByText("Nenhum processo neste filtro.")).toBeVisible();
    await page.goto(urlProcesso);
    await expect(page.getByRole("heading", { name: "Processo não encontrado" })).toBeVisible();
    await expect(page.getByText(assunto)).toHaveCount(0);
  });
});

test("diretor vê o alerta de prazo e registra ciência num processo de conhecimento", async ({ page }) => {
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto("/demandas");
  await expect(page.getByTestId("alerta-prazo")).toContainText("prazo vencido ou vencendo hoje");
  const metas = page.locator("tr", { hasText: "Relatório de metas quantitativas do 3º trimestre" });
  await expect(metas).toContainText("Vencido há 2 dias");
  await tela(page, "09-caixa-diretor");

  await page.locator("tr", { hasText: "Escala médica da UTI adulto" }).getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Escala médica da UTI adulto e cobertura de plantões" })).toBeVisible();
  await page.getByRole("button", { name: "Registrar ciência" }).click();
  await expect(andamento(page)).toContainText("Ciência registrada.");
  await expect(page.getByRole("button", { name: "Registrar ciência" })).toHaveCount(0);
});

test("página além da última na caixa volta para a última que existe", async ({ page }) => {
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto("/demandas?pagina=999");
  await expect(page.locator("tr", { hasText: "Relatório de metas quantitativas do 3º trimestre" })).toBeVisible();
});

test("monitora acompanha os processos sem ações de tramitação", async ({ page }) => {
  await entrar(page, "bianca@liame.test");
  await page.goto("/demandas?filtro=todos");
  await expect(page.locator("tr", { hasText: "Fluxo de classificação de risco da UPA Sul" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "Nova demanda" })).toHaveCount(0);
  await page.locator("tr", { hasText: "Plano de ação para redução do tempo de permanência" }).getByRole("link").click();
  await expect(page.getByTestId("texto-documento")).toContainText("Solicitamos plano de ação");
  await expect(page.getByRole("button", { name: "Despacho / anotação" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Responder ao órgão" })).toHaveCount(0);
});

test("admin cadastra e desativa um feriado da entidade", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  await page.goto("/feriados");
  await expect(page.locator('[data-feriado="2026-12-25"]')).toContainText("Nacional");
  await page.getByLabel("Data do feriado").fill("2027-07-09");
  await page.getByLabel("Descrição do feriado").fill("Feriado estadual (fictício)");
  await page.getByRole("button", { name: "Cadastrar feriado" }).click();
  await expect(page.getByRole("status")).toContainText("Feriado cadastrado.");
  const linha = page.locator('[data-feriado="2027-07-09"]');
  await expect(linha).toContainText("HMTJ");
  await linha.getByRole("button", { name: /Desativar feriado/ }).click();
  await expect(linha.getByText("Inativo", { exact: true })).toBeVisible();
});
