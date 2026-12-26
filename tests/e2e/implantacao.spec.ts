import { expect, type Locator, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { codigoTotp, proximoPasso } from "./totp";

// Fases 2.5a e 2.5b1 · Implantação (precisa do Supabase local, com TOTP ligado no config). Roda depois de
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

/** Captura de tela para o artefato do CI. `ocultar`: o que nunca pode aparecer (links de convite, I2). */
async function tela(page: Page, nome: string, ocultar: Locator[] = []) {
  await page.screenshot({ path: `test-results/telas/${nome}.png`, fullPage: true, mask: ocultar, maskColor: "#1f2937" });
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

/** E-mail da conta conectada neste navegador (cookie de sessão do Supabase), ou null. */
async function emailDaSessao(page: Page): Promise<string | null> {
  const partes = (await page.context().cookies())
    .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  if (!partes.length) return null;
  const bruto = partes.map((c) => c.value).join("");
  const json = bruto.startsWith("base64-") ? Buffer.from(bruto.slice(7), "base64url").toString("utf8") : decodeURIComponent(bruto);
  // Cookie que existe mas não se lê falha o teste: não pode passar por "desconectado".
  const email = (JSON.parse(json) as { user?: { email?: string } }).user?.email;
  if (!email) throw new Error("Cookie de sessão sem e-mail: formato inesperado.");
  return email;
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

/** Entra como equipe: senha → segundo fator (cadastra o autenticador na primeira vez) → /liame. */
async function entrarEquipe(page: Page) {
  await login(page, EQUIPE);
  await expect(page).toHaveURL(/\/liame\/segundo-fator$/);
  const primeiraVez = segredos.length === 0;
  if (primeiraVez) {
    await expect(page.getByRole("heading", { name: "Cadastre o segundo fator" })).toBeVisible();
    await tela(page, "50-liame-segundo-fator");
    // Um autenticador basta: cadastrou, entra direto no /liame.
    await cadastrarFator(page, "Celular");
  } else {
    await expect(page.getByRole("heading", { name: "Digite o código do autenticador" })).toBeVisible();
    await proximoPasso(); // um autenticador só: a tela não pede para escolher qual
    await page.getByLabel("Código de 6 números").fill(codigoTotp(segredos[0]!));
    await page.getByRole("button", { name: "Entrar no Ambiente Liame" }).click();
  }
  await expect(page).toHaveURL(/\/liame$/);
  await expect(page.getByRole("heading", { name: "Painel das entidades" })).toBeVisible();
  if (primeiraVez) {
    // Um autenticador basta; o de reserva é opcional, em "Meu segundo fator".
    await page.goto("/liame/seguranca");
    await expect(page.getByTestId("fatores").getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Autenticador de reserva (opcional)" })).toBeVisible();
    await tela(page, "51-liame-meu-segundo-fator");
    await page.goto("/liame");
  }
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
  await page.goto("/liame/temas");
  await expect(page).toHaveURL(/\/liame\/sem-acesso$/);
});

test("administração do cliente edita área, liga no organograma e pede especialidade", async ({ page }) => {
  await login(page, "marta@hmtj.liame.test");
  await page.goto("/estrutura");
  // GEMOD (a GEFIN da HEAL é desativada em estrutura.spec.ts; área inativa não se edita).
  const gemod = page.locator('[data-caminho="HMTJ/HEAL/GEMOD"]');
  await expect(gemod).toContainText("PLA · Planejamento");
  await gemod.getByText("Editar nome, tema ou ligação").click();
  await gemod.getByLabel("GEMOD ligada a").selectOption({ label: "Ligada a DIREX" });
  await gemod.getByRole("button", { name: "Salvar GEMOD" }).click();
  await expect(gemod.getByRole("status")).toHaveText("Salvo.");
  // Organograma: GEMOD aparece abaixo da DIREX.
  await expect(page.locator('[data-org="DIREX"] [data-org="GEMOD"]')).toBeVisible();
  await page.getByLabel("Nome do tema pedido").fill(`Residência ${sufixo}`);
  await page.getByLabel("Motivo do pedido").fill("Área de residência médica sem especialidade adequada (teste).");
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByText("Pedido enviado à equipe Liame.")).toBeVisible();
  await tela(page, "51-estrutura-organograma");
});

test("equipe entra só com segundo fator", async ({ page }) => {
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
});

// ------------------------------------------------------------------ Fase 2.5b1 · jornada do zero
// Critério de conclusão da 2.5b1: numa entidade criada do zero (sem os cadastros do seed), a equipe
// percorre as 7 etapas, gera os links (D8: copiados, sem e-mail), as pessoas aceitam, a equipe
// confirma o administrador e ativa, e a funcionária inicia o primeiro processo.
const dominio = `${SIGLA.toLowerCase()}.liame.test`;
const ANA = { nome: "Ana Jornada Teste", email: `ana@${dominio}`, cpf: "526.018.159-06" };
const CARLA = { nome: "Carla Jornada Teste", email: `carla@${dominio}`, cpf: "083.016.613-05" };
const SENHA_NOVA = "SenhaFicticia2026";
const TEMA = `Contratos ${sufixo}`;
const CODIGO_TEMA = `C${sufixo.replace(/\d/g, (d) => "ABCDEFGHIJ"[Number(d)]!)}`.slice(0, 6);
// Segundo tema, criado no próprio teste e sem caixa: o Testar mostra a ida à diretoria (I7).
const TEMA_SEM_CAIXA = `Sem caixa ${sufixo}`;
const links: Record<string, string> = {};
let entidadeId = "";

test("equipe implanta uma entidade do zero nas 5 abas e gera os links de convite", async ({ page }) => {
  test.setTimeout(240_000);
  await entrarEquipe(page);

  // Nova entidade: nasce em implantação, já com a Diretoria Executiva, e abre o passo a passo.
  // Pacote UX: o formulário abre no botão "Nova entidade" do painel.
  await page.getByTestId("nova-entidade").click();
  await page.getByLabel("Sigla da entidade").fill(SIGLA);
  await page.getByLabel("Nome da entidade").fill(`Entidade da jornada ${sufixo} (fictícia)`);
  // Sem justificativa; CNPJ opcional já na criação (ajustes da homologação).
  // C4/U15: a máscara aparece enquanto se digita só números; CNPJ com dígito errado volta com erro e
  // nada do que foi digitado some (estado controlado do CampoCnpj preservado).
  const campoCnpj = page.getByLabel("CNPJ da entidade");
  await campoCnpj.pressSequentially("11222333000180");
  await expect(campoCnpj).toHaveValue("11.222.333/0001-80");
  await page.getByRole("button", { name: "Criar entidade" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("CNPJ inválido");
  await expect(campoCnpj).toHaveValue("11.222.333/0001-80");
  await expect(page.getByLabel("Sigla da entidade")).toHaveValue(SIGLA);
  await campoCnpj.fill("");
  await campoCnpj.pressSequentially("11222333000181");
  await expect(campoCnpj).toHaveValue("11.222.333/0001-81");
  await page.getByRole("button", { name: "Criar entidade" }).click();
  await expect(page).toHaveURL(/\/liame\/entidades\/[0-9a-f-]{36}$/);
  entidadeId = page.url().match(/entidades\/([0-9a-f-]{36})/)![1]!;
  await expect(page.getByTestId("situacao-entidade")).toContainText("Em implantação");
  // C4: a máscara é só na tela; no banco ficam os dígitos.
  const [cnpj] = await banco<{ cnpj: string }>("select cnpj from entidade where id = $1", [entidadeId]);
  expect(cnpj?.cnpj).toBe("11222333000181");
  // C6: a barra do Continuar fica à vista no celular, sem rolar até o fim.
  await page.setViewportSize({ width: 390, height: 844 });
  const barra = page.getByTestId("barra-etapa");
  await expect(barra).toBeInViewport();
  const pos = await barra.boundingBox();
  expect(pos!.y + pos!.height).toBeLessThanOrEqual(844 + 1);
  await page.setViewportSize({ width: 1280, height: 720 });

  // 1 · Entidade: CNPJ (fictício, com dígitos válidos).
  await expect(page.locator('[aria-current="step"]')).toContainText("Entidade");
  await expect(page.getByLabel("CNPJ", { exact: true })).toHaveValue("11.222.333/0001-81");
  // Corrige o CNPJ (outro fictício válido) e salva.
  await page.getByLabel("CNPJ", { exact: true }).fill("11444777000161");
  await expect(page.getByLabel("CNPJ", { exact: true })).toHaveValue("11.444.777/0001-61");
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByTestId("aviso-funil")).toContainText("Entidade salva.");
  await tela(page, "60-funil-1-entidade");

  // 2 · Unidades: nasce com a Diretoria.
  // Pacote UX: 5 abas; Unidades e Cargos ficam juntos em "Estrutura".
  await page.getByTestId("continuar").click();
  await expect(page.locator('[aria-current="step"]')).toContainText("Estrutura");
  await page.getByLabel("Sigla", { exact: true }).fill("HJ");
  await page.getByLabel("Nome", { exact: true }).fill("Hospital da Jornada (fictício)");
  await page.getByRole("button", { name: "Criar unidade" }).click();
  await expect(page.locator('[data-unidade="HJ"]')).toContainText("1 caixa");
  // I3 da auditoria do PR #12: nome recusado não fica na lista como se estivesse salvo.
  await page.getByRole("button", { name: "Renomear HJ: Hospital da Jornada (fictício)" }).click();
  await page.getByLabel("Nome da unidade HJ").fill("X");
  await page.getByLabel("Nome da unidade HJ").press("Enter");
  await expect(page.getByTestId("aviso-funil")).toContainText("Informe o nome.");
  await expect(page.getByRole("button", { name: "Renomear HJ: Hospital da Jornada (fictício)" })).toBeVisible();
  await tela(page, "61-funil-2-unidades");

  // 3 · Cargos: importa o catálogo padrão.
  await expect(page.locator('[aria-current="step"]')).toContainText("Estrutura"); // mesma aba, logo abaixo
  await page.getByRole("button", { name: /Importar todos que faltam/ }).click();
  await expect(page.locator('[data-cargo="Analista"]')).toBeVisible();
  await expect(page.getByRole("button", { name: /Importar todos que faltam/ })).toBeDisabled();
  // Cargo só do Corporativo: desmarca "Marcar todos" e marca só o Corporativo.
  await page.getByLabel("Novo cargo").fill("Assessor(a) da presidência");
  await page.getByLabel("Marcar todos").uncheck();
  await page.getByLabel("Vale para o Corporativo").check();
  await page.getByRole("button", { name: "Criar cargo" }).click();
  await expect(page.locator('[data-cargo="Assessor(a) da presidência"]')).toContainText("Só Corporativo");
  await tela(page, "62-funil-3-cargos");

  // 4 · Organograma e pessoas: caixa nova entra solta; arrastar para a Diretoria.
  await page.getByTestId("continuar").click();
  await expect(page.locator('[aria-current="step"]')).toContainText("Pessoas");
  // "Para liberar" ao lado em todas as abas (menos Liberar acesso): o que falta, com a barra de progresso.
  const paraLiberar = page.getByTestId("para-liberar");
  await expect(paraLiberar).toBeVisible();
  await expect(paraLiberar.locator('[data-pendencia="entidade"]')).toHaveAttribute("data-ok", "sim");
  await expect(paraLiberar.locator('[data-pendencia="administrador"]')).toHaveAttribute("data-ok", "nao");
  // S3 (auditoria do PR #26): a contagem e a barra batem com os obrigatórios do próprio quadro.
  const [feitos, total] = ((await paraLiberar.getByTestId("para-liberar-contagem").innerText()).match(/(\d+) de (\d+) obrigatórios/) ?? [])
    .slice(1)
    .map(Number);
  expect(total).toBeGreaterThan(0);
  expect(feitos).toBeLessThan(total!); // falta o administrador
  await expect(paraLiberar.getByTestId("para-liberar-barra")).toHaveAttribute("data-percentual", String(Math.round((feitos! / total!) * 100)));
  await expect(paraLiberar.getByTestId("para-liberar-barra")).toHaveAttribute("style", new RegExp(`width: ${Math.round((feitos! / total!) * 100)}%`));
  await expect(page.getByRole("button", { name: "HJ", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "+ Nova caixa" }).click();
  const caixa = page.getByRole("dialog", { name: "Nova caixa" });
  await caixa.getByLabel("Nome da caixa").fill("Gerência Financeira");
  await expect(caixa.getByLabel(/^Sigla/)).toHaveValue("GF");
  await caixa.getByLabel(/^Sigla/).fill("GEFIN");
  await caixa.getByRole("button", { name: "Criar caixa" }).click();
  const solta = page.getByTestId("caixas-soltas").locator('[data-caixa="GEFIN"]');
  await expect(solta).toBeVisible();
  await solta.dragTo(page.getByTestId("organograma-visual").locator('[data-caixa="DIR"] button').first());
  await expect(page.getByTestId("aviso-funil")).toContainText("GEFIN agora fica abaixo de DIR");
  await expect(page.getByTestId("organograma-visual").locator('[data-caixa="GEFIN"]')).toBeVisible();
  const [ligacao] = await banco<{ sigla: string }>(
    `select s.sigla from area a join area s on s.id = a.ligada_a_id where a.entidade_id = $1 and a.sigla = 'GEFIN'`,
    [entidadeId],
  );
  expect(ligacao?.sigla).toBe("DIR");

  // Pessoa pela caixa (passar o mouse → "+ Pessoa"): completa fica "A convidar".
  const gefin = page.getByTestId("organograma-visual").locator('[data-caixa="GEFIN"]');
  await gefin.hover();
  await gefin.getByRole("button", { name: "Adicionar pessoa em GEFIN" }).click();
  let pessoa = page.getByRole("dialog", { name: "Adicionar pessoa" });
  await pessoa.getByLabel("Nome completo").fill(ANA.nome);
  await pessoa.getByLabel("E-mail (é o login)").fill(ANA.email);
  await pessoa.getByLabel("CPF").fill(ANA.cpf);
  await pessoa.getByLabel("Cargo").selectOption({ label: "Analista" });
  await pessoa.getByRole("button", { name: "Salvar pessoa" }).click();
  await expect(page.getByTestId("painel-caixa").locator(`[data-pessoa="${ANA.nome}"]`)).toContainText("A convidar");
  await expect(page.getByTestId("painel-caixa")).toContainText("***.018.159-**");

  // Cadastro incompleto (D10): salva como rascunho e fica fora dos convites.
  await page.getByTestId("painel-caixa").getByRole("button", { name: "+ Pessoa" }).click();
  pessoa = page.getByRole("dialog", { name: "Adicionar pessoa" });
  await pessoa.getByLabel("Nome completo").fill("Bruno Incompleto Teste");
  await expect(pessoa).toContainText("Falta e-mail, CPF, cargo");
  await pessoa.getByRole("button", { name: "Salvar pessoa" }).click();
  await expect(page.getByTestId("painel-caixa").locator('[data-pessoa="Bruno Incompleto Teste"]')).toContainText("Incompleto");
  await tela(page, "63-funil-4-organograma");
  // Visão do organograma: ampliar, tela cheia (Esc sai) sem perder o painel da caixa.
  const zoom = page.getByTestId("zoom-organograma");
  const antes = await zoom.textContent();
  await page.getByRole("button", { name: "Ampliar" }).click();
  await expect(zoom).not.toHaveText(antes!);
  // Ctrl + roda do mouse também amplia (S2 da reauditoria do PR #14).
  const visual = page.getByTestId("organograma-visual");
  await visual.hover({ position: { x: 300, y: 12 } });
  const antesRoda = await zoom.textContent();
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect(zoom).not.toHaveText(antesRoda!);
  // Arrastar o fundo move a visão e não muda nenhuma caixa de lugar.
  await page.getByRole("button", { name: "100%" }).click();
  for (let k = 0; k < 2; k++) await page.getByRole("button", { name: "Ampliar" }).click();
  const tamanho = page.viewportSize()!;
  await page.setViewportSize({ width: 700, height: 480 });
  const rolagem = () => visual.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await visual.evaluate((el) => el.scrollTo(0, 0));
  await visual.hover({ position: { x: 320, y: 12 } });
  const fundo = (await visual.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(fundo.x + 320 - 150, fundo.y + 12 - 120, { steps: 8 });
  await page.mouse.up();
  const [l1, t1] = await rolagem();
  expect(l1! + t1!).toBeGreaterThan(0);
  await page.setViewportSize(tamanho);
  expect((await banco<{ ligada: string }>("select l.sigla as ligada from area a join area l on l.id = a.ligada_a_id where a.entidade_id = $1 and a.sigla = 'GEFIN'", [entidadeId]))[0]?.ligada).toBe("DIR");
  await page.getByRole("button", { name: "Tela cheia" }).click();
  await expect(page.getByTestId("organograma-tela-cheia")).toBeVisible();
  await expect(page.getByTestId("painel-caixa")).toBeVisible();
  await tela(page, "63b-funil-4-organograma-tela-cheia");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("organograma-tela-cheia")).toHaveCount(0);
  await page.getByRole("button", { name: "Caber na tela" }).click();

  // Corporativo: a administradora fica lotada na Diretoria Executiva (I2: os dois vínculos).
  await page.getByRole("button", { name: "CORP", exact: true }).click();
  await expect(page.getByRole("button", { name: "CORP", exact: true })).toHaveAttribute("aria-pressed", "true");
  const dex = page.getByTestId("organograma-visual").locator('[data-caixa="DEX"]');
  await dex.hover();
  await dex.getByRole("button", { name: "Adicionar pessoa em DEX" }).click();
  pessoa = page.getByRole("dialog", { name: "Adicionar pessoa" });
  await pessoa.getByLabel("Nome completo").fill(CARLA.nome);
  await pessoa.getByLabel("E-mail (é o login)").fill(CARLA.email);
  await pessoa.getByLabel("CPF").fill(CARLA.cpf);
  // I2 da auditoria do PR #12: cargo novo só do Corporativo, criado sem sair do cadastro.
  await pessoa.getByRole("button", { name: "+ Criar cargo que não está na lista" }).click();
  await pessoa.getByLabel("Nome do cargo novo").fill("Chefe de gabinete");
  await pessoa.getByLabel("Vale para").selectOption({ label: "Só Corporativo" });
  await pessoa.getByRole("button", { name: "Criar e usar" }).click();
  await expect(page.getByRole("status")).toContainText("Cargo Chefe de gabinete: criado.");
  await expect(pessoa.getByLabel("Cargo").locator("option:checked")).toHaveText(/Chefe de gabinete/);
  await pessoa.getByLabel("Cargo").selectOption({ label: "Diretor(a) Executivo(a)" });
  await pessoa.getByLabel("Administrador da entidade").check();
  await pessoa.getByRole("button", { name: "Salvar pessoa" }).click();
  await expect(page.getByTestId("painel-caixa").locator(`[data-pessoa="${CARLA.nome}"]`)).toContainText("Administrador");

  // 5 · Temas: tema novo no catálogo e a caixa que recebe na unidade.
  await page.getByTestId("continuar").click();
  await expect(page.locator('[aria-current="step"]')).toContainText("Temas e destino");
  await page.getByRole("button", { name: "HJ", exact: true }).click();
  await expect(page.getByRole("button", { name: "HJ", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("painel-temas").getByLabel("Novo tema").fill(TEMA);
  await page.getByTestId("painel-temas").getByLabel("Código").fill(CODIGO_TEMA);
  await page.getByRole("button", { name: "Criar", exact: true }).click();
  await page.getByLabel(`Caixa que recebe ${TEMA}`).selectOption({ label: "GEFIN · Gerência Financeira" });
  await expect(page.getByTestId("organograma-visual").locator('[data-caixa="GEFIN"]')).toContainText(TEMA);
  // Reauditoria do PR #12: sem mexer no código, o Liame escolhe um livre.
  await page.getByTestId("painel-temas").getByLabel("Novo tema").fill(TEMA_SEM_CAIXA);
  await expect(page.getByTestId("painel-temas").getByLabel("Código")).not.toHaveValue("");
  await page.getByRole("button", { name: "Criar", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(`Tema ${TEMA_SEM_CAIXA} criado (código `);
  await expect(page.getByLabel(`Caixa que recebe ${TEMA_SEM_CAIXA}`)).toBeVisible();
  await tela(page, "64-funil-5-temas");

  // 6 · Testar: unidade + tema → caixa e motivo; quem está lotado nela.
  // Mesma aba "Temas e destino": conferir para onde vai cada ofício.
  await page.getByRole("navigation", { name: "Temas e destino" }).getByRole("link", { name: "Conferir destino" }).click();
  await expect(page).toHaveURL(/etapa=6/);
  await expect(page.locator('[aria-current="step"]')).toContainText("Temas e destino");
  await page.getByTestId("painel-testar").getByLabel("Tema", { exact: true }).selectOption({ label: TEMA });
  await expect(page.getByTestId("resultado-teste")).toContainText("HJ · Gerência Financeira");
  await expect(page.getByTestId("resultado-teste")).toContainText("É a caixa que recebe este tema na unidade.");
  await expect(page.getByTestId("painel-testar")).toContainText(ANA.nome);
  await page.getByTestId("painel-testar").getByLabel("Tema", { exact: true }).selectOption({ label: TEMA_SEM_CAIXA });
  await expect(page.getByTestId("resultado-teste")).toContainText("HJ · Diretoria");
  await tela(page, "65-funil-6-testar");

  // 7 · Liberar acesso: avisos não travam; incompleto fica fora; links aparecem uma vez.
  await page.getByTestId("continuar").click();
  await expect(page.locator('[aria-current="step"]')).toContainText("Liberar acesso");
  await expect(page.getByTestId("resumo-implantacao")).toBeVisible();
  await expect(page.locator('[data-etapa="administrador"]')).toHaveAttribute("data-ok", "nao");
  for (const etapa of ["entidade", "dex", "diretorias"]) {
    await expect(page.locator(`[data-etapa="${etapa}"]`)).toHaveAttribute("data-ok", "sim");
  }
  await expect(page.getByTestId("ativar-entidade")).toHaveCount(0);
  await expect(page.getByLabel("Convidar Bruno Incompleto Teste")).toHaveCount(0);
  await expect(page.getByLabel(`Convidar ${ANA.nome}`)).toBeChecked();
  await page.getByTestId("gerar-convites").click();
  await page.getByLabel("Justificativa (vai para o registro administrativo)").fill("Convites da primeira turma da entidade fictícia.");
  await tela(page, "66-funil-7-confirmar-convites");
  await page.getByTestId("confirmar-convites").click();
  await expect(page.getByTestId("links-gerados")).toContainText("2 links gerados");
  for (const p of [ANA, CARLA]) {
    links[p.email] = await page.getByLabel(`Link de convite de ${p.nome}`).inputValue();
    expect(links[p.email]).toMatch(/\/convite#[A-Za-z0-9_-]{43}$/);
  }
  await expect(page.locator(`[data-pessoa="${CARLA.nome}"]`).getByTestId("andamento-administrador")).toContainText("Aguardando aceite");
  // I2: os links nunca aparecem nas capturas; e saem da tela assim que copiados.
  await tela(page, "67-funil-7-links", [page.getByTestId("links-gerados").locator("input")]);
  await page.getByTestId("links-gerados").getByRole("button", { name: "Fechar" }).click();
  await expect(page.getByTestId("links-gerados")).toHaveCount(0);

  // O link não fica guardado: no banco só o SHA-256; nada do token no registro.
  const token = links[ANA.email]!.split("#")[1]!;
  const [vazou] = await banco<{ n: number }>("select count(*)::int as n from registro_administrativo where concat(antes::text, depois::text, justificativa) like '%' || $1 || '%'", [token]);
  expect(vazou?.n).toBe(0);

  // Retomar (S1): voltar à entidade abre na última etapa usada.
  await page.goto(`/liame/entidades/${entidadeId}`);
  await expect(page.locator('[aria-current="step"]')).toContainText("Liberar acesso");

  // S2 (auditoria do PR #26): a etapa gravada no banco é a 7, e o painel diz isso.
  const [gravada] = await banco<{ implantacao_etapa: number }>("select implantacao_etapa from entidade where id = $1", [entidadeId]);
  expect(gravada?.implantacao_etapa).toBe(7);

  // S1: busca e filtro combinados, nas duas ordens; confere a URL e as linhas.
  await page.goto("/liame");
  const linhas = page.getByTestId("lista-entidades").locator("[data-entidade]");
  const busca = page.getByLabel("Buscar entidade por sigla ou nome");
  // Pesquisar e depois filtrar.
  await busca.fill(SIGLA);
  await busca.press("Enter");
  await expect(page).toHaveURL(new RegExp(`[?&]q=${SIGLA}`));
  await expect(linhas).toHaveCount(1);
  const filtros = page.getByRole("navigation", { name: "Situação" });
  await filtros.getByRole("link", { name: /^Em implantação/ }).click();
  await expect(page).toHaveURL(new RegExp(`(?=.*[?&]q=${SIGLA})(?=.*[?&]situacao=implantacao)`));
  await expect(linhas).toHaveCount(1);
  await filtros.getByRole("link", { name: /^Ativa/ }).click();
  await expect(page).toHaveURL(new RegExp(`(?=.*[?&]q=${SIGLA})(?=.*[?&]situacao=ativa)`));
  await expect(page.getByTestId("vazio-entidades")).toBeVisible(); // a busca segue valendo
  // Filtrar e depois pesquisar.
  await page.goto("/liame");
  await filtros.getByRole("link", { name: /^Ativa/ }).click();
  await expect(page).toHaveURL(/[?&]situacao=ativa/);
  await expect(linhas.filter({ hasText: SIGLA })).toHaveCount(0);
  await busca.fill("FAUR");
  await busca.press("Enter");
  await expect(page).toHaveURL(/(?=.*[?&]q=FAUR)(?=.*[?&]situacao=ativa)/);
  await expect(linhas).toHaveCount(1);
  await expect(linhas.first()).toHaveAttribute("data-entidade", "FAUR");
  await busca.fill(SIGLA);
  await busca.press("Enter");
  await expect(page).toHaveURL(new RegExp(`(?=.*[?&]q=${SIGLA})(?=.*[?&]situacao=ativa)`));
  await expect(page.getByTestId("vazio-entidades")).toBeVisible(); // o filtro segue valendo

  // I2 (auditoria do PR #26): entidade ativa não ganha o quadro "Para liberar" no funil.
  await page.goto(`/liame/entidades/${FAUR}`);
  await expect(page.getByTestId("situacao-entidade")).toContainText("Ativa");
  await expect(page.locator('[aria-current="step"]')).toBeVisible();
  await expect(page.getByTestId("para-liberar")).toHaveCount(0);
  await page.goto(`/liame/entidades/${FAUR}?etapa=2`);
  await expect(page.locator('[aria-current="step"]')).toContainText("Estrutura");
  await expect(page.getByTestId("para-liberar")).toHaveCount(0);

  await page.goto(`/liame?q=${SIGLA}`);
  // Painel (pacote UX): em implantação mostra onde parou e o botão Continuar.
  await expect(page.locator(`[data-entidade="${SIGLA}"]`)).toContainText("Parou em: Liberar acesso");
  await expect(page.locator(`[data-entidade="${SIGLA}"]`)).toContainText("Continuar");
  // S2: clicar na própria linha abre a entidade na aba gravada.
  await page.locator(`[data-entidade="${SIGLA}"]`).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/liame/entidades/${entidadeId}$`));
  await expect(page.locator('[aria-current="step"]')).toContainText("Liberar acesso");
  await page.goto(`/liame?q=${SIGLA}`);
  await page.getByTestId("nova-entidade").waitFor();
  await expect(page.getByLabel("CNPJ da entidade")).toHaveValue(""); // a próxima criação começa vazia
  // I1 da 3ª auditoria: limpeza do formulário SEM desmontar o campo (o que o sucesso de um
  // Formulario faz). Depois do reset a tela mostra vazio de qualquer jeito; o que prova o estado
  // limpo é a próxima tecla não trazer o CNPJ anterior de volta.
  const cnpjNovo = page.getByLabel("CNPJ da entidade");
  await page.waitForLoadState("networkidle"); // tela já interativa: digitação antes disso se perde
  await page.getByTestId("nova-entidade").click();
  await cnpjNovo.pressSequentially("11222333000181");
  await expect(cnpjNovo).toHaveValue("11.222.333/0001-81");
  await cnpjNovo.evaluate((el) => (el as HTMLInputElement).form!.reset());
  await expect(cnpjNovo).toHaveValue("");
  await cnpjNovo.pressSequentially("4");
  await expect(cnpjNovo).toHaveValue("4");
  await expect(page.locator(`[data-entidade="${SIGLA}"]`)).toContainText("Em implantação");
});

test("pessoas convidadas aceitam o convite e criam a própria senha", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto(links[ANA.email]!);
  await expect(page.getByText(`Entidade da jornada ${sufixo} (fictícia)`)).toBeVisible();
  // O link sai da barra de endereço depois de lido.
  await expect(page).toHaveURL(/\/convite$/);
  await page.getByLabel("Seu e-mail").fill(`outra@${dominio}`);
  await page.getByLabel(/Crie sua senha/).fill(SENHA_NOVA);
  await page.getByLabel("Repita a senha").fill(SENHA_NOVA);
  await page.getByRole("button", { name: "Aceitar convite" }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Este não é o e-mail do convite");
  await page.getByLabel("Seu e-mail").fill(ANA.email);
  await page.getByRole("button", { name: "Aceitar convite" }).click();
  await expect(page.getByTestId("convite-aceito")).toContainText("assim que a implantação da entidade for concluída");
  await tela(page, "68-convite-aceito");
  expect(await emailDaSessao(page)).toBe(ANA.email);

  // C16: o segundo convite no MESMO navegador (Ana ainda conectada) desconecta a Ana antes do
  // formulário e diz de quem é o convite; ao aceitar, a sessão é da Carla, não da Ana.
  await page.goto(links[CARLA.email]!);
  await expect(page.getByTestId("convite-saiu")).toBeVisible();
  await expect(page.getByTestId("convite-de")).toContainText(`c***@${dominio}`); // e-mail mascarado (já era assim)
  expect(await emailDaSessao(page)).toBeNull();
  await page.getByLabel("Seu e-mail").fill(CARLA.email);
  await page.getByLabel(/Crie sua senha/).fill(SENHA_NOVA);
  await page.getByLabel("Repita a senha").fill(SENHA_NOVA);
  await page.getByRole("button", { name: "Aceitar convite" }).click();
  await expect(page.getByTestId("convite-aceito")).toContainText("depois da confirmação da equipe Liame");
  expect(await emailDaSessao(page)).toBe(CARLA.email);

  // Uso único: o mesmo link não vale de novo.
  await page.context().clearCookies();
  await page.goto("/login");
  await page.goto(links[ANA.email]!);
  await expect(page.getByTestId("convite-invalido")).toBeVisible();
  const [admin] = await banco<{ n: number }>(
    "select count(*)::int as n from perfil where entidade_id = $1 and papel = 'admin_entidade' and ativo",
    [entidadeId],
  );
  expect(admin?.n).toBe(0);
});

test("equipe confirma a administradora e ativa a entidade", async ({ page }) => {
  await entrarEquipe(page);
  await page.goto(`/liame/entidades/${entidadeId}?etapa=7`);
  const linha = page.locator(`[data-pessoa="${CARLA.nome}"]`);
  await expect(linha.getByTestId("andamento-administrador")).toContainText("Aguardando confirmação da equipe Liame");
  await linha.getByTestId("confirmar-administrador").click();
  const dialogo = page.getByRole("dialog", { name: "Confirmar o administrador da entidade" });
  await dialogo.getByLabel("Justificativa (vai para o registro administrativo)").fill("Conta conferida com a entidade fictícia por telefone.");
  await dialogo.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(linha.getByTestId("andamento-administrador")).toContainText("Administrador confirmado");
  await expect(page.locator('[data-etapa="administrador"]')).toHaveAttribute("data-ok", "sim");

  await page.getByTestId("ativar-entidade").click();
  const ativar = page.getByRole("dialog", { name: "Ativar a entidade" });
  await ativar.getByLabel("Justificativa (vai para o registro administrativo)").fill("Implantação conferida; entidade fictícia liberada.");
  await ativar.getByRole("button", { name: "Ativar entidade" }).click();
  await expect(page.getByTestId("situacao-entidade")).toContainText("Ativa");
  // Depois da ativação, a equipe não gera mais convites (D9).
  await expect(page.getByTestId("gerar-convites")).toHaveCount(0);
  await tela(page, "69-funil-ativada");
});

test("administradora cadastra o órgão e a funcionária inicia o primeiro processo", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(CARLA.email);
  await page.getByLabel("Senha").fill(SENHA_NOVA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  await page.goto("/estrutura");
  await page.getByText("Novo órgão", { exact: true }).click();
  await page.getByLabel("Sigla do órgão").fill("SESJ");
  await page.getByLabel("Nome do órgão").fill("Secretaria de Saúde da Jornada (fictícia)");
  await page.getByRole("button", { name: "Cadastrar órgão" }).click();
  await expect(page.getByText("Secretaria de Saúde da Jornada (fictícia)")).toBeVisible();

  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(ANA.email);
  await page.getByLabel("Senha").fill(SENHA_NOVA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  await page.goto("/processos/novo");
  await page.getByLabel("Órgão de origem").selectOption({ label: "SESJ · Secretaria de Saúde da Jornada (fictícia)" });
  await page.getByLabel("Assunto").fill("Solicitação de documentos de contrato (teste da jornada)");
  await page.getByLabel("Texto do documento").fill("Ofício fictício do teste da jornada de implantação.");
  await page.getByLabel("Prazo em dias").fill("10");
  // O tema sugere a caixa pela mesma regra do Testar.
  await page.getByLabel("Tema (opcional)").selectOption({ label: TEMA });
  await expect(page.getByTestId("destino-sugerido")).toContainText("GEFIN");
  await expect(page.getByRole("checkbox", { name: /Providências: .*GEFIN/ })).toBeChecked();
  await tela(page, "70-primeiro-processo");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}\?.*novo=1/);
  // O primeiro processo no banco: entidade, unidade, autora e a caixa sugerida aberta (I7).
  const processoId = new URL(page.url()).pathname.split("/").pop()!;
  const [proc] = await banco<{ entidade_id: string; unidade: string; autora: string; gefin_aberta: boolean }>(
    `select p.entidade_id, u.sigla as unidade, au.email as autora,
            exists (select 1 from processo_area pa join area a on a.id = pa.area_id
                    where pa.processo_id = p.id and a.sigla = 'GEFIN' and pa.aberta) as gefin_aberta
       from processo p join unidade u on u.id = p.unidade_id join auth.users au on au.id = p.criado_por
      where p.id = $1`,
    [processoId],
  );
  expect(proc).toEqual({ entidade_id: entidadeId, unidade: "HJ", autora: ANA.email, gefin_aberta: true });
});

test("equipe aprova o pedido de especialidade e confere o registro administrativo", async ({ page }) => {
  await entrarEquipe(page);
  await page.getByRole("link", { name: "Temas", exact: true }).first().click();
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

test("I3 (2ª auditoria do PR #11): resposta atrasada de outra unidade não troca a caixa sugerida", async ({ page }) => {
  const FIN = "80000000-0000-4000-8000-000000000001";
  const [HMTJ, HEAL, HCRI] = ["10000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002"];
  // Uma caixa ativa (não diretoria) em cada unidade: outros testes desativam caixas do seed.
  const caixa = async (unidade: string) =>
    (await banco<{ id: string; sigla: string }>(
      "select id, sigla from area where unidade_id = $1 and ativa and not e_diretoria order by sigla <> 'GEFIN', sigla limit 1",
      [unidade],
    ))[0]!;
  const [cxHeal, cxHcri] = [await caixa(HEAL), await caixa(HCRI)];
  const [HEAL_GEFIN, HCRI_GEFIN] = [cxHeal.id, cxHcri.id];
  await banco(
    "insert into tema_destino (entidade_id, unidade_id, especialidade_id, area_id) values ($1, $2, $4, $5), ($1, $3, $4, $6) on conflict do nothing",
    [HMTJ, HEAL, HCRI, FIN, HEAL_GEFIN, HCRI_GEFIN],
  );
  try {
    await login(page, "marta@hmtj.liame.test");
    await page.goto("/processos/novo?como=60000000-0000-4000-8000-000000000008"); // Marta na DIREX: todas as unidades
    // A primeira consulta de rotas (a da HEAL) demora; as outras respondem na hora.
    let atrasada: Promise<void> | null = null;
    await page.route("**/processos/novo**", async (route) => {
      const req = route.request();
      if (req.method() === "POST" && req.headers()["next-action"] && !atrasada) {
        atrasada = new Promise((ok) => setTimeout(ok, 2500));
        await atrasada;
      }
      await route.continue();
    });
    const unidade = page.locator('select[name="unidade_id"]');
    await unidade.selectOption(HEAL);
    await unidade.selectOption(HCRI); // muda antes da HEAL responder
    await page.getByLabel("Tema (opcional)").selectOption({ label: "Financeiro" }); // e escolhe o tema enquanto carrega
    const hcri = page.getByRole("checkbox", { name: new RegExp(`Providências: .*HCRI/${cxHcri.sigla}$`) });
    await expect(hcri).toBeChecked();
    await expect.poll(() => atrasada !== null).toBe(true);
    await atrasada;
    await page.waitForTimeout(500); // a resposta atrasada chegou e foi descartada
    await expect(hcri).toBeChecked();
    await expect(page.getByTestId("destino-sugerido")).toContainText(cxHcri.sigla);

    const assunto = `Destino sugerido sem corrida (teste ${sufixo})`;
    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill("Ofício fictício do teste de corrida.");
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    const processoId = new URL(page.url()).pathname.split("/").pop()!;
    const areas = await banco<{ area_id: string }>("select area_id from processo_area where processo_id = $1 and papel = 'providencias' order by area_id", [processoId]);
    expect(areas.map((a) => a.area_id)).toContain(HCRI_GEFIN);
    expect(areas.map((a) => a.area_id)).not.toContain(HEAL_GEFIN);
  } finally {
    await banco("delete from tema_destino where entidade_id = $1 and especialidade_id = $2 and unidade_id in ($3, $4)", [HMTJ, FIN, HEAL, HCRI]);
  }
});

test("I3 (3ª auditoria do PR #11): escolhas à mão durante o carregamento e na troca de tema ficam como a pessoa deixou", async ({ page }) => {
  const FIN = "80000000-0000-4000-8000-000000000001";
  const [HMTJ, HCRI] = ["10000000-0000-4000-8000-000000000001", "20000000-0000-4000-8000-000000000002"];
  // Duas caixas ativas (não diretoria) da HCRI: a primeira é o destino do tema Financeiro.
  const cx = await banco<{ id: string; sigla: string }>(
    "select id, sigla from area where unidade_id = $1 and ativa and not e_diretoria order by sigla <> 'GEFIN', sigla limit 2",
    [HCRI],
  );
  const [sug, outra] = [cx[0]!, cx[1]!];
  await banco("insert into tema_destino (entidade_id, unidade_id, especialidade_id, area_id) values ($1, $2, $3, $4) on conflict do nothing", [HMTJ, HCRI, FIN, sug.id]);
  const caixa = (sigla: string) => page.getByRole("checkbox", { name: new RegExp(`Providências: .*HCRI/${sigla}$`) });

  /** Abre a nova demanda como Marta (DIREX) com a consulta de rotas presa até `soltar()`. */
  async function abrirComRotasPresas() {
    await page.goto("/processos/novo?como=60000000-0000-4000-8000-000000000008");
    let soltar!: () => void;
    const portao = new Promise<void>((ok) => (soltar = ok));
    let chegou = false;
    let respondida = false;
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.route("**/processos/novo**", async (route) => {
      const req = route.request();
      if (req.method() === "POST" && req.headers()["next-action"] && !chegou) {
        chegou = true;
        await portao;
        const resp = await route.fetch();
        await route.fulfill({ response: resp });
        respondida = true;
        return;
      }
      await route.continue();
    });
    return { soltar, chegou: () => chegou, respondida: () => respondida };
  }

  async function iniciar(assunto: string) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill("Ofício fictício do teste de escolhas à mão.");
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page).toHaveURL(/\/processos\/[0-9a-f-]{36}/);
    const id = new URL(page.url()).pathname.split("/").pop()!;
    return (await banco<{ area_id: string }>("select area_id from processo_area where processo_id = $1 and papel = 'providencias'", [id])).map((a) => a.area_id);
  }

  try {
    await login(page, "marta@hmtj.liame.test");
    const unidade = page.locator('select[name="unidade_id"]');
    const tema = page.getByLabel("Tema (opcional)");

    // 1) Desmarcada à mão antes da resposta: continua desmarcada; a outra, marcada à mão, fica.
    let r = await abrirComRotasPresas();
    await unidade.selectOption(HCRI);
    await tema.selectOption({ label: "Financeiro" });
    await expect.poll(r.chegou).toBe(true);
    await caixa(sug.sigla).check();
    await caixa(sug.sigla).uncheck();
    await caixa(outra.sigla).check();
    r.soltar();
    await expect.poll(r.respondida).toBe(true);
    await expect(page.getByTestId("destino-sugerido")).toContainText(sug.sigla); // a resposta chegou
    await expect(caixa(sug.sigla)).not.toBeChecked();
    await expect(caixa(outra.sigla)).toBeChecked();
    let gravadas = await iniciar(`Escolha à mão: desmarcada (teste ${sufixo})`);
    expect(gravadas).toContain(outra.id);
    expect(gravadas).not.toContain(sug.id);

    // 2) Marcada à mão antes da resposta, coincidindo com a sugestão: a troca de tema não a tira.
    r = await abrirComRotasPresas();
    await unidade.selectOption(HCRI);
    await tema.selectOption({ label: "Financeiro" });
    await expect.poll(r.chegou).toBe(true);
    await caixa(sug.sigla).check();
    r.soltar();
    await expect.poll(r.respondida).toBe(true);
    await expect(page.getByTestId("destino-sugerido")).toContainText(sug.sigla);
    await tema.selectOption({ label: "Sem tema" });
    await expect(caixa(sug.sigla)).toBeChecked();
    gravadas = await iniciar(`Escolha à mão: marcada (teste ${sufixo})`);
    expect(gravadas).toContain(sug.id);
  } finally {
    await banco("delete from tema_destino where entidade_id = $1 and especialidade_id = $2 and unidade_id = $3", [HMTJ, FIN, HCRI]);
  }
});

/** PDF mínimo e válido com as linhas dadas (fictício, montado no teste). */
function pdfComTexto(linhas: string[]): Buffer {
  const conteudo = `BT /F1 12 Tf 50 750 Td ${linhas.map((l, i) => `${i ? "0 -16 Td " : ""}(${l.replace(/[()\\]/g, "")}) Tj`).join(" ")} ET`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const pos: number[] = [];
  objetos.forEach((o, i) => {
    pos.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

/** PDF fictício com várias páginas iguais (para o limite de páginas por importação). */
/** PDF de várias páginas, cada uma com as suas linhas (fictício). */
function pdfComPaginasDe(paginas: string[][]): Buffer {
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${paginas.map((_, i) => `${4 + 2 * i} 0 R`).join(" ")}] /Count ${paginas.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...paginas.flatMap((linhas, i) => {
      const c = `BT /F1 12 Tf 50 750 Td ${linhas.map((l, k) => `${k ? "0 -16 Td " : ""}(${l.replace(/[()\\]/g, "")}) Tj`).join(" ")} ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${c.length} >>\nstream\n${c}\nendstream`,
      ];
    }),
  ];
  let s = "%PDF-1.4\n";
  const pos: number[] = [];
  objetos.forEach((o, i) => {
    pos.push(s.length);
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = s.length;
  s += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  s += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
}

function pdfComPaginas(paginas: number, texto: string): Buffer {
  const conteudo = `BT /F1 12 Tf 50 750 Td (${texto}) Tj ET`;
  const kids = Array.from({ length: paginas }, (_, i) => `${i + 5} 0 R`).join(" ");
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${paginas} >>`,
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...Array.from({ length: paginas }, () => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 3 0 R /Resources << /Font << /F1 4 0 R >> >> >>"),
  ];
  let pdf = "%PDF-1.4\n";
  const pos: number[] = [];
  objetos.forEach((o, i) => {
    pos.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

// No fim do arquivo: cria muitas linhas no registro, e os testes acima conferem a primeira página dele.
test("importação com IA (simulada): lê o organograma, confere e cria a unidade", async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!entidadeId, "depende da jornada anterior");
  await entrarEquipe(page);
  // Portal da transparência (etapa 1): grava ao sair do campo.
  await page.goto(`/liame/entidades/${entidadeId}?etapa=1`);
  await page.getByLabel("Portal da transparência").fill("https://transparencia.exemplo.test/organizacao");
  await page.getByLabel("Nome da entidade").click();
  await expect(page.getByTestId("aviso-funil")).toContainText("Portal salvo.");

  await page.goto(`/liame/entidades/${entidadeId}?etapa=2`);
  // Importar a partir da própria linha: o destino vem do botão clicado (Corporativo, unidade).
  await page.getByRole("button", { name: "Importar documento do Corporativo" }).click();
  await expect(page.getByTestId("explica-destino")).toContainText("Para: Corporativo");
  await page.getByRole("button", { name: "Cancelar" }).click();
  // Unidade nova a partir do documento: botão no painel ao lado.
  await page.getByRole("button", { name: "Importar documento para uma unidade nova" }).click();
  await expect(page.getByTestId("explica-destino")).toContainText("Para: Unidade nova");

  // B1: PDF com CPF é barrado no navegador, antes de qualquer envio.
  await page.getByLabel("Escolher arquivos para importar").setInputFiles({
    name: "lista.pdf",
    mimeType: "application/pdf",
    buffer: pdfComTexto(["Lista de funcionarios (ficticia)", "Fulano 529.982.247-25"]),
  });
  await page.getByRole("button", { name: "Enviar e ler" }).click();
  await expect(page.getByText("parece ter dados pessoais (CPF)")).toBeVisible();
  const [antes] = await banco<{ n: number }>("select count(*)::int as n from importacao where entidade_id = $1", [entidadeId]);
  expect(antes?.n).toBe(0);
  const [verificados] = await banco<{ n: number }>("select count(*)::int as n from importacao_arquivo where entidade_id = $1", [entidadeId]);
  expect(verificados?.n).toBe(0);
  await page.getByRole("button", { name: "Tirar lista.pdf" }).click();

  // S2 e I3 da auditoria do PR #13: o servidor recusa mais de 60 páginas somadas; o motivo aparece
  // na hora, na própria janela, e os arquivos escolhidos continuam lá.
  await page.getByLabel("Escolher arquivos para importar").setInputFiles([
    { name: "parte-1.pdf", mimeType: "application/pdf", buffer: pdfComPaginas(31, "Organograma parte 1 (ficticio)") },
    { name: "parte-2.pdf", mimeType: "application/pdf", buffer: pdfComPaginas(31, "Organograma parte 2 (ficticio)") },
  ]);
  await page.getByRole("button", { name: "Enviar e ler" }).click();
  await expect(page.getByText("Até 60 páginas por importação")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Tirar parte-2.pdf" })).toBeVisible();
  await page.getByRole("button", { name: "Tirar parte-1.pdf" }).click();
  await page.getByRole("button", { name: "Tirar parte-2.pdf" }).click();

  // Organograma institucional (fictício) com protocolo de assinaturas (CPF) na página 2: a página
  // sai no navegador e o resto segue; envio direto ao armazenamento e leitura simulada.
  await page.getByLabel("Escolher arquivos para importar").setInputFiles({
    name: "organograma.pdf",
    mimeType: "application/pdf",
    buffer: pdfComPaginasDe([
      ["Organograma (ficticio)", "Diretoria Geral", "Gerencia Administrativa", "Coordenacao de Compras"],
      ["Protocolo de assinaturas (ficticio)", "Nome: Fulano de Tal - CPF/CNPJ: 529.982.247-25"],
    ]),
  });
  await tela(page, "70-importar-documento");
  await page.getByRole("button", { name: "Enviar e ler" }).click();
  await expect(page).toHaveURL(/\/importacao\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByText("Confira antes de gravar")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("destino-importacao")).toContainText("Destino: unidade nova");
  await expect(page.getByTestId("paginas-retiradas")).toContainText("Página 2 retirada automaticamente por conter dados pessoais. 1 de 2 páginas usadas na leitura.");
  await page.getByRole("region", { name: "Documento original" }).getByRole("button", { name: "Tela cheia" }).click();
  await expect(page.getByTestId("documento-tela-cheia")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("documento-tela-cheia")).toHaveCount(0);
  await tela(page, "71-importacao-conferencia");

  // Conferência: unidade nova com outra sigla, Conselho fora, cargo só na unidade nova.
  const siglaUnidade = `HTI${sufixo}`;
  // (O Next guarda a tela anterior oculta: as buscas ficam dentro da conferência.)
  const conferencia = page.getByRole("region", { name: "Conferência" });
  await conferencia.getByLabel("Sigla", { exact: true }).fill(siglaUnidade);
  await conferencia.getByLabel("Incluir Conselho de Administração").uncheck();
  await expect(conferencia.getByText("conferir", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Documento original" }).locator("iframe")).toBeVisible();
  await conferencia.getByRole("button", { name: "Aplicar" }).click();
  await expect(page).toHaveURL(/etapa=4&quadro=[0-9a-f-]{36}/, { timeout: 30_000 });

  const [unidade] = await banco<{ id: string }>("select id from unidade where entidade_id = $1 and sigla = $2", [entidadeId, siglaUnidade]);
  expect(unidade).toBeTruthy();
  const caixas = await banco<{ sigla: string; e_diretoria: boolean }>("select sigla, e_diretoria from area where unidade_id = $1 order by sigla", [unidade!.id]);
  expect(caixas.map((c) => c.sigla)).toEqual(["COMP", "DG", "GEADM", "GENF"]);
  expect(caixas.find((c) => c.e_diretoria)?.sigla).toBe("DG");
  const cargos = await banco<{ nome: string }>("select nome from cargo where unidade_id = $1 order by nome", [unidade!.id]);
  expect(cargos.map((c) => c.nome)).toEqual(["Enfermeiro supervisor", "Gerente administrativo"]);
  // Registro: a leitura aparece como "Liame (IA)", só com metadados; o acesso ao documento ficou registrado.
  const reg = await banco<{ operacao: string; autor_tipo: string; depois: string }>(
    "select operacao, autor_tipo, depois::text from registro_administrativo where entidade_id = $1 and operacao like 'importacao.%' order by id",
    [entidadeId],
  );
  expect(reg.find((r) => r.operacao === "importacao.leitura")?.autor_tipo).toBe("ia");
  // B1 e I6: um registro por documento efetivamente aberto, nenhum durante o acompanhamento da leitura.
  expect(reg.filter((r) => r.operacao === "importacao.ver_documento")).toHaveLength(1);
  // B2: o arquivo lido foi verificado no servidor (hash igual ao declarado, páginas, com texto, sem sinal).
  const verif = await banco<{ ok: boolean; paginas: number; sem_texto: boolean; sinal: string | null }>(
    `select f.sha256_verificado = f.sha256 as ok, f.paginas, f.sem_texto, f.sinal from importacao_arquivo f
       join importacao i on i.id = f.importacao_id where i.entidade_id = $1 and i.situacao = 'aplicada'`,
    [entidadeId],
  );
  expect(verif).toEqual([{ ok: true, paginas: 1, sem_texto: false, sinal: null }]);
  const [arq] = await banco<{ nome: string; paginas_originais: number; paginas_retiradas: number[] }>(
    "select f.nome, f.paginas_originais, f.paginas_retiradas from importacao_arquivo f join importacao i on i.id = f.importacao_id where i.entidade_id = $1 and i.situacao = 'aplicada'",
    [entidadeId],
  );
  expect(arq).toEqual({ nome: "organograma.pdf", paginas_originais: 2, paginas_retiradas: [2] });
  expect(reg.find((r) => r.operacao === "importacao.leitura")?.depois).not.toContain("Gerência");
  await page.goto(`/liame/registro?entidade=${entidadeId}`);
  await expect(page.locator('[data-operacao="importacao.leitura"]').first()).toContainText("Liame (IA)");
});

test("importação pela linha da unidade: destino fixo; a lista acompanha a leitura e para quando o prazo vence", async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(!entidadeId, "depende da jornada anterior");
  const sigla = `HTI${sufixo}`;
  const [unidade] = await banco<{ id: string }>("select id from unidade where entidade_id = $1 and sigla = $2", [entidadeId, sigla]);
  test.skip(!unidade, "depende da importação anterior");
  await entrarEquipe(page);
  await page.goto(`/liame/entidades/${entidadeId}?etapa=2`);
  await page.getByRole("button", { name: `Importar documento de ${sigla}` }).click();
  await expect(page.getByTestId("explica-destino")).toContainText(`Para: ${sigla}`);
  await page.getByLabel("Escolher arquivos para importar").setInputFiles({
    name: "cargos.pdf",
    mimeType: "application/pdf",
    buffer: pdfComTexto(["Organograma (ficticio)", "Diretoria Geral", "Gerencia de Enfermagem"]),
  });
  await page.getByRole("button", { name: "Enviar e ler" }).click();
  await expect(page).toHaveURL(/\/importacao\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByText("Confira antes de gravar")).toBeVisible({ timeout: 60_000 });
  const importacao = page.url().split("/").pop()!;
  const [imp] = await banco<{ unidade_id: string; criar_unidade: boolean }>("select unidade_id, criar_unidade from importacao where id = $1", [importacao]);
  expect(imp).toEqual({ unidade_id: unidade!.id, criar_unidade: false });

  // Leitura em andamento (simulada no banco): a linha muda sozinha quando termina.
  const lendo = (segundos: number) =>
    banco(
      `with t as (update importacao_tentativa set prazo = now() + make_interval(secs => $2) where id = (select tentativa_atual from importacao where id = $1))
       update importacao set situacao = 'lendo' where id = $1`,
      [importacao, segundos],
    );
  await lendo(120);
  await page.goto(`/liame/entidades/${entidadeId}?etapa=2`);
  const linha = page.locator(`[aria-label="Importações em andamento"] li`).filter({ hasText: sigla });
  await expect(linha).toHaveAttribute("data-importacao", "lendo");
  await banco("update importacao set situacao = 'proposta' where id = $1", [importacao]);
  await expect(linha).toHaveAttribute("data-importacao", "proposta", { timeout: 15_000 });
  await expect(linha).toContainText("Pronta para conferir");

  // I1 da reauditoria em dd701f6: aba oculta, a leitura termina e o prazo vence; ao voltar, uma
  // última consulta mostra o resultado (não "interrompida").
  const aba = (oculta: boolean) =>
    page.evaluate((o) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => o });
      document.dispatchEvent(new Event("visibilitychange"));
    }, oculta);
  await lendo(5);
  await page.reload();
  await expect(linha).toHaveAttribute("data-importacao", "lendo");
  await aba(true);
  await banco("update importacao set situacao = 'proposta' where id = $1", [importacao]);
  await page.waitForTimeout(7_000);
  await expect(linha).toHaveAttribute("data-importacao", "lendo");
  await aba(false);
  await expect(linha).toHaveAttribute("data-importacao", "proposta", { timeout: 10_000 });

  // Prazo vencido com a lista aberta: mostra "Leitura interrompida" e as consultas param.
  await lendo(6);
  await page.reload();
  await expect(linha).toHaveAttribute("data-importacao", "lendo");
  await expect(linha).toHaveAttribute("data-importacao", "interrompida", { timeout: 15_000 });
  await expect(linha).toContainText("Leitura interrompida");
  let consultas = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) consultas++;
  });
  await page.waitForTimeout(9_000);
  expect(consultas).toBe(0);
  await banco("update importacao set situacao = 'proposta' where id = $1", [importacao]);
});
