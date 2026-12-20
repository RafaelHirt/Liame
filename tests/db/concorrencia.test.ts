import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar, emUso } from "./helpers";

// Revisão do PR #5 · concorrência entre desativar/alterar e aplicar marcadores, com duas sessões
// independentes do PostgreSQL (como dois usuários do app ao mesmo tempo).
//
// Estratégia: o marcador é criado e confirmado (commit) por uma conexão de administração; cada
// sessão abre a própria transação como a usuária (papel authenticated, claims e cabeçalho do
// perfil). A sessão A segura a linha do marcador (desativa ou renomeia sem confirmar); a sessão B
// tenta marcar e precisa esperar a trava (conferido em pg_locks); A confirma e B segue com o
// estado já gravado. No fim, a administração apaga o que foi criado (com os gatilhos de
// imutabilidade desligados só nessa limpeza).

const U = ID.usuario;
const PF = ID.perfil;
const P = ID.processo;
const A = ID.area;

let adm: Client;
let a: Client;
let b: Client;
let marcador: string;

beforeAll(async () => {
  [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
});
afterAll(async () => {
  await Promise.all([adm?.end(), a?.end(), b?.end()]);
});

async function criarMarcador(nome: string) {
  const { rows } = await adm.query(
    "insert into marcador (entidade_id, area_id, nome, cor, criado_por) values ($1, $2, $3, 'azul', $4) returning id",
    [ID.entidade.HMTJ, A.HEAL_GEMOD, nome, U.juliana],
  );
  marcador = rows[0].id;
}

afterEach(async () => {
  await a.query("rollback").catch(() => undefined);
  await b.query("rollback").catch(() => undefined);
  if (!marcador) return;
  await adm.query("begin");
  await adm.query("set local session_replication_role = replica"); // só para apagar o histórico de teste
  await adm.query("delete from marcador_evento where marcador_id = $1", [marcador]);
  await adm.query("delete from processo_marcador where marcador_id = $1", [marcador]);
  await adm.query("delete from marcador where id = $1", [marcador]);
  await adm.query("commit");
});

/** Abre a transação da sessão como Juliana (HMTJ/HEAL/GEMOD), com o perfil em uso no cabeçalho. */
async function comoJuliana(c: Client) {
  await c.query("begin");
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.juliana, role: "authenticated" })]);
  await emUso(c, PF.juliana);
}

/** Processo do servidor da sessão (para conferir, em pg_stat_activity, que ela espera uma trava). */
async function pidDe(c: Client): Promise<number> {
  return (await c.query("select pg_backend_pid() as pid")).rows[0].pid;
}
/** Espera a sessão ficar bloqueada aguardando uma trava (prova que a corrida aconteceu). */
async function bloqueada(pid: number) {
  for (let i = 0; i < 100; i++) {
    const { rows } = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
    if (rows[0]?.wait_event_type === "Lock") return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}

describe("marcadores com duas sessões", () => {
  it("desativar enquanto outra pessoa marca: a marcação espera e é recusada; nada fica aplicado", async () => {
    await criarMarcador("Corrida desativa");
    await comoJuliana(a);
    await comoJuliana(b);
    const pidB = await pidDe(b);
    await a.query("select public.ativar_marcador($1, $2, false)", [PF.juliana, marcador]);
    const marcar = b.query("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, marcador]).then(
      () => null,
      (e: { hint?: string }) => e,
    );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await marcar).toMatchObject({ hint: "marcador_inativo" });
    await b.query("rollback");
    const { rows } = await adm.query("select count(*)::int as n from processo_marcador where marcador_id = $1", [marcador]);
    expect(rows[0].n).toBe(0);
    const ev = await adm.query("select count(*)::int as n from marcador_evento where marcador_id = $1", [marcador]);
    expect(ev.rows[0].n).toBe(0);
  });

  it("marcar primeiro e desativar depois: a desativação espera a marcação e a remove junto", async () => {
    await criarMarcador("Corrida marca antes");
    await comoJuliana(a);
    await comoJuliana(b);
    const pidB = await pidDe(b);
    await a.query("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, marcador]);
    const desativar = b.query("select public.ativar_marcador($1, $2, false)", [PF.juliana, marcador]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    await desativar;
    await b.query("commit");
    const { rows } = await adm.query("select ativo from marcador where id = $1", [marcador]);
    expect(rows[0].ativo).toBe(false);
    const pm = await adm.query("select count(*)::int as n from processo_marcador where marcador_id = $1", [marcador]);
    expect(pm.rows[0].n).toBe(0);
  });

  it("renomear enquanto outra pessoa marca: a marcação espera e grava o nome novo no histórico", async () => {
    await criarMarcador("Nome antigo");
    await comoJuliana(a);
    await comoJuliana(b);
    const pidB = await pidDe(b);
    await a.query("select public.alterar_marcador($1, $2, 'Nome novo', 'verde')", [PF.juliana, marcador]);
    const marcar = b.query("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, marcador]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    await marcar;
    await b.query("commit");
    const { rows } = await adm.query("select evento, nome, cor from marcador_evento where marcador_id = $1", [marcador]);
    expect(rows).toEqual([{ evento: "marcado", nome: "Nome novo", cor: "verde" }]);
  });

  it("duas pessoas marcando o mesmo processo ao mesmo tempo: uma marcação e um evento", async () => {
    await criarMarcador("Corrida dupla");
    await comoJuliana(a);
    await comoJuliana(b);
    const pidB = await pidDe(b);
    await a.query("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, marcador]);
    const marcar = b.query("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, marcador]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    await marcar;
    await b.query("commit");
    const pm = await adm.query("select count(*)::int as n from processo_marcador where marcador_id = $1", [marcador]);
    expect(pm.rows[0].n).toBe(1);
    const ev = await adm.query("select count(*)::int as n from marcador_evento where marcador_id = $1 and evento = 'marcado'", [marcador]);
    expect(ev.rows[0].n).toBe(1);
  });
});

// Fase 2.3 · "Assumir processo" com duas sessões: só uma pessoa assume; a outra espera a trava do
// processo e, depois do commit da primeira, recebe ja_atribuido com o nome de quem assumiu.
describe("assumir processo com duas sessões", () => {
  const PROC = "7b000000-0000-4000-8000-000000000001";
  const PERFIL_ROBERTO_GEMOD = "6b000000-0000-4000-8000-000000000001";

  afterEach(async () => {
    await adm.query("begin");
    await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste criou
    await adm.query("delete from andamento where processo_id = $1", [PROC]);
    await adm.query("delete from processo_area where processo_id = $1", [PROC]);
    await adm.query("delete from processo where id = $1", [PROC]);
    await adm.query("delete from perfil where id = $1", [PERFIL_ROBERTO_GEMOD]);
    await adm.query("commit");
  });

  it("as duas tentam ao mesmo tempo: só a primeira assume; a segunda é recusada e nada é sobrescrito", async () => {
    await adm.query("begin");
    await adm.query(
      `insert into processo (id, entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo)
       values ($1, $2, 'LIA-2097.000001', 'Solicitação de informações', 'Demanda fictícia de teste', $3, $4,
               privado.hoje() - 1, privado.hoje() + 10, 'data_fixa')`,
      [PROC, ID.entidade.HMTJ, ID.orgao.GEMOD, ID.unidade.HEAL],
    );
    await adm.query(
      "insert into processo_area (processo_id, entidade_id, area_id, papel, recebida_em) values ($1, $2, $3, 'providencias', now())",
      [PROC, ID.entidade.HMTJ, A.HEAL_GEMOD],
    );
    await adm.query(
      "insert into perfil (id, user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, $3, 'area', $4, $5, 'Roberto Lima')",
      [PERFIL_ROBERTO_GEMOD, U.roberto, ID.entidade.HMTJ, ID.unidade.HEAL, A.HEAL_GEMOD],
    );
    await adm.query("commit");

    await comoJuliana(a);
    await b.query("begin");
    await b.query("set local role authenticated");
    await b.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.roberto, role: "authenticated" })]);
    await emUso(b, PERFIL_ROBERTO_GEMOD);
    const pidB = await pidDe(b);

    await a.query("select public.assumir_processo($1, $2)", [PF.juliana, PROC]);
    const segunda = b.query("select public.assumir_processo($1, $2)", [PERFIL_ROBERTO_GEMOD, PROC]).then(
      () => null,
      (e: { hint?: string; detail?: string }) => e,
    );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toMatchObject({ hint: "ja_atribuido", detail: "Juliana Costa" });
    await b.query("rollback");

    const { rows } = await adm.query("select atribuida_a, atribuida_nome from processo_area where processo_id = $1", [PROC]);
    expect(rows).toEqual([{ atribuida_a: U.juliana, atribuida_nome: "Juliana Costa" }]);
    const ev = await adm.query("select count(*)::int as n from andamento where processo_id = $1 and acao = 'atribuido'", [PROC]);
    expect(ev.rows[0].n).toBe(1);
  });
});
