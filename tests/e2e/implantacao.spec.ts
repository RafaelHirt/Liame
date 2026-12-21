import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { codigoTotp, proximoPasso } from "./totp";

// Fase 2.5a · Implantação (precisa do Supabase local, com TOTP ligado no config). Roda depois de
// estrutura.spec.ts e antes de tramitacao.spec.ts (ordem alfabética). A entidade criada aqui é
// nova; as mudanças na HMTJ (ligação da GEMOD no organograma) não alteram nenhum fluxo dos testes seguintes, e os
// perfis extras da Helena são desativados no fim.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");
// Entrar como equipe espera a próxima janela do TOTP (até 30 s): limite maior que o padrão.
test.describe.configure({ mode: "serial", timeout: 90_000 });

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const EQUIPE = "implantacao@liame.test";
const sufixo = String(Date.now() % 10_000).padStart(4, "0");
const SIGLA = `IMP${sufixo}`;
const segredos: string[] = [];

const FAUR = "10000000-0000-4000-8000-000000000002";
const UPAN = "20000000-0000-4000-8000-000000000003";
const UPAN_DIR = "30000000-0000-4000-8000-000000000012";
const UPAN_GEFIN = "30000000-0000-4000-8000-000000000013";
const HELENA = "50000000-0000-4000-8000-000000000007";
const HELENA_ADMIN = "60000000-0000-4000-8000-000000000007";
const HELENA_GEFIN = "6a000000-0000-4000-8000-000000000001";
const HELENA_DIR = "6a000000-0000-4000-8000-000000000002";
const PROCESSO_FAUR = "70000000-0000-4000-8000-000000000010";
// Entidade fictícia em implantação, de sigla anterior a FAUR, administrada pela Helena (auditoria do PR #9).
const AAIM = "1a000000-0000-4000-8000-000000000001";
const HELENA_AAIM = "6a000000-0000-4000-8000-000000000003";

async function tela(page: Page, nome: string) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true });
}

async function login(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  // Espera o login concluir antes de navegar: um goto logo depois do clique corre com o redirect.
  await page.waitForURL((url) => url.pathname !== "/login");
}

async function banco<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Cadastra um fator na tela do segundo fator (o teste faz o papel do aplicativo autenticador). */
async function cadastrarFator(page: Page, nome: string) {
  await page.getByLabel("Nome do fator").fill(nome);
  await page.getByRole("button", { name: "Gerar QR code" }).click();
  const segredo = (await page.getByTestId("segredo-totp").textContent())!.trim();
  segredos.push(segredo);
  await page.getByLabel("Código de 6 números").fill(codigoTotp(segredo));
  await page.getByRole("button", { name: "Confirmar fator" }).click();
}

/** Entra como equipe: senha → segundo fator (cadastra os dois na primeira vez) → /liame. */
async function entrarEquipe(page: Page) {
  await login(page, EQUIPE);
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);
  if (segredos.length === 0) {
    await expect(page.getByRole("heading", { name: "Cadastre o segundo fator" })).toBeVisible();
    await tela(page, "50-liame-segundo-fator");
    await cadastrarFator(page, "Celular");
    await expect(page.getByRole("heading", { name: "Cadastre o fator de contingência" })).toBeVisible();
    await proximoPasso();
    await cadastrarFator(page, "Contingência");
  } else {
    await expect(page.getByRole("heading", { name: "Digite o código do autenticador" })).toBeVisible();
    await page.getByRole("radio", { name: "Celular" }).check();
    await proximoPasso();
    await page.getByLabel("Código de 6 números").fill(codigoTotp(segredos[0]!));
    await page.getByRole("button", { name: "Entrar no Ambiente Liame" }).click();
  }
  await expect(page).toHaveURL(/\/liame$/);
  await expect(page.getByRole("heading", { name: "Painel das entidades" })).toBeVisible();
}

test("faixa de homologação aparece no login", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_LIAME_AMBIENTE !== "homologacao", "faixa só no build de homologação");
  await page.goto("/login");
  await expect(page.getByTestId("faixa-homologacao")).toHaveText("Ambiente de homologação · dados fictícios");
});

test("conta de cliente não abre o Ambiente Liame", async ({ page }) => {
  await login(page, "marta@hmtj.liame.test");
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/liame");
  await expect(page).toHaveURL(/\/liame\/sem-acesso$/);
  await expect(page.getByTestId("liame-sem-acesso")).toBeVisible();
  await page.goto("/liame/especialidades");
  await expect(page).toHaveURL(/\/liame\/sem-acesso$/);
});

test("administração do cliente edita área, liga no organograma e pede especialidade", async ({ page }) => {
  await login(page, "marta@hmtj.liame.test");
  await page.goto("/estrutura");
  // GEMOD (a GEFIN da HEAL é desativada em estrutura.spec.ts; área inativa não se edita).
  const gemod = page.locator('[data-caminho="HMTJ/HEAL/GEMOD"]');
  await expect(gemod).toContainText("PLA · Planejamento");
  await gemod.getByText("Editar nome, especialidade ou ligação").click();
  await gemod.getByLabel("GEMOD ligada a").selectOption({ label: "Ligada a DIREX" });
  await gemod.getByRole("button", { name: "Salvar GEMOD" }).click();
  await expect(gemod.getByRole("status")).toHaveText("Salvo.");
  // Organograma: GEMOD aparece abaixo da DIREX.
  await expect(page.locator('[data-org="DIREX"] [data-org="GEMOD"]')).toBeVisible();
  await page.getByLabel("Nome da especialidade pedida").fill(`Residência ${sufixo}`);
  await page.getByLabel("Motivo do pedido").fill("Área de residência médica sem especialidade adequada (teste).");
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByText("Pedido enviado à equipe Liame.")).toBeVisible();
  await tela(page, "51-estrutura-organograma");
});

test("equipe entra só com segundo fator e monta uma entidade até faltar só o administrador", async ({ page }) => {
  // Sem segundo fator, a conta da equipe não chega ao /liame nem ao app do cliente.
  await login(page, EQUIPE);
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);
  await page.goto("/liame");
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);

  await entrarEquipe(page);
  await expect(page.getByTestId("ind-total")).not.toHaveText("0");
  await tela(page, "52-liame-painel");

  // Nova entidade: nasce em implantação e abre a tela dela.
  await page.getByLabel("Sigla da entidade").fill(SIGLA);
  await page.getByLabel("Nome da entidade").fill(`Entidade de implantação ${sufixo} (fictícia)`);
  await page.getByLabel("Justificativa").fill("Contrato fictício assinado para o teste de implantação.");
  await page.getByRole("button", { name: "Criar entidade" }).click();
  await expect(page).toHaveURL(/\/liame\/entidades\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("situacao-entidade")).toContainText("Em implantação");
  await expect(page.locator('[data-etapa="unidades"]')).toHaveAttribute("data-ok", "nao");

  await page.getByLabel("Sigla da nova unidade").fill("HOSP");
  await page.getByLabel("Nome da nova unidade").fill("Hospital fictício");
  await page.getByRole("button", { name: "Criar unidade" }).click();
  await expect(page.getByRole("navigation", { name: "Unidade em exibição" }).getByRole("link", { name: "HOSP" })).toBeVisible();

  const novaArea = async (
    sigla: string,
    nome: string,
    especialidade: string,
    opcoes: { diretoria?: boolean; ligadaA?: string; unidade?: string } = {},
  ) => {
    const resumo = page.getByText("Nova área", { exact: true });
    if (!(await page.getByLabel("Sigla da nova área").isVisible())) await resumo.click();
    // Já vem na unidade em exibição (a recém-criada nesta mesma tela).
    await expect(page.getByLabel("Onde fica a área").locator("option:checked")).toHaveText(`Unidade ${opcoes.unidade ?? "HOSP"}`);
    await page.getByLabel("Sigla da nova área").fill(sigla);
    await page.getByLabel("Nome da nova área").fill(nome);
    await page.getByLabel("Especialidade da nova área").selectOption({ label: especialidade });
    if (opcoes.ligadaA) await page.getByLabel("Nova área ligada a").selectOption({ label: `Ligada a ${opcoes.ligadaA}` });
    if (opcoes.diretoria) await page.getByLabel("Diretoria da unidade").check();
    await page.getByRole("button", { name: "Criar área" }).click();
    await expect(page.locator(`[data-area="${sigla}"]`)).toBeVisible();
  };
  await novaArea("DIR", "Diretoria Geral", "GER · Gestão", { diretoria: true });
  await novaArea("GEFIN", "Gerência Financeira", "FIN · Financeiro", { ligadaA: "DIR" });

  // Painel: tudo pronto, menos o administrador (convites só na 2.5b).
  await expect(page.getByTestId("so-falta-administrador")).toBeVisible();
  await expect(page.locator('[data-etapa="administrador"]')).toHaveAttribute("data-ok", "nao");
  for (const etapa of ["unidades", "areas", "diretorias", "especialidades"]) {
    await expect(page.locator(`[data-etapa="${etapa}"]`)).toHaveAttribute("data-ok", "sim");
  }
  await expect(page.getByTestId("ativar-entidade")).toHaveCount(0);
  await expect(page.locator('[data-org="DIR"] [data-org="GEFIN"]')).toBeVisible();
  await tela(page, "53-liame-entidade-implantacao");

  // Organograma: a tela nem oferece a ligação que formaria ciclo (o banco também recusa).
  const dir = page.locator('[data-area="DIR"]');
  await expect(dir.getByLabel("DIR ligada a").locator("option", { hasText: "Ligada a GEFIN" })).toHaveCount(0);

  // Segunda unidade (auditoria do PR #9): a tela passa para ela, e a área criada em seguida fica nela.
  await page.getByText("Nova unidade", { exact: true }).click();
  await page.getByLabel("Sigla da nova unidade").fill("UPA2");
  await page.getByLabel("Nome da nova unidade").fill("UPA fictícia");
  await page.getByRole("button", { name: "Criar unidade" }).click();
  await expect(page).toHaveURL(/\?unidade=[0-9a-f-]{36}&criada=1$/);
  await expect(page.getByRole("navigation", { name: "Unidade em exibição" }).getByRole("link", { name: "UPA2" })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("status").filter({ hasText: "Unidade criada" })).toBeVisible();
  await novaArea("DIRU", "Diretoria da UPA", "GER · Gestão", { diretoria: true, unidade: "UPA2" });
  const [lotacao] = await banco<{ sigla: string }>(
    `select u.sigla from area a join unidade u on u.id = a.unidade_id join entidade e on e.id = a.entidade_id
      where e.sigla = $1 and a.sigla = 'DIRU'`,
    [SIGLA],
  );
  expect(lotacao?.sigla).toBe("UPA2");

  // Busca no painel encontra a entidade nova; indicador de implantação conta ela.
  await page.goto(`/liame?q=${SIGLA}`);
  await expect(page.locator(`[data-entidade="${SIGLA}"]`)).toContainText("Em implantação");
});

test("equipe aprova o pedido de especialidade e confere o registro administrativo", async ({ page }) => {
  await entrarEquipe(page);
  await page.getByRole("link", { name: "Especialidades" }).first().click();
  const pedido = page.getByTestId("pedidos-especialidade").locator("li", { hasText: `Residência ${sufixo}` });
  const codigo = `R${sufixo.replace(/\d/g, (d) => "ABCDEFGHIJ"[Number(d)]!)}`.slice(0, 6);
  await pedido.getByLabel(`Código para Residência ${sufixo}`).fill(codigo);
  await pedido.getByRole("button", { name: `Aprovar Residência ${sufixo}` }).click();
  // No catálogo o nome fica num campo editável: confere o código e o valor do campo.
  const catalogo = page.getByTestId("catalogo-especialidades");
  await expect(catalogo).toContainText(codigo);
  await expect(catalogo.getByLabel(`Nome de ${codigo}`)).toHaveValue(`Residência ${sufixo}`);

  await page.getByRole("link", { name: "Registro administrativo" }).click();
  const lista = page.getByTestId("registro-lista");
  await expect(lista.locator('[data-operacao="entidade.incluir"]').first()).toContainText(SIGLA);
  // O Auth grava o cadastro sem dizer quem pediu (autor não comprovado, nunca presumido); o app
  // acrescenta a confirmação feita com a sessão do próprio titular (3ª auditoria do PR #9).
  await expect(lista.locator('[data-operacao="mfa.fator_cadastrado"]').first()).toContainText("Pelo serviço de autenticação · autor não comprovado");
  await expect(lista.locator('[data-operacao="mfa.autoria_confirmada"]').first()).toContainText("Equipe Liame");
  await tela(page, "54-liame-registro");
});

test("suspender pede confirmação com o cliente afetado, a sigla digitada e justificativa", async ({ page }) => {
  await entrarEquipe(page);
  const [faur] = await banco<{ id: string }>("select id from entidade where sigla = 'FAUR'");
  await page.goto(`/liame/entidades/${faur!.id}`);
  await page.getByTestId("suspender-entidade").click();
  const dialogo = page.getByRole("dialog", { name: "Suspender a entidade" });
  await expect(dialogo).toContainText("FAUR · Fundação Aurora (fictícia)");
  await expect(dialogo).toContainText("Ninguém da entidade entra mais no Liame");
  const botao = dialogo.getByRole("button", { name: "Suspender" });
  await expect(botao).toBeDisabled();
  await dialogo.getByLabel("Digite FAUR para confirmar").fill("faur");
  await expect(botao).toBeEnabled();
  await tela(page, "55-liame-confirmar-suspensao");
  // Não suspende: a FAUR é usada pelos testes seguintes.
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByTestId("situacao-entidade")).toContainText("Ativa");
});

test.describe("menu no nome e regra de recebimento", () => {
  test.beforeAll(async () => {
    // Helena (admin da FAUR) ganha duas áreas para trocar: GEFIN e a diretoria da UPAN.
    await banco(
      `insert into perfil (id, user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values
         ($1, $3, $4, 'area', $5, $6, 'Helena Duarte'), ($2, $3, $4, 'diretor', $5, $7, 'Helena Duarte')
       on conflict (id) do update set ativo = true`,
      [HELENA_GEFIN, HELENA_DIR, HELENA, FAUR, UPAN, UPAN_GEFIN, UPAN_DIR],
    );
    // O seed marca as linhas abertas como recebidas; aqui o processo chega "não visualizado" na GEFIN
    // e também na diretoria da UPAN (cenário da auditoria: aguardando recebimento em outra área).
    await banco("update processo_area set recebida_em = null, recebida_por = null where processo_id = $1 and area_id = $2", [
      PROCESSO_FAUR,
      UPAN_GEFIN,
    ]);
    await banco(
      `insert into processo_area (processo_id, entidade_id, area_id, papel) values ($1, $2, $3, 'providencias')
       on conflict (processo_id, area_id) do update set recebida_em = null, recebida_por = null`,
      [PROCESSO_FAUR, FAUR, UPAN_DIR],
    );
  });
  test.afterAll(async () => {
    await banco("update perfil set ativo = false where id in ($1, $2, $3)", [HELENA_GEFIN, HELENA_DIR, HELENA_AAIM]);
  });

  const recebidoEm = async (area: string) =>
    (await banco<{ recebida_em: string | null }>("select recebida_em from processo_area where processo_id = $1 and area_id = $2", [PROCESSO_FAUR, area]))[0]
      ?.recebida_em ?? null;

  test("consulta sem área não recebe; link direto com área recebe; trocar de área não abre o processo", async ({ page }) => {
    expect(await recebidoEm(UPAN_GEFIN)).toBeNull();
    await login(page, "helena@faur.liame.test");
    await expect(page).toHaveURL(/\/(\?.*)?$/);

    // Consulta da administração (sem área): vê, mas não registra recebimento.
    await page.goto(`/processos/${PROCESSO_FAUR}?como=${HELENA_ADMIN}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await recebidoEm(UPAN_GEFIN)).toBeNull();

    // Link direto com a área GEFIN: abertura intencional, registra.
    await page.goto(`/processos/${PROCESSO_FAUR}?como=${HELENA_GEFIN}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect.poll(() => recebidoEm(UPAN_GEFIN)).not.toBeNull();

    // Texto em edição: trocar de área pede confirmação; cancelar fica no processo.
    const campo = page.locator("main form textarea").filter({ visible: true }).first();
    await campo.fill("Despacho em edição (teste).");
    const menu = page.getByTestId("menu-usuario");
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeFocused();

    await menu.click();
    page.once("dialog", (d) => {
      expect(d.message()).toContain("Há texto não salvo neste formulário");
      void d.dismiss();
    });
    await page.locator(`[data-perfil="${HELENA_DIR}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/processos/${PROCESSO_FAUR}`));

    await menu.click();
    page.once("dialog", (d) => void d.accept());
    await page.locator(`[data-perfil="${HELENA_DIR}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/processos\\?como=${HELENA_DIR}&trocou=${PROCESSO_FAUR}`));
    await expect(page.getByTestId("aviso-troca").filter({ visible: true })).toContainText("Você trocou para");
    await tela(page, "56-troca-de-area");
    // A troca não registrou recebimento na diretoria; o aviso oferece abrir (abertura intencional).
    expect(await recebidoEm(UPAN_DIR)).toBeNull();
    await expect(page.getByTestId("aviso-troca").filter({ visible: true })).toContainText("nesta área?");

    // Seletor "Área em que estou" da tela do processo: mesma regra do menu (auditoria do PR #9).
    await page.goto(`/processos/${PROCESSO_FAUR}?como=${HELENA_GEFIN}`);
    const seletor = page.getByRole("navigation", { name: "Área em que estou" }).filter({ visible: true });
    const campo2 = page.locator("main form textarea").filter({ visible: true }).first();
    await campo2.fill("Outro despacho em edição (teste).");
    page.once("dialog", (d) => {
      expect(d.message()).toContain("Há texto não salvo neste formulário");
      void d.dismiss();
    });
    await seletor.locator(`[data-perfil-chip="${HELENA_DIR}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/processos/${PROCESSO_FAUR}\\?como=${HELENA_GEFIN}`));
    page.once("dialog", (d) => void d.accept());
    await seletor.locator(`[data-perfil-chip="${HELENA_DIR}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/processos\\?como=${HELENA_DIR}&trocou=${PROCESSO_FAUR}`));
    expect(await recebidoEm(UPAN_DIR)).toBeNull();
    // Já o link direto com a diretoria é abertura intencional: registra.
    await page.goto(`/processos/${PROCESSO_FAUR}?como=${HELENA_DIR}`);
    await expect.poll(() => recebidoEm(UPAN_DIR)).not.toBeNull();
  });

  test("seletor da tela do processo: perfil de consulta consulta o mesmo processo, sem receber", async ({ page }) => {
    await banco("update processo_area set recebida_em = null, recebida_por = null where processo_id = $1 and area_id = $2", [
      PROCESSO_FAUR,
      UPAN_GEFIN,
    ]);
    await login(page, "helena@faur.liame.test");
    await page.goto(`/processos/${PROCESSO_FAUR}?como=${HELENA_DIR}`);
    const seletor = page.getByRole("navigation", { name: "Área em que estou" }).filter({ visible: true });
    await seletor.locator(`[data-perfil-chip="${HELENA_ADMIN}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/processos/${PROCESSO_FAUR}\\?como=${HELENA_ADMIN}$`));
    await expect(page.getByTestId("sem-area").filter({ visible: true })).toBeVisible();
    expect(await recebidoEm(UPAN_GEFIN)).toBeNull();
  });

  test("entidade em implantação não tranca o trabalho na entidade ativa; troca de entidade pelo menu", async ({ page }) => {
    await banco(
      `insert into entidade (id, sigla, nome) values ($1, 'AAIM', 'Entidade em implantação (fictícia)') on conflict (id) do nothing`,
      [AAIM],
    );
    await banco(
      `insert into perfil (id, user_id, entidade_id, papel, nome_exibicao) values ($1, $2, $3, 'admin_entidade', 'Helena Duarte')
       on conflict (id) do update set ativo = true`,
      [HELENA_AAIM, HELENA, AAIM],
    );
    await login(page, "helena@faur.liame.test");
    // AAIM vem antes de FAUR na ordem, mas está em implantação: a entrada operacional é a FAUR.
    await expect(page).toHaveURL(/\/(\?.*)?$/);
    await expect(page.getByText("FAUR", { exact: true }).first()).toBeVisible();

    const menu = page.getByTestId("menu-usuario");
    await menu.click();
    await page.locator('[data-entidade-menu="AAIM"]').click();
    await expect(page).toHaveURL(/\/estrutura$/);
    await expect(page.getByTestId("aviso-implantacao")).toBeVisible();
    // A escolha vale nas próximas telas (até sair).
    await page.goto("/estrutura");
    await expect(page.getByTestId("aviso-implantacao")).toBeVisible();

    // Estrutura grande (auditoria do PR #9): 40 unidades × 30 áreas = 1.200, além do limite de 1.000
    // linhas por consulta. A tela mostra todas, inclusive as últimas, e o organograma também.
    await banco(
      `insert into unidade (entidade_id, sigla, nome)
         select $1, 'U' || lpad(g::text, 2, '0'), 'Unidade fictícia ' || g from generate_series(1, 40) g
         where not exists (select 1 from unidade where entidade_id = $1)`,
      [AAIM],
    );
    await banco(
      `insert into area (entidade_id, unidade_id, sigla, nome)
         select $1, u.id, 'A' || lpad(g::text, 2, '0'), 'Área fictícia ' || g
         from unidade u cross join generate_series(1, 30) g
         where u.entidade_id = $1 and not exists (select 1 from area a where a.unidade_id = u.id)`,
      [AAIM],
    );
    await page.goto("/estrutura");
    await expect(page.locator('[data-caminho="AAIM/U40/A30"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-caminho^='AAIM/U']")).toHaveCount(1200);
    await expect(page.getByTestId("organograma").locator("[data-org]")).toHaveCount(1200);

    await menu.click();
    await page.locator('[data-entidade-menu="FAUR"]').click();
    // Sai da tela com 1.200 áreas (pesada no runner): espera maior que o padrão.
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await expect(page.getByTestId("aviso-implantacao")).toHaveCount(0);
  });

  test("duas abas: trocar de entidade numa não grava o formulário da outra no cliente errado", async ({ page, context }) => {
    await login(page, "helena@faur.liame.test");
    // Aba 1: a estrutura da FAUR, com uma unidade e um feriado em edição.
    await page.goto("/estrutura");
    await expect(page.getByTestId("aviso-implantacao")).toHaveCount(0);
    await page.getByLabel("Sigla da nova unidade").fill(`T${sufixo}`);
    await page.getByLabel("Nome da nova unidade").fill("Unidade da aba antiga (fictícia)");
    // Aba 2 (mesma sessão, mesmo navegador): troca para a AAIM.
    const aba2 = await context.newPage();
    await aba2.goto("/");
    await aba2.getByTestId("menu-usuario").click();
    await aba2.locator('[data-entidade-menu="AAIM"]').click();
    await expect(aba2).toHaveURL(/\/estrutura$/, { timeout: 15_000 });
    // Aba 1 salva: recusado, nada gravado em nenhuma das duas entidades.
    await page.getByRole("button", { name: "Criar unidade" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "A entidade em uso foi alterada em outra aba" })).toBeVisible();
    expect(await banco("select entidade_id from unidade where sigla = $1", [`T${sufixo}`])).toEqual([]);
    // Recarregada, a aba 1 mostra a entidade em uso (AAIM), e o que se gravar dali vai para ela.
    await page.goto("/feriados");
    await expect(page.getByTestId("aviso-implantacao")).toBeVisible();
    await aba2.close();
  });
});
