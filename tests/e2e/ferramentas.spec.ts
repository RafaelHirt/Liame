import { expect, type Page, test } from "@playwright/test";

// Fase 2.2 · Ferramentas da área (precisam do Supabase local). Roda depois de estrutura.spec.ts
// (que troca a diretoria da HEAL: o Carlos vai para a nova, com os processos abertos na antiga).
// Usa só processos do seed e não conclui nem envia nada, para não afetar tramitacao.spec.ts.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const METAS = "Relatório de metas quantitativas do 3º trimestre";
const MANUTENCAO = "Esclarecimentos sobre despesas com manutenção predial";
const INVENTARIO = "Inventário de equipamentos de imagem";
const sufixo = Date.now() % 100000;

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

/** Abre um processo pela Pesquisa (busca pelo assunto). */
async function abrir(page: Page, assunto: string) {
  await page.goto(`/pesquisa?filtro=todos&q=${encodeURIComponent(assunto)}`);
  await page.locator("tr", { hasText: assunto }).getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
}

test.describe.serial("ferramentas da área", () => {
  const marcador = `Aguardando SES ${sufixo}`;
  const grupo = `Auditoria ${sufixo}`;

  test("área cria marcador e grupo de acompanhamento", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Marcadores" }).click();
    await page.getByLabel("Nome do novo marcador").fill(marcador);
    await page.getByText("Amarelo").last().click();
    await page.getByRole("button", { name: "Criar marcador" }).click();
    await expect(page.getByRole("status")).toHaveText("Marcador criado.");
    await expect(page.locator(`[data-marcador-gestao="${marcador}"]`)).toBeVisible();
    await tela(page, "20-marcadores");

    await page.goto("/acompanhamento");
    await page.getByLabel("Nome do novo grupo").fill(grupo);
    await page.getByRole("button", { name: "Criar grupo" }).click();
    await expect(page.getByRole("status")).toHaveText("Grupo criado.");
    await expect(page.locator(`[data-grupo="${grupo}"]`)).toBeVisible();
  });

  test("no processo: anotação, marcador e acompanhamento, só para a área", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await abrir(page, METAS);

    const anotacao = page.getByRole("form", { name: "Anotação da área" });
    await expect(page.getByTestId("anotacao")).toContainText("Não registre dados pessoais ou de saúde");
    await anotacao.getByLabel("Texto da anotação").fill("Cobrar planilha da GAS antes de sexta (teste).");
    await anotacao.getByLabel("Prioridade (alerta no Controle)").check();
    await anotacao.getByRole("button", { name: "Salvar anotação" }).click();
    await expect(page.getByTestId("anotacao")).toContainText("Por Juliana Costa");
    await expect(page.getByRole("form", { name: "Anotação da área" }).getByLabel("Texto da anotação")).toHaveValue(
      "Cobrar planilha da GAS antes de sexta (teste).",
    );
    // A anotação nunca vai para o andamento.
    await expect(page.getByTestId("andamento")).not.toContainText("Cobrar planilha");

    const marcar = page.getByRole("form", { name: "Aplicar marcador" });
    await marcar.getByLabel("Marcador", { exact: true }).selectOption({ label: marcador });
    await marcar.getByLabel("Texto do marcador").fill("ofício enviado");
    await marcar.getByRole("button", { name: "Marcar" }).click();
    // O histórico repete o selo: confere o da marcação atual (o primeiro).
    await expect(page.getByTestId("marcadores-processo").locator(`[data-marcador="${marcador}"]`).first()).toContainText("ofício enviado");
    await expect(page.getByTestId("historico-marcadores")).toContainText("Juliana Costa marcou");

    const acompanhar = page.getByRole("form", { name: "Acompanhar processo" });
    await acompanhar.getByLabel("Grupo", { exact: true }).selectOption({ label: grupo });
    await acompanhar.getByRole("button", { name: "Acompanhar" }).click();
    await expect(page.getByTestId("acompanhamento")).toContainText(`no grupo ${grupo}`);
    await tela(page, "21-ferramentas-no-processo");

    // Controle: selo do marcador, filtro e alerta da anotação prioritária.
    await page.goto("/processos");
    await expect(page.getByTestId("alerta-anotacao")).toBeVisible();
    await page.getByTestId("filtro-marcador").getByRole("link", { name: new RegExp(marcador) }).click();
    await expect(page.locator("[data-nup]", { hasText: METAS })).toBeVisible();
    await expect(page.locator("[data-nup]", { hasText: METAS }).locator(`[data-marcador="${marcador}"]`)).toBeVisible();

    await page.goto("/acompanhamento");
    await expect(page.getByTestId("acompanhados")).toContainText(METAS);
  });

  test("outra área vê o processo, mas não a anotação nem os marcadores da GEMOD", async ({ page }) => {
    await entrar(page, "carlos@hmtj.liame.test");
    await abrir(page, METAS);
    await expect(page.getByTestId("anotacao")).not.toContainText("Cobrar planilha");
    await expect(page.getByTestId("marcadores-processo")).not.toContainText(marcador);
    await expect(page.getByTestId("acompanhamento")).toContainText("A área não acompanha este processo.");
  });

  test("modelo na minuta: preenche, e com texto pergunta antes de inserir ou substituir", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await abrir(page, METAS);
    const nup = (await page.getByTestId("nup").textContent()) ?? "";
    await page.getByRole("button", { name: /^Elaborar despacho/ }).click();
    const form = page.getByRole("form", { name: "Elaborar despacho" });
    const texto = form.getByLabel("Texto do despacho");
    await texto.fill("");
    await form.getByLabel("Modelo de despacho").selectOption({ label: "Encaminhamento para providências (da entidade)" });
    await form.getByRole("button", { name: "Usar modelo" }).click();
    await expect(texto).toHaveValue(new RegExp(`processo ${nup.replace(".", "\\.")}, a HMTJ/HEAL/GEMOD informa`));
    await expect(texto).toHaveValue(/Juliana Costa/);
    await expect(texto).not.toHaveValue(/\{\{/);

    // Com texto na minuta: cancelar não mexe; substituir pede confirmação.
    await texto.fill("Texto já escrito.");
    await form.getByRole("button", { name: "Usar modelo" }).click();
    const escolha = form.getByRole("group", { name: "A minuta já tem texto" });
    await escolha.getByRole("button", { name: "Cancelar" }).click();
    await expect(texto).toHaveValue("Texto já escrito.");
    await form.getByRole("button", { name: "Usar modelo" }).click();
    await escolha.getByRole("button", { name: "Substituir o texto" }).click();
    await escolha.getByRole("button", { name: "Sim, substituir" }).click();
    await expect(texto).toHaveValue(/Em atenção ao/);
    await tela(page, "22-modelo-na-minuta");
  });

  test("diretoria relaciona dois processos e desfaz; fica no andamento dos dois", async ({ page }) => {
    await entrar(page, "carlos@hmtj.liame.test");
    await abrir(page, INVENTARIO);
    const nupInventario = (await page.getByTestId("nup").textContent()) ?? "";
    await abrir(page, MANUTENCAO);
    const rel = page.getByRole("form", { name: "Relacionar processo" });
    await rel.getByLabel("Número do processo a relacionar").fill(nupInventario);
    await rel.getByRole("button", { name: "Relacionar" }).click();
    await expect(page.locator(`[data-relacionado="${nupInventario}"]`)).toBeVisible();
    await expect(page.getByTestId("andamento")).toContainText(`Relacionado ao processo ${nupInventario}.`);

    // Navegação por clique (como a pessoa faz): o link leva ao outro processo, mantendo o perfil.
    // A navegação no cliente deixa a página anterior montada (oculta): confere só o que está visível.
    const link = page.locator(`[data-relacionado="${nupInventario}"]`).getByRole("link");
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^\/processos\/[0-9a-f-]{36}\?como=[0-9a-f-]{36}$/);
    await link.click();
    await expect(page).toHaveURL(href ?? "");
    await expect(page.getByRole("heading", { name: INVENTARIO })).toBeVisible();
    await expect(page.getByTestId("nup").filter({ visible: true })).toHaveText(nupInventario);
    await page.locator("#andamento > summary").filter({ visible: true }).click(); // andamento fechado por padrão (pacote UX)
    await expect(page.getByTestId("andamento").filter({ visible: true })).toContainText("Relacionado ao processo");

    // E pelo endereço do link (carregamento completo).
    await page.goto(href ?? "/");
    await expect(page.getByRole("heading", { name: INVENTARIO })).toBeVisible();
    await expect(page.getByTestId("andamento")).toContainText("Relacionado ao processo");
    await page.getByTestId("relacionados").getByRole("button", { name: "Desfazer" }).click();
    await expect(page.getByTestId("relacionados")).toContainText("Nenhum processo relacionado.");
    await expect(page.getByTestId("andamento")).toContainText("Desfeito o vínculo com o processo");
  });

  test("quem tem dois perfis navega sem trocar de área: Controle → abrir → receber → agir (DIREX)", async ({ page }) => {
    // A GEMOD inicia um processo e o envia à DIREX, mantendo-o aberto na própria área.
    const assunto = `Consulta à direção executiva (teste ${sufixo})`;
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto("/processos/novo");
    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Nº do documento").fill(`Ofício nº ${sufixo}/2026`);
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill("Solicitamos manifestação da direção executiva (texto fictício).");
    await page.getByLabel("Dias úteis").check();
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    const nup = (await page.getByTestId("nup").textContent()) ?? "";
    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    const enviar = page.getByRole("form", { name: "Encaminhar para outra área" });
    await enviar.getByLabel("Enviar para HMTJ/DIREX").check();
    await enviar.getByLabel(/Manter aberto na minha área/).check();
    await enviar.getByRole("button", { name: /^Encaminhar para \d+ áreas?$/ }).click();
    await expect(page.getByRole("status")).toHaveText(/^Processo enviado para /);

    // Marta (administração e DIREX): o Controle abre na DIREX; o processo está em vermelho.
    await page.context().clearCookies(); // encerra a sessão da Juliana
    await entrar(page, "marta@hmtj.liame.test");
    await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Processos", exact: true }).click(); // pacote UX: Controle é a aba principal de Processos
    const linha = page.getByTestId("recebidos").filter({ visible: true }).locator(`[data-nup="${nup}"]`);
    await expect(linha).toHaveAttribute("data-recebido", "nao");
    // Abrir pelo clique leva o perfil da DIREX (não cai no perfil da administração) e o
    // endereço de volta (o mesmo Controle).
    await linha.getByRole("link", { name: nup }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}\?como=[0-9a-f-]{36}&volta=/);
    const comoNoProcesso = new URL(page.url()).searchParams.get("como");
    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    const areaAtual = page.getByRole("navigation", { name: "Área em que estou" }).filter({ visible: true });
    await expect(areaAtual.getByRole("link", { name: "HMTJ/DIREX" })).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("sem-area").filter({ visible: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Concluir nesta área" })).toBeVisible();

    // Voltar pelo link mantém a DIREX, e o processo já aparece como recebido.
    await page.getByRole("link", { name: "← Controle de Processos" }).click();
    await expect(page).toHaveURL(new RegExp(`/processos\\?como=${comoNoProcesso}`));
    const recebida = page.getByTestId("recebidos").filter({ visible: true }).locator(`[data-nup="${nup}"]`);
    await expect(recebida).toHaveAttribute("data-recebido", "sim");

    // Agir na DIREX: abre de novo pelo clique e conclui a parte da área.
    await recebida.getByRole("link", { name: nup }).click();
    await expect(page).toHaveURL(new RegExp(`como=${comoNoProcesso}&volta=`));
    await page.getByRole("button", { name: "Concluir nesta área" }).click();
    await expect(page.getByRole("status").filter({ visible: true })).toHaveText("Registrado.");
    await page.locator("#andamento > summary").filter({ visible: true }).click(); // andamento fechado por padrão (pacote UX)
    await expect(page.getByTestId("andamento").filter({ visible: true })).toContainText("Concluído nesta área.");
    await tela(page, "24-perfil-preservado");
  });

  test("quem tem dois perfis consulta como cada um: a DIREX não vê os processos da HEAL", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await page.goto("/pesquisa?filtro=todos");
    const seletor = page.getByRole("navigation", { name: "Consultar como" });
    await expect(seletor).toBeVisible();
    await expect(page.locator("tr", { hasText: METAS })).toBeVisible();
    await seletor.getByRole("link", { name: "HMTJ/DIREX" }).click();
    // Na DIREX, só o que passou por ela (o processo enviado no teste anterior), não os da HEAL.
    await expect(page).toHaveURL(/como=/);
    await expect(page.locator("tr", { hasText: "Consulta à direção executiva" }).filter({ visible: true })).toBeVisible();
    await expect(page.locator("tr", { hasText: METAS }).filter({ visible: true })).toHaveCount(0);
    await tela(page, "23-perfil-em-uso");
  });
});
