import { expect, type Page, test } from "@playwright/test";

// Figma etapa 2 · Editor em tela inteira (precisa do Supabase local). Usa um processo novo da
// GEMOD (dados fictícios), para não mexer nos processos do seed.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const sufixo = Date.now() % 100000;

async function tela(page: Page, nome: string, inteira = true) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: inteira });
}

async function entrar(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/$/);
}

test("editor: escreve na folha com seção, numeração, alíneas e tabela; salva sem fechar; o despacho finalizado mantém a formatação", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "juliana@hmtj.liame.test");
  const assunto = `Editor de documentos (teste ${sufixo})`;
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício para o teste do editor.");
  await page.getByLabel("Prazo em dias").fill("10");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();

  await page.getByRole("button", { name: /^Elaborar despacho/ }).click();
  const form = page.getByRole("form", { name: "Elaborar despacho" });
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();

  const editor = page.getByRole("dialog", { name: "Editor: Despacho" });
  await expect(editor).toBeVisible();
  await expect(editor.getByTestId("folha")).toContainText("GEMOD");
  const texto = editor.getByRole("textbox", { name: "Texto: Despacho" });
  await texto.click();
  const barra = editor.getByRole("toolbar", { name: "Formatação" });

  await barra.getByRole("button", { name: "Seção", exact: true }).click();
  await page.keyboard.type("Análise do pedido");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Após conferência dos documentos fictícios, a área registra:");
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "1. Numeração" }).click();
  await page.keyboard.type("As planilhas estão completas.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Faltam dois anexos:");
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "Subitem →" }).click();
  await barra.getByRole("button", { name: "a) Alíneas" }).click();
  await page.keyboard.type("relatório de metas;");
  await page.keyboard.press("Enter");
  await page.keyboard.type("comprovante de envio.");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "Seção", exact: true }).click();
  await page.keyboard.type("Quadro de pendências");
  await page.keyboard.press("Enter");
  // Os comandos da tabela só aparecem dentro de uma célula.
  await expect(barra.getByRole("group", { name: "Tabela" })).toHaveCount(0);
  await barra.getByRole("button", { name: "Inserir tabela" }).click();
  await expect(barra.getByRole("group", { name: "Tabela" })).toBeVisible();
  await page.keyboard.type("Item");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Situação");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Prazo");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Anexo 1");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Pendente");
  await page.keyboard.press("Tab");
  await page.keyboard.type("5 dias");

  // Sumário com busca de seção.
  const sumario = editor.getByRole("complementary", { name: "Sumário e dados do documento" });
  await expect(sumario.getByRole("button", { name: "Análise do pedido" })).toBeVisible();
  await sumario.getByLabel("Buscar seção").fill("quadro");
  await expect(sumario.getByRole("button", { name: "Análise do pedido" })).toHaveCount(0);
  await expect(sumario.getByRole("button", { name: "Quadro de pendências" })).toBeVisible();
  await sumario.getByLabel("Buscar seção").fill("");
  await expect(editor.getByText("Mudanças sem salvar")).toBeVisible();
  await tela(page, "54-editor-na-folha", false);

  // Lista numerada pela digitação ("1. " + espaço), com a numeração padrão (I1 da auditoria).
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. Encaminhar à diretoria.");
  await expect(texto.locator("ol").last()).toContainText("Encaminhar à diretoria.");

  // Sem conexão: o salvamento falha, avisa e o texto continua no editor; com a conexão de volta,
  // salvar de novo funciona (S2).
  await page.context().setOffline(true);
  await editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("O texto continua aqui: tente salvar de novo.");
  await expect(texto).toContainText("Encaminhar à diretoria.");
  await page.context().setOffline(false);

  // Salvar grava a mesma minuta e o editor continua aberto.
  await editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(editor.getByRole("status")).toHaveText("Salvo.");
  await expect(editor).toBeVisible();
  await expect(editor.getByText("Mudanças sem salvar")).toHaveCount(0);

  await editor.getByRole("button", { name: "Prévia do documento" }).click();
  await expect(editor.getByRole("toolbar", { name: "Formatação" })).toHaveCount(0);
  await expect(editor.getByTestId("folha").locator("ol[data-formato='a'] li")).toHaveCount(2);
  await editor.getByRole("button", { name: "Focar no texto" }).click();
  await editor.getByLabel("Escala").selectOption("125");
  await tela(page, "55-editor-previa-foco", false);
  await editor.getByRole("button", { name: "Prévia do documento" }).click();

  // Fechar sem mudanças: não pergunta, e o foco volta para o botão que abriu o editor (S2).
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  await expect(editor).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Escrever na folha (com formatação)" })).toBeFocused();
  await expect(form.getByLabel("Texto do despacho")).toHaveValue(/1\. As planilhas estão completas\./);
  await expect(form.getByLabel("Texto do despacho")).toHaveValue(/a\) relatório de metas;/);

  // Reabrir traz a formatação salva; uma mudança sem salvar faz o × perguntar.
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
  await expect(editor.locator("table")).toBeVisible();
  // Só abrir a minuta salva (que voltou do banco) não conta como mudança (I4).
  await expect(editor.getByText("Mudanças sem salvar")).toHaveCount(0);
  // O foco do teclado fica dentro do editor a cada Tab e Shift+Tab (S2; S3 da reauditoria).
  const dentro = () => editor.evaluate((el) => el.contains(document.activeElement));
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    expect(await dentro(), `Tab ${i + 1}`).toBe(true);
  }
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await dentro(), `Shift+Tab ${i + 1}`).toBe(true);
  }
  await editor.getByRole("textbox", { name: "Texto: Despacho" }).press("End");
  await page.keyboard.type(" (revisar)");
  let perguntou = false;
  page.once("dialog", (d) => {
    perguntou = true;
    void d.dismiss();
  });
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  expect(perguntou).toBe(true);
  await expect(editor).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  await expect(editor).toHaveCount(0);

  // Finalizado, o despacho entra no processo com a formatação.
  await form.getByRole("button", { name: "Finalizar despacho" }).click();
  await expect(page.getByRole("status")).toHaveText("Despacho finalizado e incluído no processo.");
  await page.getByRole("link", { name: /Despacho/ }).first().click();
  const doc = page.getByTestId("texto-documento");
  await expect(doc.getByRole("heading", { name: "Análise do pedido" })).toBeVisible();
  await expect(doc.locator("ol[data-formato='a'] li")).toHaveCount(2);
  await expect(doc.locator("table td", { hasText: "Pendente" })).toBeVisible();
  await tela(page, "56-despacho-formatado");
});

const PERFIL_CARLOS = "60000000-0000-4000-8000-000000000002"; // diretor fictício (HEAL · DIR)

test("ofício de resposta formatado, do começo à conclusão: cabeçalho em negrito trocado pelos campos; tabela e seção ficam no documento", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "carlos@hmtj.liame.test");
  // Processo fictício próprio (o do seed não é respondido).
  const assunto = `Ofício formatado (teste ${sufixo})`;
  await page.goto(`/processos/novo?como=${PERFIL_CARLOS}`);
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício para o teste da resposta formatada.");
  await page.getByLabel("Prazo em dias").fill("10");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();

  await page.getByRole("button", { name: /^Responder ao órgão/ }).click();
  const form = page.getByRole("form", { name: "Responder ao órgão" });
  const textoCaixa = form.getByLabel("Texto do ofício de resposta");
  await textoCaixa.fill("");
  await form.getByLabel("Área destinatária no órgão (opcional)").fill("COFIN · Coordenação Financeira");
  await form.getByLabel("Número do processo no órgão").fill("42");

  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
  const editor = page.getByRole("dialog", { name: "Editor: Ofício de resposta" });
  const texto = editor.getByRole("textbox", { name: "Texto: Ofício de resposta" });
  const barra = editor.getByRole("toolbar", { name: "Formatação" });
  // Cabeçalho em duas linhas com Shift+Enter (um parágrafo só), todo em negrito (I1 da reauditoria).
  await texto.locator("p").nth(1).click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Shift+Enter");
  await expect(texto.locator("p").first().locator("br")).toHaveCount(1);
  await texto.locator("p").first().click({ clickCount: 3 });
  await page.keyboard.press("Control+b");
  await expect(texto.locator("p").first().locator("strong").first()).toHaveText(/^Área destinatária/);
  await expect(texto.locator("p").first().locator("strong").last()).toContainText("Processo no órgão");
  await texto.press("Control+End");
  await barra.getByRole("button", { name: "Seção", exact: true }).click();
  await page.keyboard.type("Resposta fictícia");
  await page.keyboard.press("Enter");
  // Negrito em duas linhas (Shift+Enter): salva normalmente (I1 da reauditoria).
  await barra.getByTitle(/^Negrito/).click();
  await page.keyboard.type("Primeira linha em negrito");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Segunda linha em negrito");
  await barra.getByTitle(/^Negrito/).click();
  await page.keyboard.press("Enter");
  await barra.getByRole("button", { name: "Inserir tabela" }).click();
  await page.keyboard.type("Documento");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Situação");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Prazo");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Relatório");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Enviado");
  await editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(editor.getByRole("status")).toHaveText("Salvo.");
  await expect(editor.locator("strong", { hasText: "Área destinatária" })).toBeVisible();
  await editor.getByRole("button", { name: "Fechar o editor" }).click();

  // Muda só o número pelos campos: a linha muda e a formatação acompanha (cabeçalho em negrito).
  await form.getByLabel("Número do processo no órgão").fill("43");
  await expect(textoCaixa).toHaveValue(/^Área destinatária: .*\nProcesso no órgão: incluir no processo nº 43\n\nResposta fictícia\n/);
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
  await expect(editor.locator("table td", { hasText: "Enviado" })).toBeVisible();
  await expect(editor.getByRole("heading", { name: "Resposta fictícia" })).toBeVisible();
  await expect(editor.locator("strong", { hasText: "Área destinatária" })).toBeVisible();
  await expect(editor.locator("strong", { hasText: "incluir no processo nº 43" })).toBeVisible();
  await expect(texto.locator("p").first().locator("br")).toHaveCount(1);
  await expect(editor.getByText("Mudanças sem salvar")).toHaveCount(0);
  await tela(page, "57-oficio-formatado-cabecalho", false);
  await editor.getByRole("button", { name: "Fechar o editor" }).click();

  // Muda de novo e conclui direto pela caixa: a resposta leva a formatação com o cabeçalho novo.
  await form.getByLabel("Número do processo no órgão").fill("44");
  await form.getByRole("button", { name: "Registrar resposta e concluir" }).click();
  await expect(page.getByRole("status")).toHaveText("Resposta registrada. Processo concluído.");
  await page.getByRole("link", { name: /Ofício nº/ }).first().click();
  const doc = page.getByTestId("texto-documento");
  await expect(doc).toContainText("incluir no processo nº 44");
  await expect(doc).not.toContainText("nº 43");
  await expect(doc.locator("strong", { hasText: "Área destinatária" })).toBeVisible();
  // A linha trocada continua em negrito e o cabeçalho continua em duas linhas com Shift+Enter (S1 da conferência).
  await expect(doc.locator("strong", { hasText: "incluir no processo nº 44" })).toBeVisible();
  await expect(doc.locator("p").first().locator("br")).toHaveCount(1);
  await expect(doc.getByRole("heading", { name: "Resposta fictícia" })).toBeVisible();
  await expect(doc.locator("table td", { hasText: "Enviado" })).toBeVisible();
  await expect(doc.locator("strong", { hasText: "Segunda linha em negrito" })).toBeVisible();
  await tela(page, "58-oficio-respondido-formatado");
});

test("conexão instável: a resposta se perde duas vezes, a pessoa continua escrevendo e a edição mais recente é salva; outra aba fica protegida", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await entrar(page, "carlos@hmtj.liame.test");
  const assunto = `Conexão instável (teste ${sufixo})`;
  await page.goto(`/processos/novo?como=${PERFIL_CARLOS}`);
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Texto fictício para o teste de conexão.");
  await page.getByLabel("Prazo em dias").fill("10");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  const endereco = page.url();

  const abrir = async (p: Page) => {
    await p.getByRole("button", { name: /^Responder ao órgão/ }).click();
    const form = p.getByRole("form", { name: "Responder ao órgão" });
    await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
    const editor = p.getByRole("dialog", { name: "Editor: Ofício de resposta" });
    return { form, editor, texto: editor.getByRole("textbox", { name: "Texto: Ofício de resposta" }) };
  };
  const { form, editor, texto } = await abrir(page);
  const salvar = () => editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await texto.press("Control+End");
  await page.keyboard.type("Primeira versão.");
  await salvar();
  await expect(editor.getByRole("status")).toHaveText("Salvo.");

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
    await expect(editor.getByRole("alert")).toContainText("O texto continua aqui: tente salvar de novo.");
  }
  // Conexão de volta: a pessoa escreve mais e salva; grava por cima das próprias gravações perdidas.
  await texto.press("Control+End");
  await page.keyboard.type(" Quarta.");
  await salvar();
  await expect(editor.getByRole("status")).toHaveText("Salvo.");
  await expect(editor.getByText("Mudanças sem salvar")).toHaveCount(0);
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  await expect(form.getByLabel("Texto do ofício de resposta")).toHaveValue(/Primeira versão\. Segunda\. Terceira\. Quarta\.$/);

  // Documento grande e válido (formatação perto de 1 MB): salva pelo percurso completo (I3 da reauditoria).
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
  const bytes = await texto.evaluate((el) => {
    // Marcas alternadas (o editor junta trechos vizinhos com as mesmas marcas): muitos bytes por letra.
    const marcas = [[{ type: "bold" }, { type: "italic" }, { type: "underline" }], [{ type: "italic" }, { type: "underline" }]];
    const paragrafo = (i: number) => ({ type: "paragraph", content: Array.from({ length: 12 }, (_, k) => ({ type: "text", text: k ? "ab " : `${i} `, marks: marcas[k % 2] })) });
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Documento fictício grande." }] }] as unknown[] };
    // Tamanho como o banco mede (JSON com espaço depois de ":" e ","), igual a tamanhoNoBanco.
    const medir = (v: unknown): number => {
      let n = 0;
      const contar = (x: unknown) => {
        if (Array.isArray(x)) {
          n += Math.max(0, x.length - 1);
          x.forEach(contar);
        } else if (x && typeof x === "object") {
          const vs = Object.values(x);
          n += vs.length + Math.max(0, vs.length - 1);
          vs.forEach(contar);
        }
      };
      contar(v);
      return new TextEncoder().encode(JSON.stringify(v)).length + n;
    };
    let tamanho = 0;
    while (tamanho < 960_000) {
      for (let k = 0; k < 10; k++) doc.content.push(paragrafo(doc.content.length));
      tamanho = medir(doc);
    }
    (el as unknown as { editor: { commands: { setContent: (c: unknown) => void } } }).editor.commands.setContent(doc);
    return medir((el as unknown as { editor: { getJSON: () => unknown } }).editor.getJSON());
  });
  expect(bytes).toBeGreaterThan(950_000);
  expect(bytes).toBeLessThan(1_000_000);
  await salvar();
  await expect(editor.getByRole("status")).toHaveText("Salvo.");
  await editor.getByRole("button", { name: "Fechar o editor" }).click();
  await expect(form.getByLabel("Texto do ofício de resposta")).toHaveValue(/^Documento fictício grande\.\n1 ab ab /);

  // Mais uma resposta perdida; enquanto isso, outra aba da mesma pessoa grava outro texto.
  await form.getByRole("button", { name: "Escrever na folha (com formatação)" }).click();
  perder = 1;
  await texto.press("Control+End");
  await page.keyboard.type(" Quinta.");
  await salvar();
  await expect(editor.getByRole("alert")).toContainText("O texto continua aqui: tente salvar de novo.");
  const aba = await page.context().newPage();
  await aba.goto(endereco);
  const outra = await abrir(aba);
  await outra.texto.press("Control+End");
  await aba.keyboard.type(" Da outra aba.");
  await outra.editor.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(outra.editor.getByRole("status")).toHaveText("Salvo.");
  await aba.close();
  // A primeira aba tenta de novo: recusa e avisa; o texto dela continua na tela, nada é sobrescrito.
  await salvar();
  await expect(editor.getByRole("alert")).toContainText("Outra pessoa da área criou, alterou ou excluiu esta minuta");
  await expect(texto).toContainText("Quinta.");
  await page.unroute("**/*");
});
