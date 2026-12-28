import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar, emUso } from "./helpers";

// Auditoria do PR #35 · I4: salvar (inclusive o salvamento automático) e assinar a mesma minuta ao
// mesmo tempo, com duas sessões reais do PostgreSQL. As duas travam na mesma ordem (processo,
// depois a minuta): a segunda espera a primeira (conferido em pg_stat_activity), nunca há deadlock,
// e o resultado é coerente (assinou o que estava gravado, ou salvar é recusado por estar em
// assinatura). A minuta e as sessões do Auth são criadas e confirmadas pela administração e
// apagadas no fim (com os gatilhos de imutabilidade desligados só nessa limpeza). Dados fictícios.

const U = ID.usuario;
const PF = ID.perfil;
const A = ID.area;
const PROCESSO = "70000000-0000-4000-8000-000000000002"; // seed: aberto na HMTJ/HEAL/GEFIN (Roberto)

let adm: Client;
let a: Client;
let b: Client;
let rascunho: string | null = null;
let inicio: Date;
const sessoes: string[] = [];

const conteudo = (texto: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: texto }] }] });
const SALVAR = `select public.salvar_minuta_formatada($1, $2, 'despacho', $3, $4, $5, null, null, null, true, 'Corrida', null, $6) as r`;

beforeAll(async () => {
  [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
});
afterAll(async () => {
  await Promise.all([adm?.end(), a?.end(), b?.end()]);
});

async function novaSessao(): Promise<string> {
  const id = randomUUID();
  await adm.query("insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ($1, $2, now(), now(), 'aal1')", [id, U.roberto]);
  sessoes.push(id);
  return id;
}

async function criarMinuta(): Promise<{ id: string; versao: number }> {
  inicio = new Date(Date.now() - 1000);
  const doc = conteudo("Texto inicial da corrida fictícia.");
  const { rows } = await adm.query(
    `insert into rascunho (entidade_id, processo_id, area_id, tipo, texto, conteudo, autor_nome, criado_por, atualizado_por, assunto, para_areas)
     values ($1, $2, $3, 'despacho', privado.texto_do_conteudo($4), $4, 'Roberto Lima', $5, $5, 'Corrida', $6) returning id, versao`,
    [ID.entidade.HMTJ, PROCESSO, A.HEAL_GEFIN, JSON.stringify(doc), U.roberto, [A.HEAL_GEMOD]],
  );
  rascunho = rows[0].id;
  return rows[0];
}

afterEach(async () => {
  await a.query("rollback").catch(() => undefined);
  await b.query("rollback").catch(() => undefined);
  await adm.query("begin");
  await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste criou
  if (rascunho) {
    await adm.query("delete from confirmacao_assinatura where rascunho_id = $1", [rascunho]);
    await adm.query("delete from assinatura where rascunho_id = $1", [rascunho]);
    await adm.query("delete from rascunho where id = $1", [rascunho]);
  }
  await adm.query("delete from andamento where processo_id = $1 and criado_em >= $2", [PROCESSO, inicio]);
  if (sessoes.length) await adm.query("delete from auth.sessions where id = any($1)", [sessoes.splice(0)]);
  await adm.query("commit");
  rascunho = null;
});

/** Abre a transação como Roberto (HMTJ/HEAL/GEFIN) numa sessão do Auth, com ou sem senha agora. */
async function comoRoberto(c: Client, sessao: string, senhaAgora = false) {
  await c.query("begin");
  await c.query("set local role authenticated");
  const amr = senhaAgora ? [{ method: "password", timestamp: Math.floor(Date.now() / 1000) + 1 }] : undefined;
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: U.roberto, role: "authenticated", aal: "aal1", session_id: sessao, amr }),
  ]);
  await emUso(c, PF.roberto);
}
async function trocarSessao(c: Client, sessao: string) {
  const amr = [{ method: "password", timestamp: Math.floor(Date.now() / 1000) + 1 }];
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: U.roberto, role: "authenticated", aal: "aal1", session_id: sessao, amr }),
  ]);
}
async function pidDe(c: Client): Promise<number> {
  return (await c.query("select pg_backend_pid() as pid")).rows[0].pid;
}
async function bloqueada(pid: number) {
  for (let i = 0; i < 150; i++) {
    const { rows } = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
    if (rows[0]?.wait_event_type === "Lock") return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}
const resultado = (p: Promise<unknown>) =>
  p.then(
    () => ({ ok: true as const }),
    (e: { code?: string; hint?: string }) => ({ ok: false as const, code: e.code, hint: e.hint }),
  );

describe("salvar e assinar a mesma minuta ao mesmo tempo (duas sessões)", () => {
  it("salvamento automático primeiro: a assinatura espera e é recusada pela versão nova; sem deadlock", async () => {
    const m = await criarMinuta();
    const [s1, s2, s3] = [await novaSessao(), await novaSessao(), await novaSessao()];
    // B pede a confirmação (sessão 2) antes de A salvar.
    await comoRoberto(b, s2);
    const codigo = (await b.query("select public.preparar_assinatura($1, $2, $3) as c", [PF.roberto, m.id, m.versao])).rows[0].c;
    await b.query("commit");
    // A: salvamento automático segura o processo e a minuta.
    await comoRoberto(a, s1);
    await a.query(SALVAR, [PF.roberto, PROCESSO, JSON.stringify(conteudo("Texto mudado pelo salvamento automático.")), m.id, m.versao, [A.HEAL_GEMOD]]);
    // B: assina com a senha (sessão nova) e precisa esperar A.
    await comoRoberto(b, s3, true);
    await trocarSessao(b, s3);
    const pidB = await pidDe(b);
    const assinando = resultado(b.query("select public.assinar_minuta($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, codigo]));
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    const r = await assinando;
    expect(r).toMatchObject({ ok: false, hint: "minuta_alterada" });
    expect(r.ok === false && r.code).not.toBe("40P01");
    await b.query("rollback");
    const [depois] = (await adm.query("select situacao, texto from rascunho where id = $1", [m.id])).rows;
    expect(depois).toEqual({ situacao: "minuta", texto: "Texto mudado pelo salvamento automático." });
  });

  it("assinatura primeiro: o salvamento automático espera e é recusado por estar assinada; sem deadlock", async () => {
    const m = await criarMinuta();
    const [s1, s2, s3] = [await novaSessao(), await novaSessao(), await novaSessao()];
    await comoRoberto(b, s2);
    const codigo = (await b.query("select public.preparar_assinatura($1, $2, $3) as c", [PF.roberto, m.id, m.versao])).rows[0].c;
    await trocarSessao(b, s3);
    await b.query("select public.assinar_minuta($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, codigo]);
    await comoRoberto(a, s1);
    const pidA = await pidDe(a);
    const salvando = resultado(
      a.query(SALVAR, [PF.roberto, PROCESSO, JSON.stringify(conteudo("Mudança durante a assinatura.")), m.id, m.versao, [A.HEAL_GEMOD]]),
    );
    expect(await bloqueada(pidA)).toBe(true);
    await b.query("commit");
    const r = await salvando;
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.code).not.toBe("40P01");
    expect(["minuta_alterada", "minuta_em_assinatura"]).toContain(r.ok === false ? r.hint : "");
    await a.query("rollback");
    const [depois] = (await adm.query("select situacao, texto from rascunho where id = $1", [m.id])).rows;
    expect(depois).toEqual({ situacao: "assinado", texto: "Texto inicial da corrida fictícia." });
  });
});
