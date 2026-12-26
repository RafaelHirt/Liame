import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

// Pacote Cliente, etapa 1 (docs/PLANO-pacote-cliente.md): caixa com abas Entrada · Gerados ·
// Encaminhados · Todos e filtros rápidos, compartilhar, modo escuro, origem na raiz da árvore e
// os campos do ofício ao ente. Dados fictícios do seed.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const sufixo = Date.now().toString(36);
const INVENTARIO = "70000000-0000-4000-8000-000000000006"; // processo fictício do seed (HEAL · DIR)
const PERFIL_CARLOS = "60000000-0000-4000-8000-000000000002";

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
const visivel = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

test("caixa: gerado fica em Gerados; encaminhado sem manter aberto sai e vai para Encaminhados com o destino", async ({ page }) => {
  const assunto = `Levantamento de equipamentos (teste ${sufixo})`;
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  const abas = visivel(page, "abas-caixa");
  for (const a of ["Entrada", "Gerados", "Encaminhados", "Todos"]) await expect(abas.getByRole("link", { name: new RegExp(`^${a}`) })).toBeVisible();
  await expect(abas.locator('[data-aba="entrada"]')).toHaveAttribute("aria-current", "page");
  // A própria área não se repete em "Com quem está".
  for (const t of await visivel(page, "recebidos").getByTestId("cartao-com-quem-esta").allTextContents()) expect(t).not.toContain("HMTJ/HEAL/GEMOD");

  await visivel(page, "iniciar-processo").click();
  await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByLabel("Texto do documento").fill("Solicitamos o levantamento de equipamentos (texto fictício).");
  await page.getByLabel("Prazo em dias").fill("15");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  // Raiz da árvore com a origem.
  await expect(visivel(page, "arvore-origem")).toContainText("Recebido de");

  await page.goto("/processos?caixa=gerados");
  await expect(visivel(page, "gerados").locator("li", { hasText: assunto })).toBeVisible();

  await visivel(page, "gerados").locator("li", { hasText: assunto }).getByRole("link").click();
  await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
  const form = page.getByRole("form", { name: "Encaminhar para outra área" });
  // Qualquer área disponível (outros testes da suíte mudam a estrutura do seed).
  const opcao = form.getByRole("checkbox", { name: /^Enviar para HMTJ\// }).first();
  const destino = ((await opcao.getAttribute("aria-label")) ?? (await opcao.evaluate((e) => e.closest("label")?.textContent ?? ""))).replace("Enviar para ", "").trim();
  await opcao.check();
  await form.getByRole("button", { name: /^Encaminhar/ }).click();
  await expect(page.getByRole("status")).toHaveText(/^Processo enviado para /);

  await page.goto("/processos?caixa=gerados");
  await expect(visivel(page, "gerados").locator("li", { hasText: assunto })).toHaveCount(0);
  await page.goto("/processos?caixa=encaminhados");
  const enviado = visivel(page, "encaminhados").locator("li", { hasText: assunto });
  await expect(enviado.getByTestId("enviado-para")).toContainText(destino.split(" ")[0]!);
  await expect(visivel(page, "abas-caixa").locator('[data-aba="encaminhados"]')).toHaveAttribute("aria-current", "page");
  await page.goto("/processos?caixa=todos");
  await expect(visivel(page, "todos").locator("li", { hasText: assunto })).toContainText("Encaminhado");
});

test("filtros rápidos: um por vez, com contagem; endereço antigo do Controle continua valendo", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  const filtros = visivel(page, "filtros-caixa");
  for (const f of ["Vencidos", "Até 3 dias", "Mais de 3 dias", "Atribuídos a mim", "Com retorno"]) {
    await expect(filtros.getByRole("link", { name: new RegExp(`^${f}`) })).toBeVisible();
  }
  await filtros.getByRole("link", { name: /^Até 3 dias/ }).click();
  await expect(page).toHaveURL(/filtro=ate-3-dias/);
  await expect(visivel(page, "filtros-caixa").getByRole("link", { name: /^Até 3 dias/ })).toHaveAttribute("aria-current", "true");
  // Endereço antigo do Controle (auditoria do PR #28, I4): mostra o que mostrava antes —
  // recebidos e gerados juntos, sem aba marcada — e a troca de visão mantém o endereço antigo.
  await page.goto("/processos?prazo=vencidos");
  const naArea = visivel(page, "abertos");
  await expect(naArea.getByRole("heading", { name: "Na área" })).toBeVisible();
  await expect(visivel(page, "abas-caixa").locator('[aria-current="page"]')).toHaveCount(0);
  await expect(naArea.locator("li[data-nup]").first()).toBeVisible();
  await visivel(page, "filtros-caixa").locator("..").getByRole("link", { name: "Lista" }).click();
  await expect(page).toHaveURL(/prazo=vencidos/);
  await expect(page).toHaveURL(/visao=lista/);
  // Atribuídos a mim junto com o prazo, como no endereço antigo.
  await page.goto("/processos?ver=meus&prazo=vencidos");
  await expect(visivel(page, "abertos")).toBeVisible();
  for (const r of await visivel(page, "abertos").getByTestId("atribuido").allTextContents()) expect(r).toBe("Juliana Costa");
  // Um filtro novo a partir do endereço antigo leva ao endereço atual.
  await visivel(page, "filtros-caixa").getByRole("link", { name: /^Até 3 dias/ }).click();
  await expect(page).toHaveURL(/filtro=ate-3-dias/);
  await expect(page).not.toHaveURL(/prazo=/);
});

test("modo escuro: botão no topo, fica guardado no navegador e volta ao claro", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-tema", "escuro");
  await visivel(page, "botao-tema").click();
  await expect(html).toHaveAttribute("data-tema", "escuro");
  await expect(visivel(page, "botao-tema")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(html).toHaveAttribute("data-tema", "escuro");
  await visivel(page, "botao-tema").click();
  await expect(html).not.toHaveAttribute("data-tema", "escuro");
});

test("ofício ao ente: área destinatária e processo no órgão vão para o topo do texto, sem duplicar", async ({ page }) => {
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto(`/processos/${INVENTARIO}?como=${PERFIL_CARLOS}`);
  await page.getByRole("button", { name: /^Responder ao órgão/ }).click();
  const form = page.getByRole("form", { name: "Responder ao órgão" });
  const texto = form.getByLabel("Texto do ofício de resposta");
  const area = form.getByLabel("Área destinatária no órgão (opcional)");
  const numero = form.getByLabel("Número do processo no órgão");
  const vezes = (t: string, trecho: string) => t.split(trecho).length - 1;
  await texto.fill("Rascunho fictício de teste.");
  await area.fill("COFIN · Coordenação Financeira");
  await numero.fill("2026.0042");
  expect(await texto.inputValue()).toBe(
    "Área destinatária: SES/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: incluir no processo nº 2026.0042\n\nRascunho fictício de teste.",
  );

  // B1: Enter nesses campos não envia (o primeiro botão do formulário registra e conclui).
  const estado = async () =>
    (await banco<{ docs: number; concluido: boolean }>(
      "select (select count(*)::int from documento where processo_id = $1) as docs, (select concluido_em is not null from processo where id = $1) as concluido",
      [INVENTARIO],
    ))[0]!;
  const antes = await estado();
  await numero.press("Enter");
  await area.press("Enter");
  await form.getByLabel("Incluir no processo nº").press("Enter");
  await page.waitForTimeout(800);
  await expect(form).toBeVisible();
  expect(await estado()).toEqual({ ...antes, concluido: false });

  await form.getByLabel("Novo processo").check();
  expect(await texto.inputValue()).toBe("Área destinatária: SES/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: novo processo\n\nRascunho fictício de teste.");

  // I3: substituir de fato pelo modelo ("Sim, substituir"): o texto anterior sai, o modelo entra e
  // o cabeçalho fica no topo uma vez só.
  const modelo = form.getByLabel("Modelo de ofício de resposta");
  await modelo.selectOption({ index: 1 });
  await form.getByRole("button", { name: "Usar modelo" }).click();
  await form.getByRole("button", { name: "Substituir o texto" }).click();
  await form.getByRole("button", { name: "Sim, substituir" }).click();
  const comModelo = await texto.inputValue();
  expect(comModelo).not.toContain("Rascunho fictício de teste.");
  expect(comModelo).toMatch(/^Área destinatária: SES\/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: novo processo\n\n\S/);
  expect(vezes(comModelo, "Área destinatária:")).toBe(1);
  const corpoModelo = comModelo.split("\n\n").slice(1).join("\n\n");

  // I2: inserir no cursor com o cursor antes do cabeçalho: o modelo entra no corpo e o cabeçalho
  // continua uma vez só, no topo.
  await modelo.selectOption({ index: 1 });
  await form.getByRole("button", { name: "Usar modelo" }).click();
  await texto.evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(0, 0));
  await form.getByRole("button", { name: "Inserir no cursor" }).click();
  const inserido = await texto.inputValue();
  expect(vezes(inserido, "Área destinatária:")).toBe(1);
  expect(vezes(inserido, "Processo no órgão:")).toBe(1);
  expect(inserido.startsWith("Área destinatária: SES/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: novo processo\n\n")).toBe(true);
  expect(inserido.endsWith(corpoModelo)).toBe(true);

  // I1: salvar a minuta, reabrir e mudar só o número: a área destinatária continua.
  await texto.fill("Área destinatária: SES/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: incluir no processo nº 42\n\nMinuta fictícia.");
  await form.getByRole("button", { name: "Salvar minuta" }).click();
  await expect(page.getByRole("status")).toHaveText("Minuta salva. Só a sua área vê.");
  await page.reload();
  await page.getByRole("button", { name: "Responder ao órgão (minuta salva)" }).click();
  const reaberto = page.getByRole("form", { name: "Responder ao órgão" });
  await expect(reaberto.getByLabel("Área destinatária no órgão (opcional)")).toHaveValue("COFIN · Coordenação Financeira");
  await expect(reaberto.getByLabel("Número do processo no órgão")).toHaveValue("42");
  await reaberto.getByLabel("Número do processo no órgão").fill("43");
  expect(await reaberto.getByLabel("Texto do ofício de resposta").inputValue()).toBe(
    "Área destinatária: SES/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: incluir no processo nº 43\n\nMinuta fictícia.",
  );
  // Limpa: exclui a minuta de teste.
  await reaberto.getByRole("button", { name: "Excluir minuta" }).click();
  await expect(page.getByRole("status")).toContainText("Minuta excluída.");
});
