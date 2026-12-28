import { expect, type Page } from "@playwright/test";
import { Client } from "pg";

// Apoio dos testes de ponta a ponta para o fluxo de documentos (mega pacote): incluir documento,
// assinar com a senha e enviar; e uma mensagem fictícia na Entrada para iniciar processo "a partir
// do ofício do órgão" (só nesse caso o Iniciar processo escolhe áreas e tema).

export const SENHA_FICTICIA = "LiameDemo2026"; // senha FICTÍCIA do seed local
const HMTJ = "10000000-0000-4000-8000-000000000001";

export type TipoDoc = "Ofício" | "Despacho";

/** Abre "Incluir documento" e o editor em folha em branco. */
export async function incluirDocumento(page: Page, tipo: TipoDoc) {
  await page.getByTestId("incluir-documento").filter({ visible: true }).click();
  const escolha = page.getByRole("dialog", { name: "Incluir documento" });
  await escolha.getByRole("radio", { name: new RegExp(`^${tipo}`) }).check();
  await escolha.getByRole("button", { name: "Abrir editor" }).click();
  const editor = page.getByTestId("editor-minuta");
  await expect(editor).toBeVisible();
  return { editor, texto: editor.getByRole("textbox", { name: `Texto: ${tipo}` }) };
}

/** Escreve, preenche Para e Assunto, assina com a própria senha e envia. */
export async function documentoAssinadoEEnviado(
  page: Page,
  d: { tipo: TipoDoc; texto: string; assunto: string; para: string },
) {
  const { editor, texto } = await incluirDocumento(page, d.tipo);
  await texto.pressSequentially(d.texto);
  await editor.getByLabel("Para").selectOption({ label: d.para });
  await editor.getByLabel("Assunto").fill(d.assunto);
  await editor.getByRole("button", { name: "Assinar" }).click();
  const quem = page.getByRole("dialog", { name: "Quem vai assinar?" });
  await quem.getByLabel("Sua senha", { exact: true }).fill(SENHA_FICTICIA);
  await quem.getByRole("button", { name: "Assinar" }).click();
  await expect(editor.getByTestId("situacao-minuta")).toHaveText("Assinado");
  await editor.getByRole("button", { name: "Enviar" }).click();
  await expect(editor).toBeHidden();
}

/** Minuta salva (sem assinar): escreve e usa "Salvar e sair". */
export async function minutaSalva(page: Page, d: { tipo: TipoDoc; texto: string; assunto?: string }) {
  const { editor, texto } = await incluirDocumento(page, d.tipo);
  await texto.pressSequentially(d.texto);
  if (d.assunto) await editor.getByLabel("Assunto").fill(d.assunto);
  await editor.getByRole("button", { name: "Salvar e sair" }).click();
  await expect(editor).toBeHidden();
}

/** Mensagem fictícia nova na Entrada da HMTJ (dados fictícios), para a unidade dada (nula = não informada). */
export async function mensagemNaEntrada(d: {
  assunto: string;
  unidade: string | null;
  numero?: string;
  texto?: string;
  /** Recebida há N dias (padrão: agora). */
  diasAtras?: number;
}): Promise<string> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const r = await c.query(
      `insert into mensagem_entrada (entidade_id, para_unidade_id, orgao_id, remetente_nome, remetente_email, assunto, numero_documento, texto, criado_por, recebida_em)
       select $1, $2, (select id from orgao_externo where entidade_id = $1 order by sigla limit 1),
              'Remetente fictício', 'remetente@ses.liame.test', $3, $4, $5,
              (select id from auth.users where email = 'marta@hmtj.liame.test'), now() - make_interval(days => $6)
       returning id`,
      [HMTJ, d.unidade, d.assunto, d.numero ?? null, d.texto ?? "Texto fictício do ofício recebido, para teste.", d.diasAtras ?? 0],
    );
    return r.rows[0].id as string;
  } finally {
    await c.end();
  }
}
