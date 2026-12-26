import { expect, type Page, test } from "@playwright/test";

// Pacote Cliente, etapa 1 (docs/PLANO-pacote-cliente.md): caixa com abas Entrada · Gerados ·
// Encaminhados · Todos e filtros rápidos, compartilhar, modo escuro, origem na raiz da árvore e
// os campos do ofício ao ente. Dados fictícios do seed.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const sufixo = Date.now().toString(36);
const INVENTARIO = "70000000-0000-4000-8000-000000000006"; // processo fictício do seed (HEAL · DIR)
const PERFIL_CARLOS = "60000000-0000-4000-8000-000000000002";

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
  await page.goto("/processos?prazo=vencidos");
  await expect(visivel(page, "filtros-caixa").getByRole("link", { name: /^Vencidos/ })).toHaveAttribute("aria-current", "true");
  const n = Number(await visivel(page, "contagem-vencidos").textContent());
  await expect(visivel(page, "recebidos").locator("li[data-nup]")).toHaveCount(Math.min(n, 50));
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
  const antes = await texto.inputValue();
  await form.getByLabel("Área destinatária no órgão (opcional)").fill("COFIN · Coordenação Financeira");
  await form.getByLabel("Número do processo no órgão").fill("2026.0042");
  const depois = await texto.inputValue();
  expect(depois).toMatch(/^Área destinatária: .+ — COFIN · Coordenação Financeira\nProcesso no órgão: incluir no processo nº 2026\.0042\n\n/);
  expect(depois.endsWith(antes)).toBe(true);
  await form.getByLabel("Novo processo").check();
  const novo = await texto.inputValue();
  expect(novo).toContain("Processo no órgão: novo processo");
  expect(novo).not.toContain("incluir no processo");
  expect(novo.endsWith(antes)).toBe(true);
  // Trocar o texto por um modelo mantém o cabeçalho no topo (auditoria interna).
  const modelo = form.getByLabel("Modelo de ofício de resposta");
  await modelo.selectOption({ index: 1 });
  await form.getByRole("button", { name: "Usar modelo" }).click();
  await form.getByRole("button", { name: "Substituir o texto" }).click();
  const comModelo = await texto.inputValue();
  expect(comModelo).toMatch(/^Área destinatária: .+ — COFIN · Coordenação Financeira\nProcesso no órgão: novo processo\n\n/);
});
