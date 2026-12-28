import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";
import { incluirDocumento } from "./apoio-documentos";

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
  await page.getByLabel("Assunto").fill(assunto);
  await page.getByRole("radio", { name: "Dias corridos" }).check();
  await page.getByLabel("Prazo em dias").fill("15");
  await page.getByRole("button", { name: "Iniciar processo" }).click();
  await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
  // Raiz da árvore com a origem: processo interno, gerado na própria caixa.
  await expect(visivel(page, "arvore-origem")).toContainText("Gerado em");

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
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByRole("radio", { name: "Dias corridos" }).check();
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

test("ofício ao ente: o Para lista os setores do ente; Para e Assunto ficam na minuta; Enter no Assunto não envia", async ({ page }) => {
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto(`/processos/${INVENTARIO}?como=${PERFIL_CARLOS}`);
  const estado = async () =>
    (await banco<{ docs: number; concluido: boolean }>(
      "select (select count(*)::int from documento where processo_id = $1) as docs, (select concluido_em is not null from processo where id = $1) as concluido",
      [INVENTARIO],
    ))[0]!;
  const antes = await estado();
  const { editor, texto } = await incluirDocumento(page, "Ofício");
  const para = editor.getByLabel("Para");
  // Setores do organograma do ente, agrupados pela área de cima.
  await expect(para.locator("optgroup")).not.toHaveCount(0);
  await expect(para.locator("option", { hasText: "COFIN · Coordenação de Finanças" })).toHaveCount(1);
  await para.selectOption({ label: "COFIN · Coordenação de Finanças" });
  await editor.getByLabel("Assunto").fill("Inventário fictício");
  await editor.getByLabel("Assunto").press("Enter");
  await texto.pressSequentially("Minuta fictícia.");
  await page.keyboard.press("Control+s");
  await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo às");
  expect(await estado()).toEqual(antes);
  await editor.getByRole("button", { name: "Salvar e sair" }).click();

  await page.reload();
  const minuta = page.getByTestId("minuta").filter({ visible: true }).filter({ hasText: "Inventário fictício" });
  await expect(minuta).toContainText("COFIN");
  await minuta.getByRole("button", { name: "Continuar editando" }).click();
  await expect(editor.getByLabel("Para").locator("option:checked")).toHaveText("COFIN · Coordenação de Finanças");
  await expect(editor.getByLabel("Assunto")).toHaveValue("Inventário fictício");
  await expect(texto).toContainText("Minuta fictícia.");
  await editor.getByRole("button", { name: "Salvar e sair" }).click();
  // Limpa: exclui a minuta de teste.
  page.once("dialog", (d) => d.accept());
  await minuta.getByRole("button", { name: "Excluir" }).click();
  await expect(visivel(page, "aviso-documentos")).toContainText("Minuta excluída.");
});

test("I5 da auditoria do PR #35: o Para do ofício lista os setores do ente além de 1.000", async ({ page }) => {
  const ENTE = "80000000-0000-4000-8000-000000000001"; // ente fictício da HEAL no seed
  const prefixo = `L${Date.now() % 100000}X`;
  await banco(
    `insert into ente_setor (ente_id, sigla, nome)
       select $1, $2 || lpad(g::text, 4, '0'), 'Setor fictício ' || g from generate_series(1, 1005) g`,
    [ENTE, prefixo],
  );
  try {
    await entrar(page, "carlos@hmtj.liame.test");
    await page.goto(`/processos/${INVENTARIO}?como=${PERFIL_CARLOS}`);
    const { editor } = await incluirDocumento(page, "Ofício");
    const para = editor.getByLabel("Para");
    await expect(para.locator("option", { hasText: `${prefixo}1005 · Setor fictício 1005` })).toHaveCount(1);
    await expect(para.locator("option", { hasText: "COFIN · Coordenação de Finanças" })).toHaveCount(1);
    await expect(page.getByTestId("falha-listas")).toHaveCount(0);
  } finally {
    // Só a limpeza do teste passa por cima da regra "só complementa" (setores fictícios criados aqui).
    await banco(
      `begin; set local session_replication_role = replica;
       delete from ente_setor where ente_id = '${ENTE}' and sigla like '${prefixo}%'; commit;`,
    );
  }
});

test("S2 da reauditoria do PR #35: o bloco de assinatura lista as pessoas da entidade além de 1.000", async ({ page }) => {
  test.setTimeout(120_000);
  const marca = `assin${Date.now() % 100000}`;
  // Só as pessoas criadas aqui (ids guardados), para a limpeza não depender de prefixo.
  const criados = (
    await banco<{ id: string }>(
      `insert into auth.users (id, email)
         select gen_random_uuid(), $1 || '-' || g || '@ficticio.liame.test' from generate_series(1, 1005) g
       returning id`,
      [marca],
    )
  ).map((r) => r.id);
  try {
    await banco(
      // Na área atual do Carlos (a suíte completa pode ter trocado a diretoria da HEAL antes).
      `insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao)
         select u.id, c.entidade_id, 'area', a.unidade_id, a.id,
                'Pessoa fictícia ' || lpad(split_part(split_part(u.email, '@', 1), '-', 2), 4, '0')
           from auth.users u, perfil c join area a on a.id = c.area_id and a.ativa
          where c.id = $1 and u.id = any ($2::uuid[])`,
      [PERFIL_CARLOS, criados],
    );
    await entrar(page, "carlos@hmtj.liame.test");
    await page.goto(`/processos/${INVENTARIO}?como=${PERFIL_CARLOS}`);
    await expect(page.getByTestId("falha-listas")).toHaveCount(0);
    const { editor, texto } = await incluirDocumento(page, "Ofício");
    await texto.pressSequentially("Minuta fictícia para assinatura.");
    await editor.getByLabel("Para").selectOption({ label: "COFIN · Coordenação de Finanças" });
    await editor.getByLabel("Assunto").fill(`Bloco grande ${marca}`);
    await expect(editor.getByTestId("rodape-editor")).toContainText("Salvo às", { timeout: 10_000 });
    await editor.getByRole("button", { name: "Assinar" }).click();
    const quem = page.getByRole("dialog", { name: "Quem vai assinar?" });
    await quem.getByRole("radio", { name: /Colocar no bloco/ }).check();
    const adicionar = quem.getByLabel("Adicionar pessoa");
    await expect(adicionar.locator("option", { hasText: "Pessoa fictícia 1005" })).toHaveCount(1);
    await expect(adicionar.locator("option", { hasText: "Pessoa fictícia 0001" })).toHaveCount(1);
    await quem.getByRole("button", { name: "Voltar ao texto" }).click();
    await editor.getByRole("button", { name: "Salvar e sair" }).click();
    const minuta = page.getByTestId("minuta").filter({ visible: true }).filter({ hasText: `Bloco grande ${marca}` });
    page.once("dialog", (d) => d.accept());
    await minuta.getByRole("button", { name: "Excluir" }).click();
    await expect(visivel(page, "aviso-documentos")).toContainText("Minuta excluída.");
  } finally {
    // Apaga só as pessoas criadas neste teste (o perfil sai junto, em cascata).
    await banco("delete from auth.users where id = any ($1::uuid[])", [criados]);
  }
});
