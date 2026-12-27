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
});

test("endereço antigo ?ver=meus&prazo=vencidos: recebidos e gerados da pessoa; cada contador bate com a lista que abre", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  // Dois processos gerados pela GEMOD (dados fictícios): um dela, outro passado ao Roberto; os
  // dois com prazo vencido (ajuste direto no banco local, só para o teste).
  const criar = async (assunto: string) => {
    await page.goto("/processos/novo");
    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill("Texto fictício para o teste dos endereços antigos.");
    await page.getByLabel("Prazo em dias").fill("10");
    await page.getByRole("button", { name: "Iniciar processo" }).click();
    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    return new URL(page.url()).pathname.split("/").pop()!;
  };
  const meu = `Gerado meu vencido (teste ${sufixo})`;
  const dele = `Gerado de outra pessoa (teste ${sufixo})`;
  const idMeu = await criar(meu);
  const idDele = await criar(dele);
  await banco("update processo set recebido_em = (now() at time zone 'America/Sao_Paulo')::date - 12, prazo = (now() at time zone 'America/Sao_Paulo')::date - 2 where id = any($1::uuid[])", [[idMeu, idDele]]);
  await banco(
    "update processo_area set atribuida_a = '50000000-0000-4000-8000-000000000004', atribuida_nome = 'Roberto Lima', atribuida_em = now() where processo_id = $1 and aberta",
    [idDele],
  );

  await page.goto("/processos?ver=meus&prazo=vencidos");
  const lista = visivel(page, "abertos");
  await expect(lista.locator("li", { hasText: "Relatório de metas quantitativas do 3º trimestre" })).toBeVisible(); // recebido dela
  await expect(lista.locator("li", { hasText: meu })).toBeVisible(); // gerado dela
  await expect(lista.locator("li", { hasText: dele })).toHaveCount(0); // de outra pessoa
  for (const r of await lista.getByTestId("atribuido").allTextContents()) expect(r).toBe("Juliana Costa");

  // I2: o número de cada filtro é o total da lista que o clique abre.
  for (const chave of ["vencidos", "meus", "ate-3-dias", "mais-de-3-dias", "retorno"]) {
    await page.goto("/processos?ver=meus&prazo=vencidos");
    const contagem = visivel(page, `contagem-${chave}`);
    const n = Number(await contagem.textContent());
    await contagem.click();
    await expect(page).toHaveURL(/filtro=/);
    await expect(visivel(page, "recebidos").locator("header span").last()).toHaveText(`${n} ${n === 1 ? "processo" : "processos"}`);
  }
});

test("aparência: modo, paleta e escala ficam guardados no navegador; automático segue o sistema", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-tema", "escuro");
  const painel = async () => {
    if (!(await page.getByRole("dialog", { name: "Aparência" }).isVisible())) await visivel(page, "botao-tema").click();
    return page.getByRole("dialog", { name: "Aparência" });
  };
  await (await painel()).getByText("Escuro", { exact: true }).click();
  await expect(html).toHaveAttribute("data-tema", "escuro");
  await (await painel()).getByText("Azul", { exact: true }).click();
  await expect(html).toHaveAttribute("data-paleta", "azul");
  await (await painel()).getByLabel("Escala").selectOption("110");
  await expect(html).toHaveAttribute("data-escala", "110");
  await page.screenshot({ path: "test-results/telas/60-aparencia-escuro-azul-110.png" });
  await page.reload();
  await expect(html).toHaveAttribute("data-tema", "escuro");
  await expect(html).toHaveAttribute("data-paleta", "azul");
  await expect(html).toHaveAttribute("data-escala", "110");

  // Automático: claro com o sistema claro, escuro com o sistema escuro.
  await page.emulateMedia({ colorScheme: "light" });
  await (await painel()).getByText("Automático", { exact: true }).click();
  await expect(html).not.toHaveAttribute("data-tema", "escuro");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-tema", "escuro");

  // Volta ao padrão: claro, verde, 100%.
  await (await painel()).getByText("Claro", { exact: true }).click();
  await (await painel()).getByText("Verde", { exact: true }).click();
  await (await painel()).getByLabel("Escala").selectOption("100");
  await expect(html).not.toHaveAttribute("data-tema", "escuro");
  await expect(html).not.toHaveAttribute("data-paleta", /./);
  await expect(html).not.toHaveAttribute("data-escala", /./);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Aparência" })).toHaveCount(0);
});

test("aparência: outra aba acompanha, a impressão volta ao padrão e o painel cabe no celular com 125%", async ({ page, context }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  const outra = await context.newPage();
  await outra.goto("/");
  const painel = async () => {
    if (!(await page.getByRole("dialog", { name: "Aparência" }).isVisible())) await visivel(page, "botao-tema").click();
    return page.getByRole("dialog", { name: "Aparência" });
  };
  await (await painel()).getByText("Escuro", { exact: true }).click();
  await (await painel()).getByText("Roxo", { exact: true }).click();
  await (await painel()).getByLabel("Escala").selectOption("125");
  // I3: a outra aba muda as cores, não só o painel.
  await expect(outra.locator("html")).toHaveAttribute("data-paleta", "roxo");
  await expect(outra.locator("html")).toHaveAttribute("data-tema", "escuro");
  await expect(outra.locator("html")).toHaveAttribute("data-escala", "125");
  await outra.close();

  // S3: na impressão, cores e tamanho do padrão.
  const padrao = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-marca").trim());
  await page.emulateMedia({ media: "print" });
  const impresso = await page.evaluate(() => ({
    fonte: getComputedStyle(document.documentElement).fontSize,
    marca: getComputedStyle(document.documentElement).getPropertyValue("--color-marca").trim(),
    fundo: getComputedStyle(document.body).backgroundColor,
  }));
  expect(impresso.fonte).toBe("16px");
  expect(impresso.marca).not.toBe(padrao);
  expect(impresso.marca.toLowerCase()).toBe("#117467");
  expect(impresso.fundo).not.toBe("rgb(0, 0, 0)");
  await page.emulateMedia({ media: "screen" });

  // I1 e I2: no celular, botão com nome e painel inteiro dentro da tela.
  for (const largura of [320, 360, 390]) {
    await page.setViewportSize({ width: largura, height: 700 });
    const botao = visivel(page, "botao-tema");
    await expect(botao).toHaveAccessibleName("Aparência");
    const dialogo = await painel();
    const caixa = (await dialogo.boundingBox())!;
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
    expect(caixa.y + caixa.height).toBeLessThanOrEqual(700);
    // Cada opção cabe no próprio botão, e tocar no fim do nome escolhe aquela opção (I1 da reauditoria).
    const opcoes = dialogo.locator("label:has(input[type=radio])");
    const n = await opcoes.count();
    const caixas = [];
    for (let i = 0; i < n; i++) {
      const o = opcoes.nth(i);
      expect(await o.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      caixas.push((await o.boundingBox())!);
    }
    for (let i = 0; i < caixas.length; i++)
      for (let j = i + 1; j < caixas.length; j++) {
        const [a, b] = [caixas[i], caixas[j]];
        const sobrepoe = a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
        expect(sobrepoe).toBe(false);
      }
    for (const nome of ["Branco", "Cinza escuro", "Automático", "Roxo"]) {
      const alvo = dialogo.getByText(nome, { exact: true });
      const r = (await alvo.boundingBox())!;
      await page.mouse.click(r.x + r.width - 2, r.y + r.height / 2);
      await expect(dialogo.locator("label", { hasText: nome }).locator("input")).toBeChecked();
    }
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await (await painel()).getByText("Claro", { exact: true }).click();
  await (await painel()).getByText("Verde", { exact: true }).click();
  await (await painel()).getByLabel("Escala").selectOption("100");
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
  // O modelo entrou de fato, no começo do corpo (S2 da reauditoria).
  expect(inserido).toBe(`Área destinatária: SES/SUPLAN — COFIN · Coordenação Financeira\nProcesso no órgão: novo processo\n\n${corpoModelo}${corpoModelo}`);

  // Conferência do PR #28 (I1): inserir no fim com uma linha em branco entre a área e um número
  // escrito à mão não apaga o número (o corpo não é lido de novo como cabeçalho).
  const manual = "Área destinatária: SES/SUPLAN — COFIN\n\nProcesso no órgão: 2026/42\n\nCorpo";
  await texto.fill(manual);
  await modelo.selectOption({ index: 1 });
  await form.getByRole("button", { name: "Usar modelo" }).click();
  await texto.evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(t.value.length, t.value.length));
  await form.getByRole("button", { name: "Inserir no cursor" }).click();
  expect(await texto.inputValue()).toBe(`${manual}${corpoModelo}`);

  // Reauditoria do PR #28, I1: o texto é a única fonte do cabeçalho.
  const CAB = (a: string, n: string) => `Área destinatária: SES/SUPLAN — ${a}\nProcesso no órgão: incluir no processo nº ${n}\n\n`;
  // (a) Mudar a área direto no texto e depois só o número: a edição manual fica.
  await texto.fill(`${CAB("COFIN", "42")}Corpo fictício.`);
  await expect(area).toHaveValue("COFIN");
  await texto.fill(`${CAB("JUR", "42")}Corpo fictício.`);
  await expect(area).toHaveValue("JUR");
  await numero.fill("43");
  expect(await texto.inputValue()).toBe(`${CAB("JUR", "43")}Corpo fictício.`);
  // (b) Linha do cabeçalho apagada à mão não volta ao mudar outro campo.
  await texto.fill("Processo no órgão: incluir no processo nº 43\n\nCorpo fictício.");
  await expect(area).toHaveValue("");
  await numero.fill("44");
  expect(await texto.inputValue()).toBe("Processo no órgão: incluir no processo nº 44\n\nCorpo fictício.");
  // (c) Fechar sem salvar, reabrir e usar um modelo: nada da edição descartada volta.
  await area.fill("Área descartada");
  await page.getByRole("button", { name: /^Responder ao órgão/ }).click();
  await expect(form).toBeHidden();
  await page.getByRole("button", { name: /^Responder ao órgão/ }).click();
  await expect(area).toHaveValue("");
  await modelo.selectOption({ index: 1 });
  await form.getByRole("button", { name: "Usar modelo" }).click();
  await form.getByRole("button", { name: "Substituir o texto" }).click();
  await form.getByRole("button", { name: "Sim, substituir" }).click();
  expect(await texto.inputValue()).not.toContain("descartada");
  expect(await texto.inputValue()).not.toContain("Área destinatária:");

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
