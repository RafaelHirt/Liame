import { expect, type Page, test } from "@playwright/test";

// Editor de documentos em tela cheia (docs/PLANO-documentos.md): seção, alíneas e tabela com a
// pergunta de linhas e colunas; Ctrl+S salva sem fechar; "Salvar e sair" guarda a minuta, que
// reabre com a formatação; "Consultar processo" abre ao lado; conexão instável não perde texto
// nem sobrescreve outra aba. Processos novos, dados fictícios.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const ROBERTO = "60000000-0000-4000-8000-000000000004"; // HMTJ/HEAL/GEFIN
const sufixo = Date.now().toString(36);

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

async function iniciar(page: Page, assunto: string) {
  await page.goto(`/processos/novo?como=${ROBERTO}`);
  await page.locator('input[name="assunto"]').filter({ visible: true }).fill(assunto);
  await page.getByRole("button", { name: "Iniciar processo" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
}

async function novoDespacho(page: Page) {
  await page.getByTestId("incluir-documento").filter({ visible: true }).click();
  const escolha = page.getByRole("dialog", { name: "Incluir documento" });
  await escolha.getByRole("radio", { name: /^Despacho/ }).check();
  await escolha.getByRole("button", { name: "Abrir editor" }).click();
  const editor = page.getByTestId("editor-minuta");
  return { editor, texto: editor.getByRole("textbox", { name: "Texto: Despacho" }) };
}

test("seção, alíneas e tabela; Ctrl+S salva sem fechar; Salvar e sair; reabre com a formatação; consulta o processo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "roberto@hmtj.liame.test");
  await iniciar(page, `Editor completo ${sufixo}`);
  const { editor, texto } = await novoDespacho(page);

  await texto.pressSequentially("Objeto");
  await texto.press("Enter");
  await editor.getByRole("button", { name: "a)" }).click();
  await texto.pressSequentially("Primeira alínea");
  // a) troca o estilo da lista toda: "Objeto" e a nova linha viram alíneas.
  await expect(texto.locator('ol[data-formato="a"] li')).toHaveCount(2);
  await texto.press("Enter");
  await editor.getByRole("button", { name: "Sem número" }).click();
  await editor.getByRole("button", { name: "Seção" }).click();
  await page.keyboard.type("Valores");
  await texto.press("Enter");
  await editor.getByRole("button", { name: "Tabela" }).click();
  const pergunta = page.getByRole("dialog", { name: "Inserir tabela" });
  await pergunta.getByLabel("Linhas").fill("2");
  await pergunta.getByLabel("Colunas").fill("4");
  await pergunta.getByRole("button", { name: "Inserir" }).click();
  await expect(texto.locator("table tr")).toHaveCount(2);
  await expect(texto.locator("table tr").first().locator("th, td")).toHaveCount(4);
  await page.keyboard.type("Valor");
  await expect(texto.getByRole("heading", { name: "Valores" })).toBeVisible();

  await editor.getByLabel("Assunto").fill(`Editor ${sufixo}`);
  await page.keyboard.press("Control+s");
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo");
  await expect(editor).toBeVisible(); // Ctrl+S não fecha

  // Consultar o processo: abre o painel ao lado sem mexer no texto.
  await editor.getByRole("button", { name: "Consultar processo" }).click();
  await expect(editor.getByRole("complementary", { name: "Consultar processo" })).toContainText("Ainda não há documentos no processo.");

  await editor.getByRole("button", { name: "Salvar e sair" }).click();
  await expect(editor).toBeHidden();
  // I6 da reauditoria: a lista mostra a última gravação sem recarregar a página…
  await expect(page.getByText("Nada foi salvo")).toHaveCount(0);
  const minuta = page.getByTestId("minuta").filter({ visible: true }).first();
  await expect(minuta).toContainText(`Editor ${sufixo}`);
  await minuta.getByRole("button", { name: "Continuar editando" }).click();
  const reaberto = page.getByTestId("editor-minuta").getByRole("textbox", { name: "Texto: Despacho" });
  await expect(reaberto.locator("table tr")).toHaveCount(2);
  await expect(reaberto.locator('ol[data-formato="a"] li')).toHaveCount(2);
  // …e o banco confirma (recarrega e abre de novo).
  await page.getByTestId("editor-minuta").getByRole("button", { name: "Salvar e sair" }).click();
  await expect(page.getByTestId("editor-minuta")).toBeHidden();
  await page.reload();
  const deNovo = page.getByTestId("minuta").filter({ visible: true }).first();
  await expect(deNovo).toContainText(`Editor ${sufixo}`);
  await deNovo.getByRole("button", { name: "Continuar editando" }).click();
  await expect(reaberto.locator("table tr")).toHaveCount(2);
  await expect(reaberto.locator('ol[data-formato="a"] li')).toHaveCount(2);
  await expect(reaberto.getByRole("heading", { name: "Valores" })).toBeVisible();
  await expect(page.getByTestId("editor-minuta").getByLabel("Assunto")).toHaveValue(`Editor ${sufixo}`);
});

test("I2 da reauditoria: Salvar e sair durante o primeiro salvamento automático lento grava uma única minuta com o texto todo", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "roberto@hmtj.liame.test");
  await iniciar(page, `Primeiro salvamento lento ${sufixo}`);
  const { editor, texto } = await novoDespacho(page);
  await editor.getByLabel("Assunto").fill(`Lento ${sufixo}`);

  // A primeira gravação chega ao servidor, mas a resposta demora 4 segundos para voltar.
  let atrasar = true;
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (atrasar && r.method() === "POST" && r.headers()["next-action"]) {
      atrasar = false;
      const resposta = await route.fetch();
      await new Promise((ok) => setTimeout(ok, 4000));
      await route.fulfill({ response: resposta });
      return;
    }
    await route.fallback();
  });
  await texto.pressSequentially("Parte um.");
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvando");
  await texto.pressSequentially(" Parte dois.");
  await editor.getByRole("button", { name: "Salvar e sair" }).click();
  await expect(editor).toBeHidden({ timeout: 15000 });
  await expect(page.getByText("Nada foi salvo")).toHaveCount(0);

  await page.reload();
  const minutas = page.getByTestId("minuta").filter({ visible: true });
  await expect(minutas).toHaveCount(1);
  await minutas.first().getByRole("button", { name: "Continuar editando" }).click();
  await expect(page.getByTestId("editor-minuta").getByRole("textbox", { name: "Texto: Despacho" })).toHaveText("Parte um. Parte dois.");
});

test("conexão instável: a resposta se perde duas vezes, a pessoa continua escrevendo e a edição mais recente é salva; outra aba fica protegida", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "roberto@hmtj.liame.test");
  await iniciar(page, `Conexão instável ${sufixo}`);
  const endereco = page.url();
  const { editor, texto } = await novoDespacho(page);
  const salvar = () => page.keyboard.press("Control+s");
  await texto.pressSequentially("Primeira versão.");
  await salvar();
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo às");

  // O servidor recebe e grava, mas a resposta não chega ao navegador (as próximas N gravações).
  let perder = 0;
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (perder > 0 && r.method() === "POST" && r.headers()["next-action"]) {
      perder--;
      await route.fetch();
      await route.abort();
      return;
    }
    await route.fallback();
  });
  perder = 2;
  for (const trecho of [" Segunda.", " Terceira."]) {
    await texto.press("Control+End");
    await page.keyboard.type(trecho);
    await salvar();
    await expect(editor.getByRole("alert")).toContainText("O texto continua aqui.");
  }
  // Conexão de volta: grava por cima das próprias gravações perdidas.
  await texto.press("Control+End");
  await page.keyboard.type(" Quarta.");
  await salvar();
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo às");
  await editor.getByRole("button", { name: "Salvar e sair" }).click();
  await expect(page.getByTestId("minuta").filter({ visible: true })).toHaveCount(1);

  // Mais uma resposta perdida; enquanto isso, outra aba da mesma pessoa grava outro texto.
  await page.getByTestId("minuta").filter({ visible: true }).getByRole("button", { name: "Continuar editando" }).click();
  const aberto = page.getByTestId("editor-minuta");
  const textoAberto = aberto.getByRole("textbox", { name: "Texto: Despacho" });
  await expect(textoAberto).toContainText("Primeira versão. Segunda. Terceira. Quarta.");
  perder = 1;
  await textoAberto.press("Control+End");
  await page.keyboard.type(" Quinta.");
  await salvar();
  await expect(aberto.getByRole("alert")).toContainText("O texto continua aqui.");
  const aba = await page.context().newPage();
  await aba.goto(endereco);
  await aba.getByTestId("minuta").filter({ visible: true }).getByRole("button", { name: "Continuar editando" }).click();
  const outra = aba.getByTestId("editor-minuta").getByRole("textbox", { name: "Texto: Despacho" });
  await outra.press("Control+End");
  await aba.keyboard.type(" Da outra aba.");
  await aba.keyboard.press("Control+s");
  await expect(aba.getByTestId("editor-minuta").getByTestId("rodape-editor")).toContainText("Salvo às");
  await aba.close();
  // A primeira aba tenta de novo: recusa e avisa; o texto dela continua na tela, nada é sobrescrito.
  await salvar();
  await expect(aberto.getByRole("alert")).toContainText("Outra pessoa da área criou, alterou ou excluiu esta minuta");
  await expect(textoAberto).toContainText("Quinta.");
  await page.unroute("**/*");
});
