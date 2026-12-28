import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { codigoTotp } from "./totp";

// Auditoria do PR #35: organograma do ente público.
//  · I3: ler um PDF com a IA (SIMULADA: proposta fixa, nada sai do ambiente). A lista lida vem para a
//    caixa do "Colar", editável, com a mesma prévia; nada é gravado até clicar em importar.
//  · I5: ente com mais de 1.000 setores aparece inteiro (o PostgREST corta em 1.000 por pedido).
// Conta FICTÍCIA da equipe, criada aqui e desligada no fim. Entes e setores fictícios.
test.skip(!process.env.E2E_SUPABASE, "requer Supabase local em execução (npx supabase start)");
test.describe.configure({ mode: "serial", timeout: 180_000 });

const SENHA = "LiameDemo2026"; // senha FICTÍCIA
const sufixo = String(Date.now() % 100_000);
const EMAIL = `entes.${sufixo}@liame.test`;
let userId = "";
let enteGrande = "";
let enteVazio = "";

async function banco(sql: string, params: unknown[] = []) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

/** PDF fictício de uma página, com texto institucional (sem dados de pessoas). */
function pdfFicticio(texto: string): Buffer {
  const conteudo = `BT /F1 12 Tf 50 750 Td (${texto}) Tj ET`;
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [5 0 R] /Count 1 >>",
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 3 0 R /Resources << /Font << /F1 4 0 R >> >> >>",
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

test.beforeAll(async () => {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.createUser({ email: EMAIL, password: SENHA, email_confirm: true });
  if (error || !data.user) throw new Error("não criou a conta fictícia");
  userId = data.user.id;
  await banco("insert into equipe_liame (user_id, nome) values ($1, 'Equipe dos Entes (fictícia)')", [userId]);
  enteGrande = (await banco("insert into ente_publico (sigla, nome) values ($1, 'Ente fictício com muitos setores') returning id", [`EG${sufixo}`]))[0].id;
  enteVazio = (await banco("insert into ente_publico (sigla, nome) values ($1, 'Ente fictício para leitura') returning id", [`EV${sufixo}`]))[0].id;
  await banco(
    `insert into ente_setor (ente_id, sigla, nome)
     select $1, 'S' || lpad(n::text, 4, '0'), 'Setor fictício ' || n from generate_series(1, 1005) n`,
    [enteGrande],
  );
});

test.afterAll(async () => {
  await banco("update equipe_liame set ativo = false where user_id = $1", [userId]);
});

async function entrar(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(EMAIL);
  await page.getByLabel("Senha").fill(SENHA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
  if (!page.url().includes("/liame/segundo-fator")) await page.goto("/liame");
  const cadastrar = async (nome: string) => {
    await page.getByLabel("Nome do fator").filter({ visible: true }).fill(nome);
    await page.getByRole("button", { name: "Gerar QR code" }).filter({ visible: true }).click();
    const segredo = (await page.getByTestId("segredo-totp").filter({ visible: true }).textContent())!.trim();
    await page.getByLabel("Código de 6 números").filter({ visible: true }).fill(codigoTotp(segredo));
    await page.getByRole("button", { name: "Confirmar fator" }).filter({ visible: true }).click();
  };
  await cadastrar("Celular");
  const pedeContingencia = page.getByRole("heading", { name: "Cadastre o fator de contingência" });
  await expect(page.getByRole("heading", { name: "Painel das entidades" }).or(pedeContingencia)).toBeVisible();
  if (await pedeContingencia.isVisible()) await cadastrar("Contingência");
  await expect(page).toHaveURL(/\/liame$/);
}

test("I5 e I3: organograma com mais de 1.000 setores aparece inteiro; PDF lido pela IA vira a prévia e só grava ao importar", async ({ page }) => {
  await entrar(page);

  // I5: os 1.005 setores aparecem (o 1.001º em diante também).
  await page.goto(`/liame/entes?ente=${enteGrande}`);
  const arvore = page.getByTestId("organograma-ente").filter({ visible: true });
  await expect(arvore.getByText("S1005", { exact: true })).toBeVisible();
  await expect(arvore.locator("li")).toHaveCount(1005);
  await expect(page.getByRole("alert").filter({ hasText: "lista completa" })).toHaveCount(0);

  // I3: leitura com IA (simulada) do ente vazio.
  await page.goto(`/liame/entes?ente=${enteVazio}`);
  const form = page.getByTestId("colar-organograma").filter({ visible: true });
  await form.getByLabel("Escolher o organograma do ente para a IA ler").setInputFiles({
    name: "organograma-ficticio.pdf",
    mimeType: "application/pdf",
    buffer: pdfFicticio("Organograma institucional ficticio"),
  });
  await expect(form.getByTestId("lido-pela-ia")).toBeVisible({ timeout: 90_000 });
  const caixa = form.getByLabel("Cole o organograma");
  await expect(caixa).toHaveValue("GABT - Gabinete do Secretário\n  SUPT - Superintendência de Testes\n    COENS - Coordenação de Ensaios");
  await expect(form.getByText("Prévia · 3 setores")).toBeVisible();
  // Nada gravado ainda: a IA só propôs.
  await expect(page.getByTestId("organograma-vazio").filter({ visible: true })).toBeVisible();
  expect((await banco("select count(*)::int as n from ente_setor where ente_id = $1", [enteVazio]))[0].n).toBe(0);

  // A equipe corrige um nome na própria caixa e importa.
  await caixa.fill((await caixa.inputValue()).replace("Coordenação de Ensaios", "Coordenação de Ensaios Clínicos"));
  await form.getByRole("button", { name: "Importar setores" }).click();
  await expect(form.getByRole("status").filter({ hasText: "3 setores novos" })).toBeVisible();
  const setores = await banco(
    "select s.sigla, s.nome, p.sigla as sup from ente_setor s left join ente_setor p on p.id = s.superior_id where s.ente_id = $1 order by s.sigla",
    [enteVazio],
  );
  expect(setores).toEqual([
    { sigla: "COENS", nome: "Coordenação de Ensaios Clínicos", sup: "SUPT" },
    { sigla: "GABT", nome: "Gabinete do Secretário", sup: null },
    { sigla: "SUPT", nome: "Superintendência de Testes", sup: "GABT" },
  ]);
  const imp = await banco("select situacao, aplicado_por from importacao where ente_id = $1", [enteVazio]);
  expect(imp).toEqual([{ situacao: "aplicada", aplicado_por: userId }]);
  const ia = await banco(
    "select r.autor_tipo from registro_administrativo r join importacao i on i.id = r.alvo_id where i.ente_id = $1 and r.operacao = 'importacao.leitura'",
    [enteVazio],
  );
  expect(ia).toEqual([{ autor_tipo: "ia" }]);
  await expect(page.getByTestId("organograma-ente").filter({ visible: true }).getByText("COENS", { exact: true })).toBeVisible();
});
