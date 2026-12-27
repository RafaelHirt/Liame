import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { codigoTotp, proximoPasso } from "./totp";

// Troca de usuário na homologação (plano v4, docs/PLANO-troca-de-usuario.md). Precisa do Supabase
// local com a Edge Function trocar-usuario. Tudo fictício e criado aqui: uma pessoa da equipe e
// duas contas de teste da HMTJ (protocolo e GEMOD), desligadas no fim.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const SENHA = "LiameDemo2026"; // senha FICTÍCIA
const HMTJ = "10000000-0000-4000-8000-000000000001";
const HEAL = "20000000-0000-4000-8000-000000000001";
const DIREX = "30000000-0000-4000-8000-000000000001";
const GEMOD = "30000000-0000-4000-8000-000000000004";
const METAS = "70000000-0000-4000-8000-000000000001";
const sufixo = String(Date.now() % 100_000);
const EQUIPE = `troca.equipe.${sufixo}@liame.test`;
const PROTOCOLO = { email: `protocolo.${sufixo}@hmtj.liame.test`, nome: `Paulo Prado ${sufixo} (fictício)` };
const AREA = { email: `gemod.${sufixo}@hmtj.liame.test`, nome: `Gina Moura ${sufixo} (fictícia)` };
const ids: Record<string, string> = {};
let segredo = "";

async function banco<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

async function criarConta(email: string) {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.createUser({ email, password: SENHA, email_confirm: true });
  if (error || !data.user) throw new Error("não criou a conta fictícia");
  return data.user.id;
}

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login" || url.searchParams.has("erro"));
}

async function cadastrarFator(page: Page, nome: string) {
  await page.getByLabel("Nome do fator").fill(nome);
  await page.getByRole("button", { name: "Gerar QR code" }).click();
  const s = (await page.getByTestId("segredo-totp").textContent())!.trim();
  if (!segredo) segredo = s;
  await page.getByLabel("Código de 6 números").fill(codigoTotp(s));
  await page.getByRole("button", { name: "Confirmar fator" }).click();
}

/** Equipe: senha → segundo fator (cadastra o autenticador na primeira vez) → /liame. */
async function segundoFator(page: Page) {
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);
  if (!segredo) {
    await cadastrarFator(page, "Celular");
  } else {
    await proximoPasso(); // um autenticador só: a tela não pede para escolher qual
    await page.getByLabel("Código de 6 números").fill(codigoTotp(segredo));
    await page.getByRole("button", { name: "Entrar no Ambiente Liame" }).click();
  }
  await expect(page).toHaveURL(/\/liame$/);
}

const faixa = (page: Page) => page.getByTestId("faixa-teste");

test.beforeAll(async () => {
  ids.equipe = await criarConta(EQUIPE);
  await banco("insert into equipe_liame (user_id, nome) values ($1, 'Equipe da Troca (fictícia)')", [ids.equipe]);
  ids.protocolo = await criarConta(PROTOCOLO.email);
  ids.area = await criarConta(AREA.email);
  await banco(
    `insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao)
     values ($1, $3, 'area', null, $4, $6), ($2, $3, 'area', $5, $7, $8)`,
    [ids.protocolo, ids.area, HMTJ, DIREX, HEAL, PROTOCOLO.nome, GEMOD, AREA.nome],
  );
  await banco("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
});

test.afterAll(async () => {
  await banco("delete from privado.conta_ficticia where user_id = any($1::uuid[])", [[ids.protocolo, ids.area]]);
  await banco("delete from privado.configuracao where chave = 'troca_de_usuario'");
  await banco("update perfil set ativo = false where user_id = any($1::uuid[])", [[ids.protocolo, ids.area]]);
  await banco("update equipe_liame set ativo = false where user_id = $1", [ids.equipe]);
});

test("equipe marca as contas, entra como protocolo, troca para a área e volta com o segundo fator", async ({ page, browser }) => {
  await login(page, EQUIPE);
  await segundoFator(page);

  // Marca as duas contas de teste na página da entidade (um clique cada).
  await page.goto(`/liame/entidades/${HMTJ}`);
  const contas = page.getByTestId("contas-da-entidade");
  for (const c of [PROTOCOLO, AREA]) {
    await contas.getByRole("button", { name: `Conta de teste: ${c.nome}` }).click();
    await expect(page.getByRole("status").filter({ hasText: "Conta disponível para testes." })).toBeVisible();
    await expect(contas.getByRole("button", { name: `Conta de teste: ${c.nome}` })).toHaveAttribute("aria-pressed", "true");
  }

  // Organograma da implantação: a conta de teste aparece na caixa dela, com o selo (não conta como pessoa).
  await page.goto(`/liame/entidades/${HMTJ}?etapa=4&quadro=${HEAL}`);
  // No seed, a GEMOD da HEAL pode estar solta ou no desenho: o selo aparece nos dois.
  const gemod = page.locator('[data-caixa="GEMOD"]').first();
  await expect(gemod.getByTestId("selo-teste")).toHaveText(/conta(s)? de teste/);
  await gemod.click();
  await expect(page.locator(`[data-conta-teste="${AREA.nome}"]`)).toContainText("teste");
  await page.screenshot({ path: "test-results/telas/57-organograma-contas-de-teste.png" });

  // Entrar como… (um clique): a faixa mostra quem, a entidade, a caixa, quem testa e o fim.
  await page.getByRole("link", { name: "Entrar como…" }).click();
  await page.getByRole("button", { name: `Entrar como ${PROTOCOLO.nome}` }).click();
  await expect(faixa(page)).toContainText(`Você está como ${PROTOCOLO.nome}`);
  await expect(faixa(page)).toContainText("HMTJ/DIREX");
  await expect(faixa(page)).toContainText(`teste de troca.equipe.${sufixo}`);
  await expect(page.getByTestId("fim-do-teste")).toHaveText(/termina às \d\d:\d\d · faltam 7 h 5\d min|termina às \d\d:\d\d · faltam 8 h 00 min/);
  await expect(page.getByTestId("usuario-nome")).toHaveText(PROTOCOLO.nome);
  const doProtocolo = await page.context().cookies();

  // Trocar para a área (um clique). A sessão anterior para na hora.
  await faixa(page).getByText("Trocar").click();
  await faixa(page).getByRole("button", { name: `Entrar como ${AREA.nome}` }).click();
  await expect(faixa(page)).toContainText(`Você está como ${AREA.nome}`);
  await expect(faixa(page)).toContainText("HMTJ/HEAL/GEMOD");
  const antiga = await browser.newContext();
  try {
    await antiga.addCookies(doProtocolo);
    const p = await antiga.newPage();
    await p.goto("/");
    await expect(p).toHaveURL(/\/login\?erro=teste-encerrado/);
    await expect(p.getByRole("alert").filter({ hasText: "O teste terminou" })).toHaveText("O teste terminou. Entre de novo com a conta da equipe Liame.");
  } finally {
    await antiga.close();
  }

  // A área abre um processo: o acesso fica ligado à pessoa real da equipe (só na auditoria).
  await page.goto(`/processos/${METAS}`);
  await expect(page.getByRole("main").getByText(/Seu acesso a este documento foi registrado/).first()).toBeVisible();
  // O acesso fica na conta fictícia (o que a tela mostra); a pessoa real só na auditoria (S1).
  const acessos = await banco<{ user_id: string; processo_id: string; equipe_user_id: string }>(
    `select d.user_id, doc.processo_id, s.equipe_user_id
       from privado.acao_teste a
       join privado.sessao_teste s on s.id = a.sessao_teste_id
       join public.acesso_documento d on d.id::text = a.linha_id
       join public.documento doc on doc.id = d.documento_id
      where a.tabela = 'acesso_documento' and s.equipe_user_id = $1`,
    [ids.equipe],
  );
  expect(acessos.length).toBeGreaterThan(0);
  for (const a of acessos) expect(a).toEqual({ user_id: ids.area, processo_id: METAS, equipe_user_id: ids.equipe });
  const registro = await banco("select autor_tipo from registro_administrativo where autor = $1 and operacao = 'entrar_como_conta_de_teste'", [ids.equipe]);
  expect(registro).toHaveLength(2);

  // Voltar para mim: login da equipe com o e-mail preenchido (fora da URL: I4) e o segundo fator de novo.
  await faixa(page).getByRole("button", { name: "Voltar para mim" }).click();
  await expect(page).toHaveURL(/\/login\?/);
  await expect(page.getByLabel("E-mail")).toHaveValue(EQUIPE);
  expect(page.url()).not.toContain(encodeURIComponent(EQUIPE));
  expect(page.url()).not.toContain("liame.test");
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await segundoFator(page);
  expect(await banco("select motivo_encerramento from privado.sessao_teste where equipe_user_id = $1", [ids.equipe]))
    .toEqual([{ motivo_encerramento: "voltou" }]);
});

test("conta de teste não entra pelo login com senha e a sessão aberta é apagada (I3)", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(PROTOCOLO.email);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "conta de teste" })).toHaveText(
    "Esta é uma conta de teste da homologação: ela só entra pelo “Entrar como…” da equipe Liame.",
  );
  await expect(page).toHaveURL(/\/login$/);
  expect(await banco("select count(*)::int as n from auth.sessions where user_id = $1", [ids.protocolo])).toEqual([{ n: 0 }]);
});

test("recurso desligado durante o teste: a próxima ação leva ao login da equipe", async ({ page }) => {
  await login(page, EQUIPE);
  await segundoFator(page);
  await page.goto("/liame/entrar-como");
  await page.getByRole("button", { name: `Entrar como ${PROTOCOLO.nome}` }).click();
  await expect(faixa(page)).toBeVisible();
  await banco("delete from privado.configuracao where chave = 'troca_de_usuario'");
  try {
    await page.reload();
    await expect(page).toHaveURL(/\/login\?erro=teste-encerrado/);
    await expect(page.getByRole("alert").filter({ hasText: "O teste terminou" })).toHaveText("O teste terminou. Entre de novo com a conta da equipe Liame.");
  } finally {
    await banco("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
  }
  expect(await banco("select count(*)::int as n from privado.sessao_teste where equipe_user_id = $1 and motivo_encerramento = 'recurso_desligado'", [ids.equipe]))
    .toEqual([{ n: 1 }]);
});

test("duas sessões da equipe na mesma conta: com a consulta falhando, a faixa continua e sair não derruba a outra (B2, I5)", async ({ page, browser }) => {
  await login(page, EQUIPE);
  await segundoFator(page);
  await page.goto("/liame/entrar-como");
  await page.getByRole("button", { name: `Entrar como ${PROTOCOLO.nome}` }).click();
  await expect(faixa(page)).toContainText(`Você está como ${PROTOCOLO.nome}`);

  const outro = await browser.newContext();
  try {
    const b = await outro.newPage();
    await login(b, EQUIPE);
    await segundoFator(b);
    await b.goto("/liame/entrar-como");
    await b.getByRole("button", { name: `Entrar como ${PROTOCOLO.nome}` }).click();
    await expect(faixa(b)).toContainText(`Você está como ${PROTOCOLO.nome}`);

    // A consulta da faixa e do sair passa a falhar (permissão retirada só durante o teste).
    await banco("revoke execute on function public.minha_sessao_teste() from authenticated");
    try {
      await page.reload();
      await expect(faixa(page)).toContainText("Você está numa sessão de teste");
      await page.getByTestId("menu-usuario").click();
      await page.getByRole("menuitem", { name: "Sair" }).click();
      await expect(page).toHaveURL(/\/login$/);
    } finally {
      await banco("grant execute on function public.minha_sessao_teste() to authenticated");
    }
    // A outra sessão segue, com a faixa completa.
    await b.reload();
    await expect(faixa(b)).toContainText(`Você está como ${PROTOCOLO.nome}`);
    const sessoes = await banco<{ motivo_encerramento: string | null }>(
      "select motivo_encerramento from privado.sessao_teste where equipe_user_id = $1 order by iniciada_em desc limit 2",
      [ids.equipe],
    );
    // A mais recente (a outra sessão) segue aberta; a que saiu foi encerrada.
    expect(sessoes).toEqual([{ motivo_encerramento: null }, { motivo_encerramento: "saiu" }]);
    await faixa(b).getByRole("button", { name: "Voltar para mim" }).click();
    await expect(b).toHaveURL(/\/login\?/);
  } finally {
    await outro.close();
  }
});

test("Ambiente Liame com a sessão revogada (saiu em outra aba): vai ao login, sem tela de erro (I3 da 3ª auditoria)", async ({ page }) => {
  await login(page, EQUIPE);
  await segundoFator(page);
  // A sessão some do Auth (como a saída em outra aba); este navegador ainda tem o token válido.
  await banco("delete from auth.sessions where user_id = $1", [ids.equipe]);
  await page.goto("/liame/entrar-como");
  await expect(page).toHaveURL(/\/login(\?volta=[^&]*)?$/);
  await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
  await expect(page.getByText("Não foi possível conferir o acesso")).toHaveCount(0);
});
