import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

// Pacote D, etapa 1: árvore do processo no estilo do SEI, invertida (último documento em cima, a
// raiz com o número do processo embaixo), e a raiz mostra em que áreas o processo está aberto.
// Pacote UX: pastas por mês (regras e bordas nos testes de unidade, src/lib/arvore.test.ts);
// aqui, 41 documentos reais em três meses. O processo interno nasce sem documento (mega pacote).
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const GEMOD_JULIANA = "60000000-0000-4000-8000-000000000003"; // área fictícia do seed
const METAS = "70000000-0000-4000-8000-000000000001"; // processo fictício do seed, com documentos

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
  // Processo fixo do seed (METAS, com documentos): "o primeiro da lista" muda conforme outros testes.
  await page.goto(`/processos/${METAS}?como=${GEMOD_JULIANA}`);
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

test("pacote UX: abas de Processos, menu curto, documento ampliado e Imprimir / PDF só com a folha", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  // Menu lateral: Processos no lugar de Controle, Iniciar, Retorno, Acompanhamento e Pesquisa
  // (a Pesquisa fica na busca do topo, sem aba).
  const menu = page.getByRole("navigation", { name: "Principal" });
  for (const antigo of ["Controle de Processos", "Iniciar processo", "Retorno programado", "Acompanhamento especial", "Pesquisa"]) {
    await expect(menu.getByRole("link", { name: antigo, exact: true })).toHaveCount(0);
  }
  await menu.getByRole("link", { name: "Processos", exact: true }).click();
  const abas = page.getByRole("navigation", { name: "Seções de processos" });
  await expect(abas.getByRole("link", { name: "Controle de Processos" })).toHaveAttribute("aria-current", "page");
  await expect(abas.getByRole("link", { name: "Pesquisa" })).toHaveCount(0);
  // S3 (auditoria do PR #25): com uma área escolhida de fato, a troca de aba a mantém.
  await page.goto(`/processos?como=${GEMOD_JULIANA}`);
  await abas.getByRole("link", { name: "Retorno programado" }).click();
  await expect(page).toHaveURL(new RegExp(`/retornos\\?(.*&)?como=${GEMOD_JULIANA}`));
  await abas.getByRole("link", { name: "Acompanhamento especial" }).click();
  await expect(page).toHaveURL(new RegExp(`/acompanhamento\\?(.*&)?como=${GEMOD_JULIANA}`));
  await expect(menu.getByRole("link", { name: "Processos", exact: true })).toHaveAttribute("aria-current", "page");
  await abas.getByRole("link", { name: "Controle de Processos" }).click();

  // Menu curto: fica só o botão; a escolha vale depois de recarregar.
  await expect(page.getByTestId("botao-menu")).toHaveAttribute("aria-expanded", "true");
  await page.getByTestId("botao-menu").click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId("botao-menu")).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Principal" })).toBeHidden();
  await expect(page.getByTestId("botao-menu")).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("botao-menu").click();
  await expect(page.getByRole("navigation", { name: "Principal" })).toBeVisible();
  await expect(page.getByTestId("botao-menu")).toHaveAttribute("aria-expanded", "true");

  // Documento: Ampliar abre o painel grande; Fechar e Esc voltam.
  await page.goto(`/processos/${METAS}?como=${GEMOD_JULIANA}`);
  await expect(page.getByTestId("texto-documento")).toBeVisible();
  await page.getByTestId("ampliar-documento").click();
  await expect(page.getByTestId("documento-ampliado")).toBeVisible();
  await expect(page.getByTestId("documento-ampliado").getByTestId("texto-documento")).toBeVisible();
  // I1 (auditoria do PR #25): o Tab não sai do painel; ao fechar, o foco volta ao "Ampliar".
  const ampliado = page.getByTestId("documento-ampliado");
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await ampliado.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await ampliado.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.getByTestId("fechar-documento").click();
  await expect(page.getByTestId("documento-ampliado")).toHaveCount(0);
  await expect(page.getByTestId("ampliar-documento")).toBeFocused();
  await page.getByTestId("ampliar-documento").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("documento-ampliado")).toHaveCount(0);
  await expect(page.getByTestId("ampliar-documento")).toBeFocused();

  // Imprimir / PDF: a impressão leva só a folha do documento (sem menu, árvore ou andamento).
  await page.evaluate(() => {
    window.print = () => {
      const area = document.getElementById("area-impressao");
      (window as unknown as { impresso: string | null }).impresso = area ? area.innerText : null;
      document.body.setAttribute("data-impresso-com", document.body.dataset.imprimir ?? "");
      window.dispatchEvent(new Event("afterprint"));
    };
  });
  await page.getByTestId("imprimir-documento").click();
  const impresso = await page.evaluate(() => (window as unknown as { impresso: string | null }).impresso);
  const texto = (await page.getByTestId("texto-documento").innerText()).trim();
  expect(impresso).toContain(texto);
  expect(impresso).not.toContain("Árvore do processo");
  expect(impresso).not.toContain("Andamento do processo");
  await expect(page.locator("body")).toHaveAttribute("data-impresso-com", "documento");
  await expect(page.locator("#area-impressao")).toHaveCount(0); // limpa depois de imprimir

  // S2: se a impressão falhar, a área temporária sai do mesmo jeito.
  await page.evaluate(() => {
    window.print = () => {
      throw new Error("impressão indisponível (teste)");
    };
  });
  await page.getByTestId("imprimir-documento").click();
  await expect(page.locator("#area-impressao")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute("data-imprimir", /.+/);
});

/** Processo interno nasce sem documento: o primeiro despacho fictício entra direto no banco. */
async function primeiroDocumento(processoId: string, texto: string) {
  await banco(
    `insert into documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto)
     select p.entidade_id, p.id, 'despacho', 'Despacho fictício 1', a.id, 'HMTJ/HEAL/GEMOD', 'Juliana Costa', $2
       from processo p join area a on a.unidade_id = p.unidade_id and a.sigla = 'GEMOD'
      where p.id = $1`,
    [processoId, texto],
  );
}

// I2 (auditoria do PR #25): o PDF de verdade, gerado pelo Chromium com as regras de impressão.
// Documento longo (várias páginas), impresso normal e ampliado: todas as linhas aparecem, da
// primeira à última, e nada da tela (menu, árvore, andamento, ações) entra.
test("Imprimir / PDF de documento longo: várias páginas, sem cortes e só a folha, normal e ampliado", async ({ page }) => {
  test.setTimeout(120_000);
  await entrar(page, "juliana@hmtj.liame.test");
  const assunto = `Documento longo ${Date.now() % 100000} (fictício)`;
  const linhas = Array.from({ length: 140 }, (_, i) => `Parágrafo fictício número ${String(i + 1).padStart(3, "0")} do documento longo de teste.`);
  await page.goto(`/processos/novo?como=${GEMOD_JULIANA}`);
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByRole("radio", { name: "Dias corridos" }).check();
  await page.getByLabel("Prazo em dias").fill("5");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  await primeiroDocumento(new URL(page.url()).pathname.split("/").pop()!, linhas.join("\n"));
  await page.reload();
  await expect(page.getByTestId("texto-documento")).toContainText("número 140");

  const { getDocumentProxy, extractText } = await import("unpdf");
  async function pdfImpresso() {
    // Prepara a impressão como o botão faz, sem abrir a janela; o PDF sai com as regras de @media print.
    await page.evaluate(() => {
      window.print = () => {};
    });
    await page.getByTestId("imprimir-documento").click();
    await expect(page.locator("#area-impressao")).toHaveCount(1);
    const bytes = await page.pdf({ format: "A4", printBackground: true });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator("#area-impressao")).toHaveCount(0);
    const { totalPages, text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true });
    return { paginas: totalPages, texto: text.replace(/\s+/g, " ") };
  }

  for (const modo of ["normal", "ampliado"] as const) {
    if (modo === "ampliado") {
      await page.getByTestId("ampliar-documento").click();
      await expect(page.getByTestId("documento-ampliado")).toBeVisible();
    }
    const { paginas, texto } = await pdfImpresso();
    expect(paginas, modo).toBeGreaterThanOrEqual(3);
    for (const linha of linhas) expect(texto, `${modo}: ${linha}`).toContain(linha);
    for (const fora of ["Árvore do processo", "Andamento do processo", "Controle de Processos", "Imprimir / PDF", "Ampliar"]) {
      expect(texto, `${modo}: ${fora}`).not.toContain(fora);
    }
  }
});

test("auditoria do PR #24: 41 documentos reais em pastas, navegação, pasta fechada à mão e registro de acesso", async ({ page }) => {
  test.setTimeout(120_000);
  await entrar(page, "juliana@hmtj.liame.test");
  const assunto = `Árvore com pastas ${Date.now() % 100000} (fictício)`;
  await page.goto("/processos/novo");
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByRole("radio", { name: "Dias corridos" }).check();
  await page.getByLabel("Prazo em dias").fill("5");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const como = new URL(page.url()).searchParams.get("como");
  await primeiroDocumento(id, "Texto fictício do despacho 1");

  // +40 despachos fictícios, um com título longo. Pastas por mês (pacote UX): 1 a 20 neste mês,
  // 21 a 40 no mês seguinte e o 41 dois meses à frente (datas fictícias, só para formar três meses).
  await banco(
    `insert into documento (entidade_id, processo_id, tipo, titulo, autor_area_id, autor_caminho, autor_nome, texto, criado_em)
     select d.entidade_id, d.processo_id, 'despacho',
            case when n = 7 then 'Despacho com um título bem longo para conferir que a árvore mostra o texto inteiro sem quebrar o desenho da lista ' || n
                 else 'Despacho fictício ' || n end,
            d.autor_area_id, d.autor_caminho, d.autor_nome, 'Texto fictício do despacho ' || n,
            case when n <= 20 then now()
                 else ((date_trunc('month', now() at time zone 'America/Sao_Paulo')
                        + make_interval(months => case when n <= 40 then 1 else 2 end) + interval '5 days 12 hours')
                       at time zone 'America/Sao_Paulo') + make_interval(mins => n) end
       from documento d, generate_series(2, 41) n
      where d.processo_id = $1`,
    [id],
  );
  const [meses] = await banco<{ i: string; ii: string; iii: string }>(
    `select to_char(m, 'YYYY-MM') as i, to_char(m + interval '1 month', 'YYYY-MM') as ii, to_char(m + interval '2 months', 'YYYY-MM') as iii
       from (select date_trunc('month', now() at time zone 'America/Sao_Paulo') as m) x`,
  );
  const MES: Record<"III" | "II" | "I", string> = { III: meses!.iii, II: meses!.ii, I: meses!.i };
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
  const pasta = (r: "III" | "II" | "I") => arvore.locator(`details[data-pasta="${MES[r]}"]`);
  const abertas = async () => ({ III: await pasta("III").evaluate((e) => (e as HTMLDetailsElement).open), II: await pasta("II").evaluate((e) => (e as HTMLDetailsElement).open), I: await pasta("I").evaluate((e) => (e as HTMLDetailsElement).open) });

  // Raiz: nenhum acesso registrado.
  const antes = await acessos();
  await page.goto(`/processos/${id}?como=${como}&doc=raiz`);
  await expect(page.getByTestId("raiz-processo")).toBeVisible();
  await expect(page.getByTestId("com-quem-esta")).toHaveCount(0); // S3: sem quadro repetido
  expect(await acessos()).toBe(antes);

  // Três meses, do mais recente para o mais antigo (III, II, I aqui); o mais recente aberto.
  await expect(arvore.locator("details[data-pasta]")).toHaveCount(3);
  expect(await arvore.locator("details[data-pasta]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pasta")))).toEqual([MES.III, MES.II, MES.I]);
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
