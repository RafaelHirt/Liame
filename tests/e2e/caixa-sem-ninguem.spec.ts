import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { documentoAssinadoEEnviado, mensagemNaEntrada, minutaSalva } from "./apoio-documentos";

// Caixa sem usuários habilitados (docs/PLANO-caixa-sem-ninguem.md, seção 8): a caixa aparece
// apagada e não pode ser escolhida (decisão do Rafael), o tema marca quem recebe por ela, ela volta
// a receber com a primeira pessoa habilitada e o painel lista as caixas vazias com processos. No
// fim, o fluxo completo da caixa máxima (S3 da auditoria do PR #17).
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
  await page.context().clearCookies(); // troca de usuário no mesmo teste
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

async function tela(page: Page, nome: string) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true });
}

/** Abre o Iniciar processo a partir de um ofício fictício na Entrada (só nele há áreas e tema). */
async function abrirIniciar(page: Page, assunto: string) {
  // Sem unidade: vai ao protocolo do Corporativo (a Marta pela DIREX); a HCRI é escolhida no formulário
  // (ofício para a HCRI iria ao protocolo da HCRI: I7 do PR #35). A escolha da unidade recarrega as
  // áreas: espera a lista da HCRI antes de seguir.
  const mensagem = await mensagemNaEntrada({ assunto, unidade: null });
  await page.goto(`/processos/novo?mensagem=${mensagem}&como=${MARTA_DIREX}`);
  await page.locator('select[name="unidade_id"]').selectOption(HCRI);
  await expect(page.getByRole("checkbox", { name: "Providências: HMTJ/HCRI/GEFIN" })).toBeVisible();
}

/** Inicia um processo da HCRI pela Marta (DIREX), com tema e áreas opcionais; devolve o id. */
async function iniciar(page: Page, assunto: string, opcoes: { tema?: string; area?: string } = {}) {
  await abrirIniciar(page, assunto);
  if (opcoes.tema) await page.getByLabel("Tema (opcional)").selectOption({ label: opcoes.tema });
  if (opcoes.area) await page.getByRole("checkbox", { name: `Providências: ${opcoes.area}` }).check();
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

test.describe.serial("caixa sem usuários habilitados", () => {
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
    await expect(linha).toContainText("1 providência");
    await expect(page.getByRole("heading", { name: "Caixas sem usuários habilitados" })).toBeVisible();
    await tela(page, "40-painel-caixas");
  });

  test("a busca mostra a caixa vazia apagada: não dá para escolher, e diz quem recebe por ela", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    // Sem área marcada: o processo fica na DIREX, de onde ela encaminha.
    await iniciar(page, `Encaminhar com caixa vazia (teste ${sigla})`);
    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    const form = page.getByRole("form", { name: "Encaminhar para outra área" });
    await form.getByLabel("Buscar área").fill(sigla.toLowerCase());
    const opcao = form.getByLabel(`Enviar para ${caminho}`);
    await expect(opcao).toBeVisible();
    await expect(opcao).toBeDisabled();
    await expect(form.getByText("Sem usuários habilitados")).toBeVisible();
    await expect(form.getByTestId("vai-para")).toHaveText("↳ Quem recebe por ela agora: HMTJ/HCRI/GEFIN");
    await tela(page, "41-busca-caixa-vazia");
    await form.getByLabel("Buscar área").fill("hcri/gefin");
    await form.getByLabel("Enviar para HMTJ/HCRI/GEFIN").check();
    await form.getByRole("button", { name: "Encaminhar para 1 área" }).click();
    await expect(page.getByRole("status")).toHaveText("Processo enviado para HMTJ/HCRI/GEFIN.");
  });

  test("tema configurado para a caixa vazia: a sugestão marca quem recebe por ela", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await abrirIniciar(page, `Tema para caixa vazia (teste ${sigla})`);
    await page.getByLabel("Tema (opcional)").selectOption({ label: "Financeiro" });
    const vazia = page.getByRole("checkbox", { name: `Providências: ${caminho}` });
    await expect(vazia).not.toBeChecked();
    await expect(vazia).toBeDisabled();
    await expect(page.getByRole("checkbox", { name: "Providências: HMTJ/HCRI/GEFIN" })).toBeChecked();
    await expect(page.getByTestId("destino-sugerido")).toContainText("Sem usuários habilitados: marcamos HMTJ/HCRI/GEFIN, que recebe por ela.");
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    const p = new URL(page.url()).pathname.split("/").pop()!;
    expect(await providencias(p)).toEqual(["GEFIN"]);
    // B3 da reauditoria: o servidor recebeu a caixa do tema e registrou a substituição.
    expect(await banco("select pa.substitui_area_id from processo_area pa join area a on a.id = pa.area_id where pa.processo_id = $1 and a.sigla = 'GEFIN'", [p]))
      .toEqual([{ substitui_area_id: area }]);
    await page.locator("#andamento > summary").click(); // andamento fechado por padrão (pacote UX)
    await expect(page.getByText(new RegExp(`porque \\S*${sigla} ainda não tem usuários habilitados`)).first()).toBeVisible();
  });

  test("desmarcar a caixa que a sugestão marcou: vale a escolha da pessoa, sem substituição", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await abrirIniciar(page, `Sugestão desmarcada (teste ${sigla})`);
    await page.getByLabel("Tema (opcional)").selectOption({ label: "Financeiro" });
    const gefin = page.getByRole("checkbox", { name: "Providências: HMTJ/HCRI/GEFIN" });
    await expect(gefin).toBeChecked();
    await expect(page.getByTestId("destino-pretendido")).toHaveCount(1);
    await gefin.uncheck();
    await expect(page.getByTestId("destino-pretendido")).toHaveCount(0);
    await expect(page.getByTestId("destino-sugerido")).toContainText("Valem as áreas que você marcou.");
    await expect(page.getByTestId("destino-sugerido")).not.toContainText("marcamos");
    await page.getByRole("checkbox", { name: "Providências: HMTJ/HCRI/GAS" }).check();
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    const p = new URL(page.url()).pathname.split("/").pop()!;
    expect(await providencias(p)).toEqual(["GAS"]);
    expect(await banco("select count(*)::int as n from processo_area where processo_id = $1 and substitui_area_id is not null", [p]))
      .toEqual([{ n: 0 }]);
  });

  test("com a primeira pessoa habilitada, a caixa volta a receber e sai do painel", async ({ page }) => {
    await banco("update perfil set ativo = true where id = $1", [perfil]);
    await entrar(page, "marta@hmtj.liame.test");
    await abrirIniciar(page, `Só olhar a caixa (teste ${sigla})`);
    const rotulo = page.locator("label", { has: page.getByRole("checkbox", { name: `Providências: ${caminho}` }) });
    await expect(rotulo).toBeVisible();
    await expect(rotulo).not.toContainText("Sem usuários habilitados");
    await expect(page.getByRole("checkbox", { name: `Providências: ${caminho}` })).toBeEnabled();

    await page.getByLabel("Tema (opcional)").selectOption({ label: "Financeiro" });
    // Espera a sugestão do tema marcar a caixa antes de iniciar (a unidade é escolhida no formulário).
    await expect(page.getByRole("checkbox", { name: `Providências: ${caminho}` })).toBeChecked();
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    const p = new URL(page.url()).pathname.split("/").pop()!;
    expect(await providencias(p)).toEqual([sigla]);

    await page.goto("/caixas");
    await expect(page.locator(`[data-caminho="${caminho}"]`)).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- S3: fluxo completo da caixa máxima

test.describe.serial("caixa máxima: da configuração à resposta", () => {
  const DIR_HCRI = "60000000-0000-4000-8000-000000000013"; // diretor fictício da HCRI
  let processo = "";

  test.afterAll(async () => {
    await banco("update perfil set ativo = true where id = $1", [DIR_HCRI]);
    await banco("update unidade set caixa_maxima_id = null where id = $1", [HCRI]); // fora das requisições: o dono do banco pode
  });

  test("a administração escolhe a caixa máxima, a diretoria esvazia e a última providência vai para ela", async ({ page }) => {
    await entrar(page, "marta@hmtj.liame.test");
    await page.goto("/estrutura");
    const cm = page.getByTestId("caixa-maxima-HCRI");
    await cm.getByLabel("Caixa máxima de HCRI").selectOption({ label: "HMTJ/HCRI/GEFIN · Gerência Financeira" });
    await cm.getByRole("button", { name: "Salvar" }).click();
    await expect(cm.getByRole("status")).toHaveText("Caixa máxima salva.");

    await banco("update perfil set ativo = false where id = $1", [DIR_HCRI]);
    processo = await iniciar(page, "Caixa máxima de ponta a ponta (teste)", { area: "HMTJ/HCRI/GEMOD" });

    await entrar(page, "gemod.hcri@hmtj.liame.test");
    await page.goto(`/processos/${processo}`);
    await page.getByRole("button", { name: "Concluir nesta área" }).click();
    await expect(page.getByRole("status")).toHaveText("Registrado.");
    expect(await providencias(processo)).toEqual(["GEFIN"]);
  });

  test("a caixa máxima responde pela unidade e salva a minuta do ofício", async ({ page }) => {
    await entrar(page, "gefin.hcri@hmtj.liame.test");
    await page.goto(`/processos/${processo}`);
    await expect(page.getByTestId("respondendo-por")).toHaveText("Respondendo pelo HCRI · diretoria da unidade sem usuários habilitados");
    await minutaSalva(page, { tipo: "Ofício", texto: "Minuta fictícia da resposta pela caixa máxima.", assunto: "Resposta pela caixa máxima" });
    await expect(page.getByTestId("minuta").filter({ visible: true })).toContainText("Resposta pela caixa máxima");
  });

  test("a diretoria volta a ter alguém: a caixa máxima perde a resposta, a minuta fica preservada e o processo volta", async ({ page }) => {
    await banco("update perfil set ativo = true where id = $1", [DIR_HCRI]);
    await entrar(page, "gefin.hcri@hmtj.liame.test");
    await page.goto(`/processos/${processo}`);
    await expect(page.getByTestId("concluir-processo")).toHaveCount(0);
    await expect(page.getByTestId("respondendo-por")).toHaveCount(0);
    // A minuta da área continua guardada (nada se perde quando a competência muda).
    await expect(page.getByTestId("minuta").filter({ visible: true })).toContainText("Resposta pela caixa máxima");
    await tela(page, "42-minuta-preservada");
    await page.getByTestId("encaminhar-de-volta").click();
    const form = page.getByRole("form", { name: "Encaminhar para outra área" });
    await expect(form.getByLabel("Enviar para HMTJ/HCRI/DIR")).toBeChecked();
    await form.getByRole("button", { name: "Encaminhar para 1 área" }).click();
    await expect(page.getByRole("status")).toHaveText("Processo enviado para HMTJ/HCRI/DIR.");
  });

  test("a diretoria envia o ofício assinado e conclui", async ({ page }) => {
    await entrar(page, "dir.hcri@hmtj.liame.test");
    await page.goto(`/processos/${processo}`);
    await documentoAssinadoEEnviado(page, {
      tipo: "Ofício",
      texto: "Ofício fictício de resposta da diretoria.",
      assunto: "Resposta da diretoria",
      para: "COFIN · Coordenação de Finanças",
    });
    await page.getByTestId("concluir-processo").filter({ visible: true }).click();
    await page.getByRole("form", { name: "Concluir processo" }).getByRole("button", { name: "Concluir processo" }).click();
    await expect(page.getByTestId("resumo-processo")).toContainText("Processo concluído em");
    await expect(page.getByTestId("andamento")).toContainText("Ofício enviado para COFIN · SESF.");
  });
});
