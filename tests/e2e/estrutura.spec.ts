import { expect, type Page, test } from "@playwright/test";

// Estes fluxos precisam do Supabase local (Auth + API): `npx supabase start`.
// No CI eles sempre rodam (E2E_SUPABASE=1 é definido no workflow).
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local

/** Print da tela para o Pull Request (vai como artefato do CI). */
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

test("senha errada mostra erro e não entra", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("marta@hmtj.liame.test");
  await page.getByLabel("Senha").fill("senha-errada-123");
  await page.getByRole("button", { name: "Entrar" }).click();
  // Escopo no formulário: o Next também tem um role="alert" (anunciador de rota).
  await expect(page.locator("form").getByRole("alert")).toHaveText("E-mail ou senha incorretos.");
  await expect(page).toHaveURL(/\/login/);
});

test("admin da HMTJ vê a estrutura, cria e desativa uma área", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  await expect(page.getByTestId("usuario-nome")).toHaveText("Marta Ribeiro");
  await expect(page.getByTestId("perfis")).toContainText("Administração da entidade");
  await tela(page, "01-inicio-admin");

  await page.getByRole("link", { name: "Unidades e áreas" }).click();
  // Linha da área (o caminho também aparece nas opções de redistribuição).
  await expect(page.locator('[data-caminho="HMTJ/HEAL/GEMOD"]')).toBeVisible();
  await expect(page.getByText("FAUR/UPAN/DIR")).toHaveCount(0);
  await tela(page, "02-estrutura-admin");

  const sigla = `QA${Date.now() % 100000}`;
  const heal = page.locator('[data-unidade="HEAL"]');
  await heal.getByText("Nova área em HEAL").click();
  await heal.getByLabel("Sigla da nova área").fill(sigla.toLowerCase());
  await heal.getByLabel("Nome da nova área").fill("Gerência de Qualidade (teste)");
  await heal.getByRole("button", { name: "Criar área" }).click();
  await expect(heal.getByRole("status")).toHaveText(`Área ${sigla} criada.`);

  const linha = page.locator(`[data-caminho="HMTJ/HEAL/${sigla}"]`);
  await expect(linha).toBeVisible();
  await linha.getByRole("button", { name: `Desativar HMTJ/HEAL/${sigla}` }).click();
  await expect(linha.getByText("Inativa")).toBeVisible();
  await page.goto("/usuarios");
  await expect(page.getByRole("cell", { name: "Juliana Costa", exact: true })).toBeVisible();
  await tela(page, "03-usuarios-admin");
});

test("sigla repetida é recusada com mensagem clara", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  await page.goto("/estrutura");
  const heal = page.locator('[data-unidade="HEAL"]');
  await heal.getByText("Nova área em HEAL").click();
  await heal.getByLabel("Sigla da nova área").fill("GEMOD");
  await heal.getByLabel("Nome da nova área").fill("Duplicada");
  await heal.getByRole("button", { name: "Criar área" }).click();
  await expect(heal.getByRole("alert")).toHaveText("Já existe um cadastro com essa sigla.");
});

test("admin de outra entidade não enxerga nada da HMTJ", async ({ page }) => {
  await entrar(page, "helena@faur.liame.test");
  await page.goto("/estrutura");
  await expect(page.locator('[data-caminho="FAUR/UPAN/DIR"]')).toBeVisible();
  await expect(page.getByText("HMTJ/HEAL/GEMOD")).toHaveCount(0);
  await page.goto("/usuarios");
  await expect(page.getByRole("cell", { name: "Helena Duarte", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Marta Ribeiro", exact: true })).toHaveCount(0);
});

test("usuário de área lê a estrutura sem poder alterar", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await expect(page.getByTestId("perfis")).toContainText("HMTJ/HEAL/GEMOD");
  await page.goto("/estrutura");
  await expect(page.getByText("Só a administração da entidade pode alterá-la.")).toBeVisible();
  await expect(page.getByText("Nova área em HEAL")).toHaveCount(0);
  await tela(page, "04-estrutura-area-leitura");
  await expect(page.getByRole("button", { name: /Desativar/ })).toHaveCount(0);
  await page.goto("/usuarios");
  await expect(page.getByText("Só a administração da entidade vê os perfis de todos.")).toBeVisible();
});

test("troca de diretoria pela interface: transfere o diretor antes de desativar a antiga", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  await page.goto("/estrutura");
  const heal = page.locator('[data-unidade="HEAL"]');
  const antiga = page.locator('[data-caminho="HMTJ/HEAL/DIR"]');

  // Com o diretor lotado nela, a diretoria não pode ser desativada.
  await antiga.getByRole("button", { name: "Desativar HMTJ/HEAL/DIR" }).click();
  await expect(antiga.getByRole("alert")).toContainText("Há pessoas lotadas nesta área");

  const sigla = `DR${Date.now() % 100000}`;
  await heal.getByText("Nova área em HEAL").click();
  await heal.getByLabel("Sigla da nova área").fill(sigla);
  await heal.getByLabel("Nome da nova área").fill("Nova diretoria (teste)");
  await heal.getByRole("button", { name: "Criar área" }).click();
  await expect(heal.getByRole("status")).toHaveText(`Área ${sigla} criada.`);

  await page.goto("/usuarios");
  const carlos = page.getByRole("row", { name: /Carlos Mendes/ });
  await carlos.getByLabel("Nova lotação de Carlos Mendes").selectOption({ label: `HMTJ/HEAL/${sigla}` });
  await carlos.getByRole("button", { name: "Transferir Carlos Mendes" }).click();
  await expect(carlos.getByRole("status")).toHaveText("Lotação transferida.");
  await expect(carlos.getByText(`HMTJ/HEAL/${sigla}`).first()).toBeVisible();

  await page.goto("/estrutura");
  // Processos abertos na diretoria antiga vão para a nova antes da desativação.
  await antiga.getByRole("button", { name: "Desativar HMTJ/HEAL/DIR" }).click();
  await expect(antiga.getByRole("alert")).toContainText("Há processos abertos nesta área");
  await expect(antiga.getByText(/processos? abertos?$/)).toBeVisible();
  await antiga.getByLabel("Destino dos processos de HMTJ/HEAL/DIR").selectOption({ label: `HMTJ/HEAL/${sigla}` });
  await antiga.getByRole("button", { name: "Redistribuir processos de HMTJ/HEAL/DIR" }).click();
  // Sem processos abertos, o selo e o formulário de redistribuição somem da área.
  await expect(antiga.getByText(/processos? abertos?$/)).toHaveCount(0);
  await antiga.getByRole("button", { name: "Desativar HMTJ/HEAL/DIR" }).click();
  await expect(antiga.getByText("Inativa")).toBeVisible();
  const nova = page.locator(`[data-caminho="HMTJ/HEAL/${sigla}"]`);
  await nova.getByRole("button", { name: `Marcar HMTJ/HEAL/${sigla} como diretoria` }).click();
  await expect(nova.getByText("Diretoria", { exact: true })).toBeVisible();
});

test("perfil inativo com área desativada: admin transfere e depois reativa", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  await page.goto("/usuarios");
  const roberto = page.getByRole("row", { name: /Roberto Lima/ });
  await roberto.getByRole("button", { name: "Desativar perfil de Roberto Lima" }).click();
  await expect(roberto.getByText("Inativo", { exact: true })).toBeVisible();

  await page.goto("/estrutura");
  const gefin = page.locator('[data-caminho="HMTJ/HEAL/GEFIN"]');
  await expect(gefin.getByText(/processos? abertos?$/)).toBeVisible();
  await gefin.getByLabel("Destino dos processos de HMTJ/HEAL/GEFIN").selectOption({ label: "HMTJ/HEAL/GEMOD" });
  await gefin.getByRole("button", { name: "Redistribuir processos de HMTJ/HEAL/GEFIN" }).click();
  await expect(gefin.getByText(/processos? abertos?$/)).toHaveCount(0);
  await gefin.getByRole("button", { name: "Desativar HMTJ/HEAL/GEFIN" }).click();
  await expect(gefin.getByText("Inativa")).toBeVisible();

  await page.goto("/usuarios");
  await roberto.getByRole("button", { name: "Reativar perfil de Roberto Lima" }).click();
  await expect(roberto.getByRole("alert")).toHaveText(
    "A lotação deste perfil está inativa. Transfira para uma área ativa antes de reativar.",
  );
  await roberto.getByLabel("Nova lotação de Roberto Lima").selectOption({ label: "HMTJ/HEAL/GEMOD" });
  await roberto.getByRole("button", { name: "Transferir Roberto Lima" }).click();
  await expect(roberto.getByRole("status")).toHaveText("Lotação transferida.");
  await roberto.getByRole("button", { name: "Reativar perfil de Roberto Lima" }).click();
  await expect(roberto.getByText("Ativo", { exact: true })).toBeVisible();
  await tela(page, "05-perfil-reativado-apos-transferencia");
});

test("monitora da Liame vê só as unidades que acompanha", async ({ page }) => {
  await entrar(page, "bianca@liame.test");
  await page.goto("/estrutura");
  await expect(page.getByText("HMTJ/HEAL/GEMOD")).toBeVisible();
  await expect(page.getByText("HMTJ/HCRI/GEMOD")).toBeVisible();
  await expect(page.getByText("HMTJ/UPAS/DIR")).toHaveCount(0);
});

test("usuário sem perfil vê o aviso no login, sem ciclo de redirecionamento", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("semperfil@liame.test");
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/login\?erro=sem-perfil/);
  await expect(page.getByText("Seu usuário ainda não tem perfil ativo")).toBeVisible();
  await page.getByRole("button", { name: "Sair desta conta" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("sair encerra a sessão", async ({ page }) => {
  await entrar(page, "bianca@liame.test");
  await expect(page.getByTestId("perfis")).toContainText("Monitor da Liame");
  // "Sair" fica no menu do nome do usuário.
  await page.getByTestId("menu-usuario").click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});
