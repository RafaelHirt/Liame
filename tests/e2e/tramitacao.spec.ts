import { expect, type Page, test } from "@playwright/test";
import { Client } from "pg";

/** Ofícios de resposta registrados e se o processo foi concluído (conferência direta no banco local). */
async function situacaoDaResposta(processoId: string) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const r = await c.query(
      `select (select count(*)::int from documento where processo_id = $1 and tipo = 'oficio_resposta') as respostas,
              (select concluido_em is not null from processo where id = $1) as concluido`,
      [processoId],
    );
    return r.rows[0] as { respostas: number; concluido: boolean };
  } finally {
    await c.end();
  }
}

// Fluxos da Fase 2 (precisam do Supabase local). Rodam depois de estrutura.spec.ts, que troca a
// diretoria da HEAL e move o Roberto para a GEMOD: por isso nada aqui depende do caminho da diretoria.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");

const SENHA = "LiameDemo2026"; // senha FICTÍCIA do seed local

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

const andamento = (page: Page) => page.getByTestId("andamento");

/** Data daqui a `dias` dias (aaaa-mm-dd). Folga de dias para não depender do fuso do CI. */
function daquiA(dias: number) {
  return new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
}

test.describe.serial("tramitação ponta a ponta, com a lógica do SEI", () => {
  const assunto = `Plano de contingência para festas (teste ${Date.now() % 100000})`;
  let urlProcesso = "";
  let nup = "";

  test("área inicia o processo; sem área marcada ele fica na própria área, atribuído a quem iniciou", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    // Pacote UX: Processos no menu; "Iniciar processo" no Controle.
    await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Processos" }).click();
    await page.getByRole("main").getByRole("link", { name: "Iniciar processo" }).first().click();
    await expect(page.getByRole("heading", { name: "Iniciar processo" })).toBeVisible();

    await page.getByLabel("Órgão de origem").selectOption({ label: "SES/COFIN · Coordenação Financeira" });
    await page.getByLabel("Nº do documento").fill("Ofício nº 3.402/2026");
    await expect(page.getByTestId("orientacao-dados-pessoais")).toContainText("Não escreva neles nome, CPF");
    await page.getByLabel("Assunto").fill(assunto);
    await page.getByLabel("Texto do documento").fill(
      "Solicitamos o plano de contingência da unidade para o período de festas, no prazo de 5 dias úteis.",
    );
    await page.getByLabel("Dias úteis").check();
    await page.getByLabel("Prazo em dias").fill("5");
    await tela(page, "06-iniciar-processo");
    await page.getByRole("button", { name: "Iniciar processo" }).click();

    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    nup = (await page.getByTestId("nup").textContent()) ?? "";
    expect(nup).toMatch(/^LIA-\d{4}\.\d{6}$/);
    urlProcesso = page.url().split("?")[0]!;
    await expect(page.getByTestId("prazo-orgao")).toContainText("5 dias úteis");
    await expect(page.getByTestId("providencias")).toContainText("HMTJ/HEAL/GEMOD");
    await expect(page.getByTestId("atribuido").filter({ visible: true })).toHaveText("Juliana Costa");
    // Atribuído a quem iniciou: a próxima ação em destaque é elaborar despacho.
    await expect(page.getByTestId("barra-acoes")).toHaveAttribute("data-proxima-acao", "despacho");
    await expect(andamento(page)).toContainText("Processo autuado a partir do documento de SES/COFIN.");
    await expect(andamento(page)).toContainText("Encaminhado para HMTJ/HEAL/GEMOD (providências)");
    await expect(page.getByTestId("texto-documento")).toContainText("plano de contingência");
    await expect(page.getByText("Seu acesso a este documento foi registrado.")).toBeVisible();

    // No Controle de Processos da área, aparece na aba Gerados, já visualizado.
    await page.goto("/processos?caixa=gerados");
    const linha = page.getByTestId("gerados").locator(`[data-nup="${nup}"]`);
    await expect(linha).toHaveAttribute("data-recebido", "sim");
    await expect(linha.getByTestId("atribuido")).toContainText("Juliana Costa");
  });

  test("envia para duas áreas com retorno programado, mantendo aberto, e finaliza um despacho a partir da minuta", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto(urlProcesso);
    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    const form = page.getByRole("form", { name: "Encaminhar para outra área" });
    await expect(form).toContainText("Todas as áreas marcadas recebem para providências.");
    // Busca local de área: filtra a lista sem desmarcar nada.
    await form.getByLabel("Buscar área").fill("gepes");
    await expect(form.getByLabel("Enviar para HMTJ/HCRI/GEMOD")).toHaveCount(0);
    await form.getByLabel("Enviar para HMTJ/HEAL/GEPES").check();
    await form.getByLabel("Buscar área").fill("");
    await form.getByLabel("Enviar para HMTJ/HCRI/GEMOD").check();
    await form.getByLabel("Orientação para a área").fill("Levantar a escala e os leitos de retaguarda.");
    await form.getByLabel("Retorno programado").fill(daquiA(5));
    await form.getByLabel(/Manter aberto na minha área/).check();
    await form.getByRole("button", { name: /^Encaminhar para \d+ áreas?$/ }).click();
    await expect(page.getByRole("status")).toHaveText("Processo enviado para HMTJ/HCRI/GEMOD e HMTJ/HEAL/GEPES.");
    await expect(andamento(page)).toContainText(
      "Tramitado para HMTJ/HCRI/GEMOD e HMTJ/HEAL/GEPES, mantido aberto na área de origem.",
    );
    await expect(andamento(page)).toContainText(/Retorno programado até \d{2}\/\d{2}\/\d{4}\./);
    await expect(page.getByTestId("retornos")).toContainText("HMTJ/HEAL/GEPES");
    await expect(page.getByTestId("retornos")).toContainText("HMTJ/HCRI/GEMOD");

    // Minuta: editável, só da área, fora dos autos até ser finalizada.
    await page.getByRole("button", { name: "Elaborar despacho", exact: true }).click();
    await page.getByLabel("Texto do despacho").fill("Planilhas de faturamento anexadas.");
    await page.getByRole("button", { name: "Salvar minuta" }).click();
    await expect(page.getByRole("status")).toHaveText("Minuta salva. Só a sua área vê.");
    await expect(andamento(page)).not.toContainText("Despacho registrado.");
    await page.getByRole("button", { name: "Elaborar despacho (minuta salva)" }).click();
    await expect(page.getByLabel("Texto do despacho")).toHaveValue("Planilhas de faturamento anexadas.");
    await page.getByRole("button", { name: "Finalizar despacho" }).click();
    await expect(page.getByRole("status")).toHaveText("Despacho finalizado e incluído no processo.");
    // O andamento não copia o texto: o conteúdo só aparece abrindo o documento (acesso registrado).
    await expect(andamento(page)).toContainText("Despacho registrado.");
    await expect(andamento(page)).not.toContainText("Planilhas de faturamento anexadas.");
  });

  test("quem deu o retorno programado prorroga um e cancela o outro", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Processos" }).click();
    await page.getByRole("navigation", { name: "Seções de processos" }).getByRole("link", { name: "Retorno programado" }).click();
    const aguardando = page.getByTestId("aguardando");
    const gepes = aguardando.locator(`[data-nup="${nup}"]`, { hasText: "com HMTJ/HEAL/GEPES" });
    const hcri = aguardando.locator(`[data-nup="${nup}"]`, { hasText: "com HMTJ/HCRI/GEMOD" });
    await expect(gepes).toBeVisible();
    await expect(hcri).toBeVisible();
    await tela(page, "07-retorno-programado");

    await gepes.getByLabel(`Nova data do retorno de ${nup}`).fill(daquiA(9));
    await gepes.getByRole("button", { name: "Prorrogar" }).click();
    await expect(gepes.getByRole("status")).toHaveText("Retorno prorrogado.");
    await hcri.getByRole("button", { name: "Cancelar retorno" }).click();
    await expect(hcri).toHaveCount(0);

    await page.goto(urlProcesso);
    await expect(andamento(page)).toContainText("Retorno programado de HMTJ/HEAL/GEPES prorrogado");
    await expect(andamento(page)).toContainText("Retorno programado de HMTJ/HCRI/GEMOD cancelado.");
  });

  test("área conclui a sua parte, reabre e envia para a diretoria", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto(urlProcesso);
    await page.getByRole("button", { name: "Concluir nesta área" }).click();
    await expect(page.getByRole("status")).toHaveText("Registrado.");
    await expect(page.getByTestId("providencias")).toContainText("HMTJ/HCRI/GEMOD");
    await expect(page.getByTestId("providencias")).toContainText("HMTJ/HEAL/GEPES");
    await expect(page.getByTestId("providencias")).not.toContainText("HMTJ/HEAL/GEMOD");
    await expect(page.getByRole("button", { name: "Encaminhar para outra área" })).toHaveCount(0);
    // Fechado na área: nenhuma ação principal; reabrir fica como secundária.
    await expect(page.getByTestId("barra-acoes")).toHaveAttribute("data-proxima-acao", "reabrir");
    await expect(andamento(page)).toContainText("Concluído nesta área.");

    await page.getByRole("button", { name: "Reabrir processo na minha área" }).click();
    await expect(page.getByRole("status")).toHaveText("Processo reaberto na sua área.");
    await expect(andamento(page)).toContainText("Processo reaberto na área.");

    // A diretoria da HEAL foi trocada em estrutura.spec.ts: o caminho tem sigla variável.
    await page.getByRole("button", { name: "Encaminhar para outra área" }).click();
    const form = page.getByRole("form", { name: "Encaminhar para outra área" });
    await form.getByLabel(/^Enviar para HMTJ\/HEAL\/DR\d+$/).check();
    await form.getByRole("button", { name: /^Encaminhar para \d+ áreas?$/ }).click();
    await expect(page.getByRole("status")).toHaveText(/^Processo enviado para /);
    await expect(page.getByTestId("fora-da-area")).toBeVisible();
    await tela(page, "08-processo-enviado");
  });

  test("diretoria recebe (deixa de ser novo na área), atribui e responde ao órgão a partir da minuta", async ({ page }) => {
    await entrar(page, "carlos@hmtj.liame.test");
    await page.goto("/processos");
    const linha = page.getByTestId("recebidos").locator(`[data-nup="${nup}"]`);
    await expect(linha).toHaveAttribute("data-recebido", "nao");
    await expect(linha.getByText("Novo na área")).toBeVisible();
    // Passar o mouse no cartão não abre nem pré-carrega o processo: continua novo na área.
    await linha.hover();
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.getByTestId("recebidos").locator(`[data-nup="${nup}"]`)).toHaveAttribute("data-recebido", "nao");
    await linha.getByRole("link", { name: nup }).click();
    await expect(page.getByRole("heading", { name: assunto })).toBeVisible();
    await expect(andamento(page)).toContainText("Processo recebido na área.");
    // Sem responsável na diretoria: a ação principal é assumir (aqui, atribui pelo formulário).
    await expect(page.getByTestId("barra-acoes")).toHaveAttribute("data-proxima-acao", "assumir");

    await page.getByRole("button", { name: "Atribuir", exact: true }).click();
    await page.getByLabel("Pessoa da área").selectOption({ label: "Carlos Mendes" });
    await page.getByRole("form", { name: "Atribuir processo" }).getByRole("button", { name: "Atribuir" }).click();
    await expect(page.getByRole("status")).toHaveText("Processo atribuído.");
    // A navegação no cliente deixa o Controle montado (oculto): confere só o que está visível.
    await expect(page.getByTestId("atribuido").filter({ visible: true })).toHaveText("Carlos Mendes");
    // Quem acompanha (inclusive a monitora) vê com quem está e quem não visualizou.
    await expect(page.getByTestId("com-quem-esta").locator('[data-area="HMTJ/HEAL/GEPES"]')).toContainText("Novo na área");
    // Diretoria com outras providências e retorno pendente: não é a ação principal responder.
    await expect(page.getByTestId("barra-acoes")).not.toHaveAttribute("data-proxima-acao", "responder");

    await page.getByRole("button", { name: "Responder ao órgão" }).click();
    let form = page.getByRole("form", { name: "Responder ao órgão" });
    await expect(form.getByLabel("Texto do ofício de resposta")).toHaveValue(/Em atenção ao Ofício nº 3\.402\/2026/);
    await expect(form).toContainText("nada sai do Liame automaticamente");
    await form.getByRole("button", { name: "Salvar minuta" }).click();
    await expect(page.getByRole("status")).toHaveText("Minuta salva. Só a sua área vê.");
    // I7 da 2ª auditoria do PR #23: salvar e excluir a minuta de resposta (escolha por data-minuta)
    // não registram o ofício nem concluem o processo.
    const processoId = urlProcesso.split("/").pop()!;
    expect(await situacaoDaResposta(processoId)).toEqual({ respostas: 0, concluido: false });
    await page.getByRole("button", { name: "Responder ao órgão (minuta salva)" }).click();
    form = page.getByRole("form", { name: "Responder ao órgão" });
    await form.getByRole("button", { name: "Excluir minuta" }).click();
    await expect(page.getByRole("status")).toContainText("Minuta excluída.");
    expect(await situacaoDaResposta(processoId)).toEqual({ respostas: 0, concluido: false });
    await page.getByRole("button", { name: "Responder ao órgão", exact: true }).click();
    form = page.getByRole("form", { name: "Responder ao órgão" });
    await form.getByLabel("Texto do ofício de resposta").fill("Em atenção ao Ofício nº 3.402/2026, seguem os dados solicitados (texto fictício).");
    await form.getByRole("button", { name: "Salvar minuta" }).click();
    await expect(page.getByRole("status")).toHaveText("Minuta salva. Só a sua área vê.");
    expect(await situacaoDaResposta(processoId)).toEqual({ respostas: 0, concluido: false });

    await page.getByRole("button", { name: "Responder ao órgão (minuta salva)" }).click();
    form = page.getByRole("form", { name: "Responder ao órgão" });
    // GEPES e HCRI/GEMOD ainda têm providências (e a GEPES deve um retorno): sem justificativa, não conclui.
    await expect(form.getByTestId("pendencias")).toContainText("Providências abertas em HMTJ/HEAL/GEPES");
    await expect(form.getByTestId("pendencias")).toContainText("Retorno de HMTJ/HEAL/GEPES para HMTJ/HEAL/GEMOD");
    await form.getByRole("button", { name: "Registrar resposta e concluir" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "justifique a conclusão excepcional" })).toBeVisible();
    await form.getByLabel("Justificativa da conclusão excepcional").fill("O órgão aceitou a resposta só com os dados da GEMOD (fictício).");
    await form.getByRole("button", { name: "Registrar resposta e concluir" }).click();
    await expect(page.getByTestId("resumo-processo")).toContainText("Processo concluído.");
    await expect(page.getByText("Respondido no prazo")).toBeVisible();
    await expect(andamento(page)).toContainText("Resposta registrada para SES/COFIN. Processo concluído dentro do prazo.");
    await expect(andamento(page)).toContainText("Conclusão excepcional pela diretoria, com justificativa nos autos.");
    // Árvore (pacote D): o ofício de resposta é o último documento, em cima; o despacho da diretoria está nela.
    const arvore = page.getByTestId("arvore");
    await expect(arvore.locator("li[data-doc-tipo]").first()).toHaveAttribute("data-doc-tipo", "oficio_resposta");
    // Autoria preservada (antes vinha no quadro de documentos): o despacho da diretoria (DRnn) está na
    // árvore, com a área autora no título do item; e o tipo por extenso para leitor de tela.
    await expect(arvore.locator('li[data-doc-tipo="despacho"] a[title*="DR"]').first()).toHaveAttribute("title", /DR\d+/);
    await expect(arvore.getByRole("link").filter({ hasText: "Ofício de resposta" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Responder ao órgão/ })).toHaveCount(0);
    await tela(page, "09-processo-respondido");

    // Respondido, o processo sai do Controle de Processos da área.
    await page.goto("/processos");
    await expect(page.locator(`[data-nup="${nup}"]`)).toHaveCount(0);
  });

  test("pesquisa: o respondido aparece em 'Respondidos'", async ({ page }) => {
    await entrar(page, "juliana@hmtj.liame.test");
    await page.goto("/pesquisa"); // pacote UX: a Pesquisa abre pela busca do topo, sem aba
    await expect(page.locator(`[data-nup="${nup}"]`)).toHaveCount(0);
    await page.getByRole("link", { name: "Respondidos" }).click();
    await expect(page.locator(`[data-nup="${nup}"]`)).toContainText("Respondido no prazo");
  });

  test("outra entidade não encontra o processo, nem pelo endereço", async ({ page }) => {
    await entrar(page, "helena@faur.liame.test");
    await page.goto(`/pesquisa?filtro=todos&q=${encodeURIComponent(nup)}`);
    await expect(page.getByTestId("pesquisa-vazia")).toBeVisible();
    await page.goto(urlProcesso);
    await expect(page.getByRole("heading", { name: "Processo não encontrado" })).toBeVisible();
    await expect(page.getByText(assunto)).toHaveCount(0);
  });
});

test("área vê o alerta de prazo e filtra os processos atribuídos a ela", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/processos");
  await expect(page.getByTestId("contagem-vencidos")).toHaveText(/^[1-9]\d*$/); // pacote UX: contador no filtro, sem faixa de texto
  const metas = page.getByTestId("recebidos").locator("li", { hasText: "Relatório de metas quantitativas do 3º trimestre" });
  await expect(metas.getByTestId("atribuido")).toContainText("Juliana Costa");
  await tela(page, "10-controle-de-processos");
  await page.getByRole("link", { name: /^Atribuídos a mim/ }).click();
  await expect(page.getByTestId("recebidos").locator("li", { hasText: "Relatório de metas quantitativas" })).toBeVisible();
});

test("diretoria registra ciência num processo recebido para conhecimento", async ({ page }) => {
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto("/processos");
  await page.getByTestId("recebidos").locator("li", { hasText: "Escala médica da UTI adulto" }).getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Escala médica da UTI adulto e cobertura de plantões" })).toBeVisible();
  await page.getByRole("button", { name: "Registrar ciência" }).click();
  await expect(andamento(page)).toContainText("Ciência registrada.");
  await expect(page.getByRole("button", { name: "Registrar ciência" })).toHaveCount(0);
});

test("página além da última na pesquisa volta para a última que existe", async ({ page }) => {
  await entrar(page, "carlos@hmtj.liame.test");
  await page.goto("/pesquisa?pagina=999");
  await expect(page.locator("tr", { hasText: "Relatório de metas quantitativas do 3º trimestre" })).toBeVisible();
});

test("endereço antigo de Demandas leva ao Controle de Processos", async ({ page }) => {
  await entrar(page, "juliana@hmtj.liame.test");
  await page.goto("/demandas");
  await expect(page).toHaveURL(/\/processos\/?$/);
  await expect(page.getByRole("heading", { name: "Controle de Processos" })).toBeVisible();
});

test("monitora consulta pela pesquisa, sem área: vê os dados mas não o conteúdo, nem ações", async ({ page }) => {
  await entrar(page, "bianca@liame.test");
  await page.goto("/pesquisa?filtro=todos");
  await expect(page.locator("tr", { hasText: "Fluxo de classificação de risco da UPA Sul" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "Iniciar processo" })).toHaveCount(0);
  await page.locator("tr", { hasText: "Plano de ação para redução do tempo de permanência" }).getByRole("link").click();
  await expect(page.getByTestId("sem-area")).toBeVisible();
  // Decisão a (SEI): o conteúdo é só das áreas por onde o processo passou.
  await expect(page.getByTestId("conteudo-restrito")).toBeVisible();
  await expect(page.getByTestId("texto-documento")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Despacho/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Responder ao órgão/ })).toHaveCount(0);
});

test("admin cadastra e desativa um feriado da entidade", async ({ page }) => {
  await entrar(page, "marta@hmtj.liame.test");
  await page.goto("/feriados");
  await expect(page.locator('[data-feriado="2026-12-25"]')).toContainText("Nacional");
  await page.getByLabel("Data do feriado").fill("2027-07-09");
  await page.getByLabel("Descrição do feriado").fill("Feriado estadual (fictício)");
  await page.getByRole("button", { name: "Cadastrar feriado" }).click();
  await expect(page.getByRole("status")).toContainText("Feriado cadastrado.");
  const linha = page.locator('[data-feriado="2027-07-09"]');
  await expect(linha).toContainText("HMTJ");
  await linha.getByRole("button", { name: /Desativar feriado/ }).click();
  await expect(linha.getByText("Inativo", { exact: true })).toBeVisible();
});
