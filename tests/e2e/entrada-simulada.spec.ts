import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { documentoAssinadoEEnviado } from "./apoio-documentos";

// Entrada simulada (docs/PLANO-entrada-simulada.md v2): a administração faz o papel do órgão, a
// mensagem cai na Entrada do protocolo central (padrão: Diretoria Executiva), o protocolo inicia o
// processo e escolhe as áreas, a área trabalha e a diretoria responde e conclui. "Não é processo"
// encerra com um clique. Dados fictícios.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const HEAL = "20000000-0000-4000-8000-000000000001";
const DIR_HEAL = "30000000-0000-4000-8000-000000000002";
const GEMOD_JULIANA = "60000000-0000-4000-8000-000000000003";
const DIREX_MARTA = "60000000-0000-4000-8000-000000000008";
const CARLOS = "60000000-0000-4000-8000-000000000002"; // diretoria da HEAL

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
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

async function tela(page: Page, nome: string) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true });
}

const andamento = (page: Page) => page.getByTestId("andamento");
const menu = (page: Page) => page.getByRole("navigation", { name: "Principal" });

/** A administração simula o envio do órgão; volta para a Entrada. */
/** Simula o ofício do órgão; `para` nulo = "Não informado" (vai para o protocolo do Corporativo). */
async function simular(page: Page, assunto: string, texto: string, para: string | null = HEAL) {
  await page.goto("/entrada");
  await page.getByRole("link", { name: "Simular envio do órgão" }).click();
  await expect(page.getByTestId("aviso-simulacao")).toHaveText("Simulação: use só dados fictícios. Nada é enviado por e-mail.");
  await page.getByLabel("Órgão que envia").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Para").selectOption(para ?? "");
  await page.getByLabel("Nome de quem envia").fill("Coordenação Financeira (fictícia)");
  await page.getByLabel("E-mail de quem envia (fictício)").fill("cofin@ses.liame.test");
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Nº do documento (opcional)").fill("Ofício nº 77/2026");
  await page.getByLabel("Texto do ofício").fill(texto);
  await page.getByRole("button", { name: "Enviar mensagem simulada" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Mensagem simulada enviada." })).toBeVisible();
}

test.describe.serial("entrada simulada", () => {
  const sufixo = Date.now() % 100000;
  const assunto = `Solicitação de relatório de faturamento ${sufixo}`;
  const texto = `Solicitamos o relatório de faturamento do trimestre (texto fictício ${sufixo}).`;
  let urlProcesso = "";
  let dirHeal = "";

  test.beforeAll(async () => {
    // A sigla da diretoria da HEAL muda em estrutura.spec.ts: lida na hora.
    [{ caminho: dirHeal }] = (await banco<{ caminho: string }>(
      "select 'HMTJ/HEAL/' || sigla as caminho from area where id = $1",
      [DIR_HEAL],
    )) as [{ caminho: string }];
  });

  test("área técnica fora do protocolo não vê a Entrada", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await expect(menu(page).getByRole("link", { name: /^Entrada/ })).toHaveCount(0);
    await page.goto("/entrada");
    await expect(page.getByText("A Entrada é do protocolo central e da administração da entidade.")).toBeVisible();
  });

  test("perfil em uso: com duas lotações, a Entrada aparece só pela área do protocolo", async ({ page }) => {
    // Juliana também lotada na DIREX (protocolo padrão), só neste teste (B2 da auditoria do PR #20).
    const [{ id: naDirex }] = (await banco<{ id: string }>(
      "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ('50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'area', null, '30000000-0000-4000-8000-000000000001', 'Juliana Costa') returning id",
    )) as [{ id: string }];
    try {
      await entrar(page, "juliana@hmtj.liame.test");
      // Trabalhando pela GEMOD: nada da Entrada, nem pelo endereço com o perfil da GEMOD.
      await page.goto(`/processos?como=${GEMOD_JULIANA}`);
      await expect(menu(page).getByRole("link", { name: /^Entrada/ })).toHaveCount(0);
      // ?como= que não é perfil da pessoa: recusa, sem escolher outro perfil por ela.
      await page.goto("/entrada?como=00000000-0000-4000-8000-000000000000");
      await expect(page.getByText(/A Entrada é do protocolo central/)).toBeVisible();
      await page.goto(`/entrada?como=${GEMOD_JULIANA}`);
      await expect(page.getByText(/A Entrada é do protocolo central/)).toBeVisible();
      await expect(page.getByTestId("entrada")).toHaveCount(0);
      // Pela DIREX: vê a Entrada, e o menu leva o perfil.
      await page.goto(`/entrada?como=${naDirex}`);
      await expect(page.getByRole("heading", { name: "Entrada" })).toBeVisible();
      await expect(menu(page).getByRole("link", { name: /^Entrada/ })).toHaveAttribute("href", `/entrada?como=${naDirex}`);
    } finally {
      // Some da lista de usuários (outros testes contam as linhas da Juliana).
      await banco("delete from perfil where id = $1", [naDirex]).catch(() => banco("update perfil set ativo = false where id = $1", [naDirex]));
    }
  });

  test("o protocolo recebe, abre (acesso registrado) e inicia o processo já preenchido", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await simular(page, assunto, texto);
    // Ofício para a HEAL vai ao Protocolo da HEAL; sem ninguém lá, à Diretoria da HEAL (I7 do PR #35).
    await entrar(page, "carlos@hmtj.liame.test");
    await page.goto(`/entrada?como=${CARLOS}`);
    // O número de novas vem pelo perfil da tela (I6 da reauditoria).
    await expect(menu(page).getByRole("link", { name: /^Entrada/ }).getByLabel(/\d+ novas/)).toBeVisible();
    const item = page.getByTestId("entrada").locator("li", { hasText: assunto });
    await expect(item).toContainText("Para: HEAL");
    // Filtro por unidade (I3): "Não informada" esconde; HEAL mostra.
    const filtro = page.getByTestId("filtro-unidade");
    await filtro.getByRole("link", { name: "Não informada" }).click();
    await expect(page.getByTestId("entrada").locator("li", { hasText: assunto })).toHaveCount(0);
    await filtro.getByRole("link", { name: "HEAL", exact: true }).click();
    await expect(item).toBeVisible();
    // A lista mostra só o cabeçalho; o texto abre na mensagem.
    await expect(page.getByTestId("entrada")).not.toContainText(texto);
    await tela(page, "entrada-01-lista");

    await item.getByRole("link", { name: assunto }).click();
    await expect(page.getByTestId("texto-mensagem")).toHaveText(texto);
    await expect(page.getByTestId("cabecalho-mensagem")).toContainText("Coordenação Financeira (fictícia) <cofin@ses.liame.test>");
    const [{ id: mensagem }] = (await banco<{ id: string }>("select id from mensagem_entrada where assunto = $1", [assunto])) as [{ id: string }];
    const acessos = await banco("select 1 from acesso_mensagem where mensagem_id = $1", [mensagem]);
    expect(acessos.length).toBeGreaterThan(0);
    await tela(page, "entrada-02-mensagem");

    await page.getByRole("main").getByRole("link", { name: "Iniciar processo" }).click();
    await expect(page.getByTestId("origem-mensagem")).toContainText("Coordenação Financeira (fictícia)");
    // Preenchido com a mensagem: unidade do "para", órgão, número, assunto; texto e data travados.
    await expect(page.locator('select[name="unidade_id"]').filter({ visible: true })).toHaveValue(HEAL);
    await expect(page.getByLabel("Assunto").filter({ visible: true })).toHaveValue(assunto);
    // Número, remetente e data vêm da mensagem e não se editam; o texto abre em "Ver o texto do ofício".
    await expect(page.getByTestId("origem-mensagem").filter({ visible: true })).toContainText("Ofício nº 77/2026");
    await expect(page.getByTestId("origem-mensagem").filter({ visible: true })).toContainText("Recebido em");
    await page.getByText("Ver o texto do ofício").filter({ visible: true }).click();
    await expect(page.getByRole("main").getByText(texto).filter({ visible: true })).toBeVisible();
    await page.getByRole("checkbox", { name: "Providências: HMTJ/HEAL/GEMOD" }).filter({ visible: true }).check();
    await page.getByLabel("Prazo em dias").filter({ visible: true }).fill("10");
    // mensagem_id adulterado: recusa, sem criar processo sem vínculo (I5).
    // O campo é controlado pelo React: a adulteração é feita na requisição da ação.
    const original = await page.locator('input[name="mensagem_id"]').last().inputValue();
    await page.route("**/processos/novo**", async (rota) => {
      const corpo = rota.request().postData();
      if (rota.request().method() !== "POST" || !corpo?.includes(original)) return rota.continue();
      await rota.continue({ postData: corpo.split(original).join("nao-e-uuid") });
    });
    await page.getByRole("button", { name: "Iniciar processo" }).filter({ visible: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Mensagem não encontrada." })).toBeVisible();
    expect(await banco("select 1 from processo where assunto = $1", [assunto])).toHaveLength(0);
    await page.unrouteAll();
    // Depois de uma recusa o React limpa o formulário: escolhe de novo.
    // A navegação no cliente deixa a tela anterior montada (oculta): só o que está visível.
    await page.locator('select[name="unidade_id"]').filter({ visible: true }).selectOption(HEAL);
    await page.getByRole("checkbox", { name: "Providências: HMTJ/HEAL/GEMOD" }).filter({ visible: true }).check();
    await page.getByLabel("Prazo em dias").filter({ visible: true }).fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    urlProcesso = new URL(page.url()).pathname;
    await expect(page.getByTestId("origem-processo")).toContainText("mensagem de Coordenação Financeira (fictícia)");
    await expect(page.getByTestId("texto-documento")).toContainText(texto);
    await expect(andamento(page)).toContainText("HMTJ/HEAL/GEMOD");

    // A mensagem saiu das novas e aponta para o processo.
    await page.goto(`/entrada?situacao=iniciada&como=${CARLOS}`);
    await expect(page.getByTestId("entrada").locator("li", { hasText: assunto })).toContainText(/Processo /);
    const [m] = await banco<{ situacao: string; processo_id: string }>("select situacao, processo_id from mensagem_entrada where id = $1", [mensagem]);
    expect(m!.situacao).toBe("iniciada");
    expect(urlProcesso).toContain(m!.processo_id);
  });

  test("a área elabora e envia para a diretoria, que responde e conclui", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto(urlProcesso);
    // A área técnica não confere a Entrada: não vê a mensagem de origem.
    await expect(page.getByTestId("origem-processo")).toHaveCount(0);
    // Despacho assinado e enviado para a diretoria: o envio encaminha o processo para o Para.
    await documentoAssinadoEEnviado(page, { tipo: "Despacho", texto: "Relatório levantado (fictício).", assunto: "Relatório", para: dirHeal });
    await expect(page.getByTestId("fora-da-area")).toBeVisible();

    await entrar(page, "carlos@hmtj.liame.test");
    await page.goto(urlProcesso);
    await documentoAssinadoEEnviado(page, {
      tipo: "Ofício",
      texto: "Encaminhamos o relatório solicitado (fictício).",
      assunto: "Relatório solicitado",
      para: "COFIN · Coordenação de Finanças",
    });
    await page.getByTestId("concluir-processo").filter({ visible: true }).click();
    await page.getByRole("form", { name: "Concluir processo" }).getByRole("button", { name: "Concluir processo" }).click();
    await expect(page.getByTestId("resumo-processo")).toContainText("Processo concluído em");
    await expect(andamento(page)).toContainText("Ofício enviado para COFIN · SESF.");
    await tela(page, "entrada-03-concluido");
  });

  test("não é processo: um clique no motivo encerra", async ({ page }) => {
    const outro = `Propaganda de fornecedor ${sufixo}`;
    await entrar(page, "marta@hmtj.liame.test");
    await simular(page, outro, "Mensagem que não é processo (fictícia).", null);
    // Passar o mouse na lista não abre nem pré-carrega a mensagem: nenhum acesso registrado.
    const [{ id: msg }] = (await banco<{ id: string }>("select id from mensagem_entrada where assunto = $1", [outro])) as [{ id: string }];
    await page.getByTestId("entrada").getByRole("link", { name: outro }).hover();
    await page.waitForTimeout(1500);
    expect(await banco("select 1 from acesso_mensagem where mensagem_id = $1", [msg])).toHaveLength(0);
    await page.getByTestId("entrada").locator("li", { hasText: outro }).getByRole("link", { name: outro }).click();
    await page.getByText("Não é processo ▾").click();
    await page.getByRole("button", { name: "Não pertence à entidade" }).click();
    // Tratada, os botões saem; a situação mostra o motivo.
    await expect(page.getByTestId("situacao-mensagem")).toHaveText("Não é processo · Não pertence à entidade");
    await expect(page.getByRole("main").getByRole("link", { name: "Iniciar processo" })).toHaveCount(0);
    await page.goto(`/entrada?situacao=nao_processo&como=${DIREX_MARTA}`);
    await expect(page.getByTestId("entrada")).toContainText(outro);
  });

  test("a administração troca a caixa do protocolo na estrutura", async ({ page }) => {
    // Caixa fictícia do Corporativo para ser o protocolo (o seed só tem a Diretoria Executiva lá).
    const sigla = `PR${sufixo}`;
    const [{ id: protocolo }] = (await banco<{ id: string }>(
      "insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ('10000000-0000-4000-8000-000000000001', null, $1, 'Protocolo (fictício)', '30000000-0000-4000-8000-000000000001') returning id",
      [sigla],
    )) as [{ id: string }];
    await entrar(page, "marta@hmtj.liame.test");
    await page.goto("/estrutura");
    const seletor = page.getByTestId("caixa-protocolo");
    // A entidade nasce com a caixa "Protocolo" no Corporativo (I7 do PR #35); sem ninguém lá, sobe
    // para a Diretoria Executiva. Volta a ela no fim (os outros testes contam com isso).
    const [{ id: automatico }] = (await banco<{ id: string }>(
      "select caixa_protocolo_id as id from entidade where id = '10000000-0000-4000-8000-000000000001'",
    )) as [{ id: string }];
    await expect(seletor.getByRole("combobox")).toHaveValue(automatico);
    await seletor.getByRole("combobox").selectOption(protocolo);
    await seletor.getByRole("button", { name: "Salvar" }).click();
    await expect(seletor.getByRole("status")).toHaveText("Caixa do protocolo salva.");
    const [e] = await banco<{ caixa_protocolo_id: string | null }>(
      "select caixa_protocolo_id from entidade where id = '10000000-0000-4000-8000-000000000001'",
    );
    expect(e!.caixa_protocolo_id).toBe(protocolo);
    await seletor.getByRole("combobox").selectOption(automatico);
    await seletor.getByRole("button", { name: "Salvar" }).click();
    await expect(seletor.getByRole("status")).toHaveText("Caixa do protocolo salva.");
    await expect
      .poll(async () => (await banco<{ c: string | null }>("select caixa_protocolo_id as c from entidade where id = '10000000-0000-4000-8000-000000000001'"))[0]!.c)
      .toBe(automatico);
  });
});
