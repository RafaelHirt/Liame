import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar, emUso } from "./helpers";

// 2ª reauditoria do PR #35 · I1: pedir a assinatura de uma pessoa e, ao mesmo tempo, transferi-la
// de área, com duas sessões reais do PostgreSQL, nas duas ordens. O pedido trava a pessoa antes do
// processo e da minuta (mesma ordem da transferência): quem chega depois espera (conferido em
// pg_stat_activity), nunca há deadlock, e o pedido nunca fica preso à lotação antiga.
// Pessoa, minuta e sessões fictícias, criadas e confirmadas pela administração e apagadas no fim
// (com os gatilhos de imutabilidade desligados só nessa limpeza).

const U = ID.usuario;
const PF = ID.perfil;
const A = ID.area;
const HMTJ = ID.entidade.HMTJ;
const HEAL = ID.unidade.HEAL;
const PROCESSO = "70000000-0000-4000-8000-000000000002"; // seed: aberto na HMTJ/HEAL/GEFIN (Roberto)

let adm: Client;
let a: Client;
let b: Client;
let registroAntes = 0;
let inicio: Date;
const criados = { usuario: null as string | null, perfil: null as string | null, rascunho: null as string | null, sessoes: [] as string[] };

beforeAll(async () => {
  [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
});
afterAll(async () => {
  await Promise.all([adm?.end(), a?.end(), b?.end()]);
});

async function preparar() {
  inicio = new Date(Date.now() - 1000);
  registroAntes = Number((await adm.query("select coalesce(max(id), 0) as m from registro_administrativo")).rows[0].m);
  criados.usuario = randomUUID();
  await adm.query("insert into auth.users (id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')", [
    criados.usuario,
    `corrida-${criados.usuario.slice(0, 8)}@ficticio.liame.test`,
  ]);
  criados.perfil = (
    await adm.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Pessoa fictícia da corrida') returning id", [
      criados.usuario,
      HMTJ,
      HEAL,
      A.HEAL_GEMOD,
    ])
  ).rows[0].id;
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Despacho fictício da corrida." }] }] };
  const m = (
    await adm.query(
      `insert into rascunho (entidade_id, processo_id, area_id, tipo, texto, conteudo, autor_nome, criado_por, atualizado_por, assunto, para_areas)
       values ($1, $2, $3, 'despacho', privado.texto_do_conteudo($4), $4, 'Roberto Lima', $5, $5, 'Corrida', $6) returning id, versao`,
      [HMTJ, PROCESSO, A.HEAL_GEFIN, JSON.stringify(doc), U.roberto, [A.HEAL_GEMOD]],
    )
  ).rows[0];
  criados.rascunho = m.id;
  const sessao = randomUUID();
  await adm.query("insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ($1, $2, now(), now(), 'aal1')", [sessao, U.roberto]);
  criados.sessoes.push(sessao);
  return { rascunho: m.id as string, versao: m.versao as number, sessao, perfil: criados.perfil as string };
}

afterEach(async () => {
  await a.query("rollback").catch(() => undefined);
  await b.query("rollback").catch(() => undefined);
  await adm.query("begin");
  await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste criou
  if (criados.rascunho) {
    await adm.query("delete from assinatura where rascunho_id = $1", [criados.rascunho]);
    await adm.query("delete from rascunho where id = $1", [criados.rascunho]);
  }
  await adm.query("delete from andamento where processo_id = $1 and criado_em >= $2", [PROCESSO, inicio]);
  if (criados.perfil) await adm.query("delete from perfil where id = $1", [criados.perfil]);
  if (criados.usuario) await adm.query("delete from auth.users where id = $1", [criados.usuario]);
  if (criados.sessoes.length) await adm.query("delete from auth.sessions where id = any($1)", [criados.sessoes.splice(0)]);
  await adm.query("delete from registro_administrativo where id > $1", [registroAntes]);
  await adm.query("commit");
  Object.assign(criados, { usuario: null, perfil: null, rascunho: null });
});

async function comoRoberto(c: Client, sessao: string) {
  await c.query("begin");
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.roberto, role: "authenticated", aal: "aal1", session_id: sessao })]);
  await emUso(c, PF.roberto);
}
async function bloqueada(c: Client) {
  const pid = (await c.query("select pg_backend_pid() as pid")).rows[0].pid;
  return async () => {
    for (let i = 0; i < 150; i++) {
      const { rows } = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
      if (rows[0]?.wait_event_type === "Lock") return true;
      await new Promise((r) => setTimeout(r, 20));
    }
    return false;
  };
}
const PEDIR = "select public.pedir_assinaturas($1, $2, $3, $4)";
const TRANSFERIR = "update perfil set area_id = $1 where id = $2";
const estadoFinal = async (rascunho: string, perfil: string) => ({
  pendentes: (
    await adm.query("select area_id from assinatura where rascunho_id = $1 and perfil_id = $2 and assinada_em is null and cancelada_em is null", [rascunho, perfil])
  ).rows.map((r) => r.area_id),
  situacao: (await adm.query("select situacao from rascunho where id = $1", [rascunho])).rows[0].situacao,
});

describe("pedir a assinatura e transferir a pessoa ao mesmo tempo (duas sessões)", () => {
  it("pedido primeiro: a transferência espera e o gatilho cancela o pedido; a minuta volta a ser Minuta", async () => {
    const m = await preparar();
    await comoRoberto(a, m.sessao);
    await a.query(PEDIR, [PF.roberto, m.rascunho, m.versao, [m.perfil]]);
    await b.query("begin");
    const esperando = await bloqueada(b);
    const transferindo = b.query(TRANSFERIR, [A.HEAL_GEPES, m.perfil]);
    expect(await esperando()).toBe(true);
    await a.query("commit");
    await transferindo;
    await b.query("commit");
    expect(await estadoFinal(m.rascunho, m.perfil)).toEqual({ pendentes: [], situacao: "minuta" });
  });

  it("transferência primeiro: o pedido espera e fica com a lotação nova (a pessoa vê e pode assinar)", async () => {
    const m = await preparar();
    await b.query("begin");
    await b.query(TRANSFERIR, [A.HEAL_GEPES, m.perfil]);
    await comoRoberto(a, m.sessao);
    const esperando = await bloqueada(a);
    const pedindo = a.query(PEDIR, [PF.roberto, m.rascunho, m.versao, [m.perfil]]);
    expect(await esperando()).toBe(true);
    await b.query("commit");
    await pedindo;
    await a.query("commit");
    expect(await estadoFinal(m.rascunho, m.perfil)).toEqual({ pendentes: [A.HEAL_GEPES], situacao: "aguardando_assinatura" });
    const vale = await adm.query("select privado.pedido_vale(x, p) as ok from assinatura x, perfil p where x.rascunho_id = $1 and p.id = x.perfil_id", [m.rascunho]);
    expect(vale.rows).toEqual([{ ok: true }]);
  });
});
