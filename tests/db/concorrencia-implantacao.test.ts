import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ID, conectar, emUso } from "./helpers";

// Fase 2.5a · operações administrativas críticas com duas sessões independentes do PostgreSQL.
// A sessão A faz a primeira operação sem confirmar; a sessão B tenta a operação concorrente e
// precisa esperar a trava (conferido em pg_stat_activity); A confirma e B decide com o estado já
// gravado. No fim, a conexão de administração apaga o que o teste confirmou (com os gatilhos de
// imutabilidade desligados só nessa limpeza).

const U = ID.usuario;
const PF = ID.perfil;
const A = ID.area;
const HMTJ = ID.entidade.HMTJ;
const EQUIPE = "50000000-0000-4000-8000-000000000009";
const SEM_PERFIL = "50000000-0000-4000-8000-000000000008";
const JUSTIFICATIVA = "Teste de concorrência da implantação (fictício).";
const FIN = "80000000-0000-4000-8000-000000000001";

let adm: Client;
let a: Client;
let b: Client;
let registroAntes = 0;
let limpeza: string[] = [];

beforeAll(async () => {
  [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
});
afterAll(async () => {
  await Promise.all([adm?.end(), a?.end(), b?.end()]);
});
beforeEach(async () => {
  registroAntes = Number((await adm.query("select coalesce(max(id), 0) as m from registro_administrativo")).rows[0].m);
  limpeza = [];
});
afterEach(async () => {
  await a.query("rollback").catch(() => undefined);
  await b.query("rollback").catch(() => undefined);
  await adm.query("begin");
  await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste confirmou
  for (const sql of limpeza) await adm.query(sql);
  await adm.query("delete from registro_administrativo where id > $1", [registroAntes]);
  await adm.query("commit");
});

async function como(c: Client, usuario: string, perfil: string | null, aal: "aal1" | "aal2" = "aal1") {
  await c.query("begin");
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated", aal })]);
  await emUso(c, perfil);
}
async function pidDe(c: Client): Promise<number> {
  return (await c.query("select pg_backend_pid() as pid")).rows[0].pid;
}
async function bloqueada(pid: number) {
  for (let i = 0; i < 100; i++) {
    const { rows } = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
    if (rows[0]?.wait_event_type === "Lock") return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}

describe("implantação com duas sessões", () => {
  it("os dois últimos administradores se desativam ao mesmo tempo: a segunda desativação é recusada", async () => {
    const outra = "5e000000-0000-4000-8000-000000000001";
    const pOutra = "6e000000-0000-4000-8000-000000000001";
    limpeza.push(`delete from perfil where id = '${pOutra}'`, `delete from auth.users where id = '${outra}'`);
    await adm.query("insert into auth.users (id, email) values ($1, 'segunda-admin@hmtj.liame.test')", [outra]);
    await adm.query(
      "insert into perfil (id, user_id, entidade_id, papel, nome_exibicao) values ($1, $2, $3, 'admin_entidade', 'Segunda administradora (fictícia)')",
      [pOutra, outra, HMTJ],
    );

    await como(a, U.marta, PF.marta);
    await como(b, outra, pOutra);
    const pidB = await pidDe(b);
    await a.query("update perfil set ativo = false where id = $1", [pOutra]);
    const segunda = b.query("update perfil set ativo = false where id = $1", [PF.marta]).then(
      () => null,
      (e: { hint?: string }) => e.hint ?? "erro",
    );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toBe("ultimo_administrador");
    const ativos = await adm.query("select id from perfil where entidade_id = $1 and papel = 'admin_entidade' and ativo", [HMTJ]);
    expect(ativos.rows.map((r) => r.id)).toEqual([PF.marta]);
  });

  it("ativar a entidade enquanto alguém desativa a única diretoria: a ativação espera e é recusada", async () => {
    const ent = "1e000000-0000-4000-8000-000000000001";
    const un = "2e000000-0000-4000-8000-000000000001";
    const dir = "3e000000-0000-4000-8000-000000000001";
    const adminUser = "5e000000-0000-4000-8000-000000000002";
    limpeza.push(
      `delete from perfil where entidade_id = '${ent}'`,
      `delete from area where entidade_id = '${ent}'`,
      `delete from unidade where entidade_id = '${ent}'`,
      `delete from entidade where id = '${ent}'`,
      `delete from auth.users where id = '${adminUser}'`,
    );
    await adm.query("insert into entidade (id, sigla, nome) values ($1, 'CONC', 'Entidade de concorrência (fictícia)')", [ent]);
    await adm.query("insert into unidade (id, entidade_id, sigla, nome) values ($1, $2, 'UNI', 'Unidade fictícia')", [un, ent]);
    await adm.query(
      "insert into area (id, entidade_id, unidade_id, sigla, nome, e_diretoria, especialidade_id) values ($1, $2, $3, 'DIR', 'Diretoria fictícia', true, $4)",
      [dir, ent, un, FIN],
    );
    await adm.query("insert into auth.users (id, email) values ($1, 'admin@conc.liame.test')", [adminUser]);
    await adm.query("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Admin fictícia')", [adminUser, ent]);

    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    await a.query("update area set ativa = false where id = $1", [dir]);
    const ativacao = b.query("select public.mudar_situacao_entidade($1, 'ativa', $2) as r", [ent, JUSTIFICATIVA]).then(
      () => null,
      (e: { hint?: string }) => e.hint ?? "erro",
    );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await ativacao).toBe("implantacao_incompleta");
    expect((await adm.query("select situacao from entidade where id = $1", [ent])).rows[0].situacao).toBe("implantacao");
  });

  it("a mesma conta entra na equipe e recebe perfil ao mesmo tempo: a segunda operação é recusada", async () => {
    limpeza.push(`delete from equipe_liame where user_id = '${SEM_PERFIL}'`, `delete from perfil where user_id = '${SEM_PERFIL}'`);
    await a.query("begin");
    await b.query("begin");
    const pidB = await pidDe(b);
    await a.query("insert into equipe_liame (user_id, nome) values ($1, 'Pessoa da equipe (fictícia)')", [SEM_PERFIL]);
    const perfil = b
      .query("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Mesma conta')", [SEM_PERFIL, HMTJ])
      .then(
        () => null,
        (e: { hint?: string }) => e.hint ?? "erro",
      );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await perfil).toBe("identidade_misturada");
    expect((await adm.query("select count(*)::int as n from perfil where user_id = $1", [SEM_PERFIL])).rows[0].n).toBe(0);
  });

  it("duas ligações simultâneas no organograma que formariam um ciclo: a segunda é recusada", async () => {
    limpeza.push(`update area set ligada_a_id = null where id in ('${A.HEAL_GEFIN}', '${A.HEAL_GEPES}')`);
    await como(a, U.marta, PF.marta);
    await como(b, U.marta, PF.marta);
    const pidB = await pidDe(b);
    await a.query("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEPES, A.HEAL_GEFIN]);
    const segunda = b.query("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEFIN, A.HEAL_GEPES]).then(
      () => null,
      (e: { hint?: string }) => e.hint ?? "erro",
    );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toBe("organograma_ciclo");
    const ligadas = await adm.query("select id, ligada_a_id from area where id in ($1, $2) order by sigla", [A.HEAL_GEFIN, A.HEAL_GEPES]);
    expect(ligadas.rows).toEqual([
      { id: A.HEAL_GEFIN, ligada_a_id: A.HEAL_GEPES },
      { id: A.HEAL_GEPES, ligada_a_id: null },
    ]);
  });
});
