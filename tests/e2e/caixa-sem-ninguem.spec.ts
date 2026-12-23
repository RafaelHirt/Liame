import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

// Caixa sem ninguém (docs/PLANO-caixa-sem-ninguem.md, seção 8): uma caixa sem pessoas habilitadas
// aparece na busca com "Vai para", não recebe (o processo vai para a área de cima), volta a receber
// com a primeira pessoa habilitada, e o painel lista as caixas vazias com processos.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const HMTJ = "10000000-0000-4000-8000-000000000001";
const HCRI = "20000000-0000-4000-8000-000000000002";
const FIN = "80000000-0000-4000-8000-000000000001"; // tema Financeiro
const MARTA_DIREX = "60000000-0000-4000-8000-000000000008"; // inicia processos de todas as unidades
const PAULA = "50000000-0000-4000-8000-000000000010"; // usuária fictícia do seed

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
  await page.waitForURL((url) => url.pathname !== "/login");
}

async function tela(page: Page, nome: string) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true });
}

/** Inicia um processo da HCRI pela Marta (DIREX), com tema e áreas opcionais; devolve o id. */
async function iniciar(page: Page, assunto: string, opcoes: { tema?: string; area?: string } = {}) {
  await page.goto(`/processos/novo?como=${MARTA_DIREX}`);
  await page.locator('select[name="unidade_id"]').selectOption(HCRI);
  if (opcoes.tema) await page.getByLabel("Tema (opcional)").selectOption({ label: opcoes.tema });
  if (opcoes.area) await page.getByRole("checkbox", { name: `Providências: ${opcoes.area}` }).check();
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Ofício fictício do teste da caixa sem ninguém.");
  await page.getByLabel("Prazo em dias").fill("10");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

const providencias = (processo: string) =>
  banco<{ sigla: string }>(
    "select a.sigla from processo_area pa join area a on a.id = pa.area_id where pa.processo_id = $1 and pa.papel = 'providencias' and pa.aberta order by a.sigla",
    [processo],
  ).then((l) => l.map((x) => x.sigla));

test.describe.serial("caixa sem ninguém", () => {
  const sigla = `VZ${Date.now() % 100000}`;
  const caminho = `HMTJ/HCRI/${sigla}`;
  let area = "";
  let perfil = "";

  test.beforeAll(async () => {
    // Caixa nova da HCRI ligada à GEFIN (que tem gente no seed), destino do tema Financeiro, com
    // uma pessoa fictícia habilitada.
    const [gefin] = await banco<{ id: string }>("select id from area where unidade_id = $1 and sigla = 'GEFIN'", [HCRI]);
    await banco("update area set ativa = true where id = $1", [gefin!.id]);
    [{ id: area }] = (await banco<{ id: string }>(
      "insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, $3, 'Caixa do teste (fictícia)', $4) returning id",
      [HMTJ, HCRI, sigla, gefin!.id],
    )) as [{ id: string }];
    await banco("delete from tema_destino where entidade_id = $1 and unidade_id = $2 and especialidade_id = $3", [HMTJ, HCRI, FIN]);
    await banco("insert into tema_destino (entidade_id, unidade_id, especialidade_id, area_id) values ($1, $2, $3, $4)", [HMTJ, HCRI, FIN, area]);
    [{ id: perfil }] = (await banco<{ id: string }>(
      "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Paula Nunes (fictícia)') returning id",
      [PAULA, HMTJ, HCRI, area],
    )) as [{ id: string }];
  });

  test.afterAll(async () => {
    // O tema volta ao seed (outros testes configuram o Financeiro da HCRI).
    await banco("delete from tema_destino where entidade_id = $1 and unidade_id = $2 and especialidade_id = $3", [HMTJ, HCRI, FIN]);
  });

  test("com alguém habilitado, a caixa recebe; ao ficar sem ninguém, o processo continua nela e o painel mostra", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    const p = await iniciar(page, `Caixa com pessoa (teste ${sigla})`, { area: caminho });
    expect(await providencias(p)).toEqual([sigla]);

    // A única pessoa sai da caixa (perfil desativado): nada se move sozinho.
    await banco("update perfil set ativo = false where id = $1", [perfil]);
    expect(await providencias(p)).toEqual([sigla]);

    await page.goto("/caixas");
    const linha = page.getByTestId("caixas-vazias").locator(`[data-caminho="${caminho}"]`);
    await expect(linha).toContainText("1 processo aberto");
    await tela(page, "40-painel-caixas");
  });

  test("a busca mostra a caixa vazia com \"Vai para\" e o envio chega na área de cima", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    // Sem área marcada: o processo fica na DIREX, de onde ela encaminha.
    await iniciar(page, `Encaminhar para caixa vazia (teste ${sigla})`);
    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    const form = page.getByRole("form", { name: "Encaminhar para outra área" });
    await form.getByLabel("Buscar área").fill(sigla.toLowerCase());
    const opcao = form.getByLabel(`Enviar para ${caminho}`);
    await expect(opcao).toBeVisible();
    await expect(form.getByText("Sem pessoas habilitadas")).toBeVisible();
    await expect(form.getByTestId("vai-para")).toHaveText("↳ Vai para: HMTJ/HCRI/GEFIN");
    await tela(page, "41-busca-caixa-vazia");
    await opcao.check();
    await form.getByRole("button", { name: "Encaminhar para 1 área" }).click();
    // Informa para onde foi, sem janela nem confirmação.
    await expect(page.getByRole("status")).toHaveText(
      `Processo enviado para HMTJ/HCRI/GEFIN. ${sigla} ainda não tem pessoas habilitadas: foi para GEFIN.`,
    );
    await expect(page.getByTestId("andamento")).toContainText(`Enviado para GEFIN porque ${sigla} ainda não tem pessoas habilitadas.`);
  });

  test("processo de tema configurado para a caixa vazia chega na área de cima", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await page.goto(`/processos/novo?como=${MARTA_DIREX}`);
    await page.locator('select[name="unidade_id"]').selectOption(HCRI);
    await page.getByLabel("Tema (opcional)").selectOption({ label: "Financeiro" });
    // A sugestão marca a caixa do tema (o servidor resolve) e avisa para onde vai.
    await expect(page.getByRole("checkbox", { name: `Providências: ${caminho}` })).toBeChecked();
    await expect(page.getByTestId("destino-sugerido")).toContainText("Sem pessoas habilitadas: vai para HMTJ/HCRI/GEFIN.");
    const assunto = `Tema para caixa vazia (teste ${sigla})`;
    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill("Ofício fictício do teste da caixa sem ninguém.");
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    const p = new URL(page.url()).pathname.split("/").pop()!;
    expect(await providencias(p)).toEqual(["GEFIN"]);
    await expect(page.getByTestId("andamento")).toContainText(`Enviado para GEFIN porque ${sigla} ainda não tem pessoas habilitadas.`);
  });

  test("com a primeira pessoa habilitada, a caixa volta a receber e sai do painel", async ({ page }) => {
    await banco("update perfil set ativo = true where id = $1", [perfil]);
    await entrar(page, "marta@hmtj.liame.test");
    await page.goto(`/processos/novo?como=${MARTA_DIREX}`);
    await page.locator('select[name="unidade_id"]').selectOption(HCRI);
    const rotulo = page.locator("label", { has: page.getByRole("checkbox", { name: `Providências: ${caminho}` }) });
    await expect(rotulo).toBeVisible();
    await expect(rotulo).not.toContainText("Sem pessoas habilitadas");

    const p = await iniciar(page, `Caixa de volta (teste ${sigla})`, { tema: "Financeiro" });
    expect(await providencias(p)).toEqual([sigla]);

    await page.goto("/caixas");
    await expect(page.locator(`[data-caminho="${caminho}"]`)).toHaveCount(0);
  });
});
