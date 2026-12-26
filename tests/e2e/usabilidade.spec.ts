import { expect, type Page, test } from "@playwright/test";

// Fase 2.3 · Usabilidade do dia a dia (precisa do Supabase local). Roda por último (ordem
// alfabética): depois de estrutura.spec.ts, que move o Roberto para a HMTJ/HEAL/GEMOD e troca a
// diretoria da HEAL (sigla variável DR<n>, com o Carlos). Os processos criados aqui são próprios.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const METAS = "Relatório de metas quantitativas do 3º trimestre";
const sufixo = Date.now() % 100000;

async function tela(page: Page, nome: string) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true });
}

async function entrar(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** Data a `dias` dias de hoje (aaaa-mm-dd). Folga de dias para não depender do fuso do CI. */
function daquiA(dias: number) {
  return new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
}

const visivel = (page: Page, testid: string) => page.getByTestId(testid).filter({ visible: true });

test("Início: contadores da área, lista do contador e volta preservando o contador", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await expect(page.getByRole("heading", { name: "Pendências da minha área" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Prazos" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Organização da área" })).toBeVisible();
  // METAS está vencido na GEMOD (seed): conta em Vencidos.
  await expect(page.getByTestId("contador-vencidos")).not.toHaveText("0");
  await tela(page, "30-inicio-pendencias");

  await page.locator('[data-contador="vencidos"]').click();
  await expect(page).toHaveURL(/filtro=vencidos/);
  await expect(page.locator('[data-contador="vencidos"]')).toHaveAttribute("aria-current", "true");
  const lista = visivel(page, "lista-pendencias");
  await expect(lista.locator("li", { hasText: METAS })).toBeVisible();
  await expect(lista.locator("li", { hasText: METAS })).toContainText("Prazo do órgão — vencido há");

  await lista.locator("li", { hasText: METAS }).getByRole("link").click();
  await expect(page.getByRole("heading", { name: METAS })).toBeVisible();
  await expect(page).toHaveURL(/volta=/);
  await page.getByTestId("voltar").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/\?como=[0-9a-f-]{36}&filtro=vencidos$/);
  await expect(page.locator('[data-contador="vencidos"]').filter({ visible: true })).toHaveAttribute("aria-current", "true");
});

test("monitora sem área vê o resumo de consulta no Início, com atalho para a Pesquisa", async ({ page }) => {
  await entrar(page, "bianca@liame.test");
  // Pacote Cliente (item 1.10): mesmo formato de contadores da área, sem texto de explicação.
  await expect(page.getByTestId("resumo-consulta")).toContainText("Vencidos");
  await expect(page.getByRole("heading", { name: "Pendências da minha área" })).toHaveCount(0);
  await expect(page.getByTestId("resumo-consulta").getByRole("link", { name: /Pesquisa/ })).toBeVisible();
});

test("menu lateral mostra itens futuros como \"Em breve\"", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  const menu = page.getByRole("navigation", { name: "Principal" });
  await expect(menu).toContainText("Em breve");
  await expect(menu).not.toContainText("Fase 4");
});

test.describe.serial("processo do dia a dia: busca por número, assumir e devolver", () => {
  const assunto = `Esclarecimento sobre glosas (teste ${sufixo})`;
  let urlProcesso = "";
  let nup = "";

  test("Iniciar: prazo sem valor padrão; data fixa já vencida (depois do recebimento) nasce vencida", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto("/processos/novo");
    await page.getByLabel("Dias corridos").check();
    await expect(page.getByLabel("Prazo em dias")).toHaveValue("");
    await expect(page.getByTestId("orientacao-dados-pessoais")).toContainText("Não escreva neles nome, CPF");

    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Nº do documento").fill("Ofício nº 2.184/2026");
    await page.getByLabel("Recebido em").fill(daquiA(-10));
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill("Solicitamos esclarecimentos sobre glosas do período (texto fictício).");
    await page.getByLabel("Data fixa").check();
    await page.getByLabel("Data final do prazo").fill(daquiA(-3));
    await page.getByRole("button", { name: "Iniciar processo" }).click();

    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    nup = (await page.getByTestId("nup").textContent()) ?? "";
    urlProcesso = page.url().split("?")[0]!;
    await expect(page.getByTestId("prazo-orgao")).toContainText("vencido há");
  });

  test("busca por número sem a pontuação cadastrada: \"2184/2026\" encontra \"Ofício nº 2.184/2026\"", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto("/pesquisa");
    await page.getByLabel("Buscar processo").fill("2184/2026");
    await page.getByLabel("Buscar processo").press("Enter");
    await expect(page.locator(`[data-nup="${nup}"]`)).toBeVisible();

    // A busca geral do cabeçalho leva à Pesquisa com o perfil em uso.
    await page.goto("/processos");
    await page.getByLabel("Buscar em todos os processos").fill("21842026");
    await page.getByLabel("Buscar em todos os processos").press("Enter");
    await expect(page).toHaveURL(/\/pesquisa\?.*q=21842026/);
    await expect(page.locator(`[data-nup="${nup}"]`).filter({ visible: true })).toBeVisible();
  });

  test("área tira a atribuição e envia à diretoria com retorno programado, mantendo aberto", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto(urlProcesso);
    await page.getByRole("button", { name: "Reatribuir" }).click();
    const form = page.getByRole("form", { name: "Reatribuir processo" });
    await form.getByLabel("Pessoa da área").selectOption({ label: "Ninguém (tirar atribuição)" });
    await form.getByRole("button", { name: "Reatribuir" }).click();
    await expect(page.getByRole("status")).toHaveText("Atribuição removida.");

    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    const enviar = page.getByRole("form", { name: "Encaminhar para outra área" });
    await enviar.getByLabel(/^Enviar para HMTJ\/HEAL\/DR\d+$/).check();
    await enviar.getByLabel("Retorno programado").fill(daquiA(5));
    await enviar.getByLabel(/Manter aberto na minha área/).check();
    await enviar.getByRole("button", { name: /^Encaminhar para \d+ áreas?$/ }).click();
    await expect(page.getByRole("status")).toHaveText(/^Processo enviado para /);
  });

  test("colega assume o processo sem responsável e a próxima ação vira \"Elaborar despacho\"", async ({ page }) => {
    await entrar(page, "roberto@hmtj.liame.test");
    await page.goto(urlProcesso);
    const barra = page.getByTestId("barra-acoes");
    await expect(barra).toHaveAttribute("data-proxima-acao", "assumir");
    await page.getByRole("button", { name: "Assumir processo" }).click();
    await expect(page.getByRole("status")).toHaveText("Você assumiu o processo.");
    await expect(page.getByTestId("atribuido")).toHaveText("Roberto Lima");
    await expect(barra).toHaveAttribute("data-proxima-acao", "despacho");
    await expect(page.getByRole("button", { name: "Assumir processo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reatribuir" })).toBeVisible();
    await expect(page.getByTestId("andamento")).toContainText("Roberto Lima");
  });

  test("diretoria com retorno pendente: depois de assumir, a ação principal é devolver (não responder)", async ({ page }) => {
    await entrar(page, "carlos@hmtj.liame.test");
    await page.goto(urlProcesso);
    const barra = page.getByTestId("barra-acoes");
    await expect(barra).toHaveAttribute("data-proxima-acao", "assumir");
    await page.getByRole("button", { name: "Assumir processo" }).click();
    await expect(page.getByRole("status")).toHaveText("Você assumiu o processo.");
    await expect(barra).toHaveAttribute("data-proxima-acao", "devolver");
    await expect(page.getByTestId("prazo-devolver")).toBeVisible();
    await expect(page.getByTestId("prazo-orgao")).toContainText("vencido há");
    const devolver = page.getByRole("button", { name: "Devolver para HMTJ/HEAL/GEMOD" });
    await expect(devolver).toBeVisible();
    await devolver.click();
    // A área que pediu o retorno já vem marcada.
    await expect(page.getByRole("form", { name: "Encaminhar para outra área" }).getByLabel("Enviar para HMTJ/HEAL/GEMOD")).toBeChecked();
    await tela(page, "31-diretoria-devolver");
  });
});

test("Controle: visão em lista ordenada por prazo, filtro de prazo, e voltar preserva tudo", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  await page.getByRole("navigation", { name: "Visão" }).getByRole("link", { name: "Lista" }).click();
  await expect(page).toHaveURL(/visao=lista/);
  const recebidos = visivel(page, "recebidos");
  await expect(recebidos.locator("table")).toBeVisible();
  await recebidos.getByRole("link", { name: /^Prazo/ }).click();
  await expect(page).toHaveURL(/ordem=prazo/);
  await expect(visivel(page, "ordem")).toContainText("Prazo do órgão");

  await page.getByTestId("filtros-caixa").filter({ visible: true }).getByRole("link", { name: /^Vencidos/ }).click();
  await expect(page).toHaveURL(/filtro=vencidos/);
  const linha = visivel(page, "recebidos").locator("tr", { hasText: METAS });
  await expect(linha).toBeVisible();
  await tela(page, "32-controle-lista");

  await linha.getByRole("link").click();
  await expect(page.getByRole("heading", { name: METAS })).toBeVisible();
  await page.getByTestId("voltar").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/processos\?/);
  for (const p of [/visao=lista/, /ordem=prazo/, /filtro=vencidos/]) await expect(page).toHaveURL(p);
});

test("teclado: cartão do Controle abre com Enter, e a sigla mostra o nome da área ao receber foco", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  const cartao = visivel(page, "recebidos").locator("li", { hasText: METAS });
  const link = cartao.getByRole("link", { name: /Abrir processo/ });
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: METAS })).toBeVisible();

  const sigla = page.getByTestId("providencias").filter({ visible: true }).locator("[data-caminho-nome]").first();
  const nome = (await sigla.getAttribute("data-caminho-nome")) ?? "";
  expect(nome).not.toBe("");
  await sigla.focus();
  await expect(sigla.locator("xpath=..").getByText(nome, { exact: true }).last()).toBeVisible();
});

test("encaminhar para três áreas escolhidas em três buscas diferentes: as três recebem", async ({ page }) => {
  const assunto = `Levantamento de leitos (teste ${sufixo})`;
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Solicitamos o levantamento de leitos (texto fictício).");
  await page.getByLabel("Prazo em dias").fill("15");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();

  await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
  const form = page.getByRole("form", { name: "Encaminhar para outra área" });
  const busca = form.getByLabel("Buscar área");
  for (const [termo, area] of [
    ["gepes", "HMTJ/HEAL/GEPES"],
    ["ditec", "HMTJ/HEAL/DITEC"],
    ["hcri", "HMTJ/HCRI/GEMOD"],
  ] as const) {
    await busca.fill(termo);
    await form.getByLabel(`Enviar para ${area}`).check();
  }
  // A busca atual esconde as duas primeiras, mas a seleção continua (e fica à vista).
  await expect(form.getByLabel("Enviar para HMTJ/HEAL/GEPES")).toHaveCount(0);
  const escolhidas = form.getByTestId("destinos-selecionados");
  await expect(escolhidas).toContainText("3 áreas selecionadas");
  for (const a of ["HMTJ/HEAL/GEPES", "HMTJ/HEAL/DITEC", "HMTJ/HCRI/GEMOD"]) await expect(escolhidas).toContainText(a);

  // Remover sem buscar de novo, e marcar outra vez.
  await escolhidas.getByRole("button", { name: "Remover HMTJ/HEAL/DITEC" }).click();
  await expect(escolhidas).toContainText("2 áreas selecionadas");
  await busca.fill("ditec");
  await form.getByLabel("Enviar para HMTJ/HEAL/DITEC").check();
  await busca.fill("hcri");
  await form.getByRole("button", { name: "Encaminhar para 3 áreas" }).click();
  await expect(page.getByRole("status")).toHaveText(/^Processo enviado para /);

  // O que o banco gravou: as três áreas com providências abertas.
  await page.reload();
  const providencias = page.getByTestId("providencias");
  for (const a of ["HMTJ/HEAL/GEPES", "HMTJ/HEAL/DITEC", "HMTJ/HCRI/GEMOD"]) await expect(providencias).toContainText(a);
  await expect(page.getByTestId("andamento")).toContainText("HMTJ/HCRI/GEMOD, HMTJ/HEAL/DITEC e HMTJ/HEAL/GEPES");
});

test("Enter na busca de áreas não encaminha; vários retornos aguardados avisam quantos passam do prazo", async ({ page }) => {
  const assunto = `Conferência de escalas (teste ${sufixo})`;
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Solicitamos a conferência das escalas (texto fictício).");
  await page.getByLabel("Prazo em dias").fill("15");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  const urlProcesso = page.url();

  // Enter no campo de busca, com área marcada: nada é enviado.
  await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
  let form = page.getByRole("form", { name: "Encaminhar para outra área" });
  await form.getByLabel("Buscar área").fill("gepes");
  await form.getByLabel("Enviar para HMTJ/HEAL/GEPES").check();
  await form.getByLabel("Buscar área").press("Enter");
  await page.waitForTimeout(800);
  await expect(form).toBeVisible();
  await expect(form.getByTestId("destinos-selecionados")).toContainText("1 área selecionada");
  expect(page.url()).toBe(urlProcesso);
  await page.reload();
  await expect(page.getByTestId("providencias").filter({ visible: true })).not.toContainText("HMTJ/HEAL/GEPES");

  // Dois retornos pedidos, mantendo aberto: GEPES dentro do prazo do órgão, DITEC muito depois dele.
  for (const [termo, area, dias] of [
    ["gepes", "HMTJ/HEAL/GEPES", 3],
    ["ditec", "HMTJ/HEAL/DITEC", 60],
  ] as const) {
    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    form = page.getByRole("form", { name: "Encaminhar para outra área" });
    await form.getByLabel("Buscar área").fill(termo);
    await form.getByLabel(`Enviar para ${area}`).check();
    await form.getByLabel("Retorno programado").fill(daquiA(dias));
    await form.getByLabel(/Manter aberto na minha área/).check();
    await form.getByRole("button", { name: "Encaminhar para 1 área" }).click();
    await expect(page.getByRole("status")).toHaveText(/^Processo enviado para /);
  }

  // Início, contador "Aguardando": uma linha só; o mais próximo (GEPES) em destaque, e o aviso
  // vem do retorno da DITEC, que não é o mais próximo.
  await page.goto("/");
  await page.locator('[data-contador="aguardando"]').click();
  await expect(page).toHaveURL(/filtro=aguardando/);
  const item = visivel(page, "lista-pendencias").locator("li", { hasText: assunto });
  await expect(item).toHaveCount(1);
  await expect(item.getByTestId("aguardando")).toContainText("Aguardando HMTJ/HEAL/GEPES");
  await expect(item.getByTestId("aguardando")).toContainText("e mais 1 área");
  await expect(item.getByTestId("retorno-depois-do-prazo")).toHaveText(
    "1 de 2 áreas aguardadas tem retorno depois do prazo do órgão.",
  );
});

test("busca do cabeçalho mantém a área resolvida pela tela, mesmo sem ?como= (Marta na DIREX)", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  // Sem ?como=, o Controle abre na DIREX (área em que ela atua), não na administração.
  await page.goto("/processos");
  // Marta só atua na DIREX (o perfil de administração não tem área), então não há seletor:
  // o contexto do cabeçalho do Controle mostra a área resolvida.
  await expect(page).not.toHaveURL(/como=/);
  await expect(
    page.getByRole("heading", { name: "Controle de Processos" }).filter({ visible: true }).locator("xpath=preceding-sibling::p"),
  ).toHaveText("HMTJ/DIREX");
  await page.getByLabel("Buscar em todos os processos").fill("2026");
  await page.getByLabel("Buscar em todos os processos").press("Enter");
  await expect(page).toHaveURL(/\/pesquisa\?.*como=[0-9a-f-]{36}/);
  const consultar = page.getByRole("navigation", { name: "Consultar como" }).filter({ visible: true });
  await expect(consultar.getByRole("link", { name: "HMTJ/DIREX", exact: true })).toHaveAttribute("aria-current", "true");
});
