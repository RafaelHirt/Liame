import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectar, emUso } from "./helpers";

// Fase 2.5b1 · funil de implantação com duas sessões independentes do PostgreSQL (lotes de
// convites, destino do tema no Corporativo e aceite simultâneo).
// A sessão A faz a primeira operação sem confirmar; a sessão B tenta a operação concorrente e
// precisa esperar a trava (conferido em pg_stat_activity); A confirma e B decide com o estado já
// gravado. No fim, a conexão de administração apaga o que o teste confirmou (com os gatilhos de
// imutabilidade desligados só nessa limpeza).

const EQUIPE = "50000000-0000-4000-8000-000000000009";
const JUSTIFICATIVA = "Teste de concorrência do funil (fictício).";
const CPF = ["52601815906", "08301661305"];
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


/** Entidade nova confirmada (fora das sessões A e B), com unidade, gerência, cargo e duas pessoas. */
async function base() {
  await como(a, EQUIPE, null, "aal2");
  const ent = (await a.query("select (public.criar_entidade('CONC', 'Concorrência (fictícia)', null)->>'id')::uuid as id")).rows[0].id as string;
  const un = (await a.query("select (public.criar_unidade($1, 'HUX', 'Hospital fictício')->>'id')::uuid as id", [ent])).rows[0].id as string;
  const ger = (await a.query("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'GEFIN', 'Gerência') returning id", [ent, un])).rows[0].id as string;
  const cargo = (await a.query("select (public.salvar_cargo(null, $1, null, 'Gerente')->>'id')::uuid as id", [ent])).rows[0].id as string;
  const pessoas: string[] = [];
  for (const [i, nome] of ["Ana Fictícia", "Beto Fictício"].entries()) {
    const r = await a.query("select (public.salvar_pessoa(null, $1, $2, $3, $4, $5, $6, false)->>'id')::uuid as id", [
      ent, nome, `p${i}@conc.liame.test`, CPF[i], cargo, ger,
    ]);
    pessoas.push(r.rows[0].id as string);
  }
  await a.query("commit");
  limpeza.push(
    `delete from privado.desligamento where entidade_id = '${ent}'`,
    `delete from convite_vinculo where entidade_id = '${ent}'`,
    `delete from convite where entidade_id = '${ent}'`,
    `delete from lote_convite where entidade_id = '${ent}'`,
    `delete from perfil where entidade_id = '${ent}'`,
    `delete from pessoa where entidade_id = '${ent}'`,
    `delete from cargo where entidade_id = '${ent}'`,
    `delete from tema_destino where entidade_id = '${ent}'`,
    `delete from area where entidade_id = '${ent}'`,
    `delete from unidade where entidade_id = '${ent}'`,
    `delete from entidade where id = '${ent}'`,
    `delete from auth.users where email like '%@conc.liame.test'`,
  );
  return { ent, un, ger, pessoas };
}

describe("funil com duas sessões", () => {
  it("dois lotes ao mesmo tempo para a mesma pessoa: o segundo espera e substitui; nunca dois pendentes", async () => {
    const { ent, pessoas } = await base();
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    await a.query("select public.emitir_convites($1, $2::uuid[], gen_random_uuid(), $3)", [ent, pessoas, JUSTIFICATIVA]);
    const segundo = b.query("select public.emitir_convites($1, $2::uuid[], gen_random_uuid(), $3) as r", [ent, [pessoas[0]], JUSTIFICATIVA]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect((await segundo).rows[0].r).toMatchObject({ ok: true });
    await b.query("commit");
    const pend = await adm.query("select pessoa_id, count(*)::int as n from convite where entidade_id = $1 and situacao = 'pendente' group by 1", [ent]);
    expect(pend.rows.every((r) => r.n === 1)).toBe(true);
    expect(pend.rows).toHaveLength(2);
    expect((await adm.query("select count(*)::int as n from convite where entidade_id = $1 and situacao = 'substituido'", [ent])).rows[0].n).toBe(1);
  });

  it("dois destinos para o mesmo tema do Corporativo ao mesmo tempo: fica um só", async () => {
    const { ent } = await base();
    const dex = (await adm.query("select id from area where entidade_id = $1 and e_diretoria_executiva", [ent])).rows[0].id as string;
    const jur = (await adm.query("insert into area (entidade_id, sigla, nome, ligada_a_id) values ($1, 'JUR', 'Jurídico', $2) returning id", [ent, dex])).rows[0].id as string;
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    await a.query("select public.definir_tema($1, null, $2, $3, '{}')", [ent, FIN, dex]);
    const segundo = b.query("select public.definir_tema($1, null, $2, $3, '{}') as r", [ent, FIN, jur]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect((await segundo).rows[0].r).toEqual({ ok: true });
    await b.query("commit");
    const d = await adm.query("select area_id from tema_destino where entidade_id = $1 and unidade_id is null and especialidade_id = $2", [ent, FIN]);
    expect(d.rows).toEqual([{ area_id: jur }]);
  });

  it("o mesmo convite aceito em duas sessões: só uma conclui", async () => {
    const { ent, pessoas } = await base();
    await como(a, EQUIPE, null, "aal2");
    const r = await a.query("select public.emitir_convites($1, $2::uuid[], gen_random_uuid(), $3) as r", [ent, [pessoas[0]], JUSTIFICATIVA]);
    await a.query("commit");
    const token = r.rows[0].r.convites[0].token as string;
    const u = (await adm.query("insert into auth.users (id, email) values (gen_random_uuid(), 'p0@conc.liame.test') returning id")).rows[0].id as string;
    await como(a, u, null);
    await como(b, u, null);
    const pidB = await pidDe(b);
    const primeiro = await a.query("select public.aceitar_convite($1) as r", [token]);
    expect(primeiro.rows[0].r).toMatchObject({ ok: true });
    const segundo = b.query("select public.aceitar_convite($1) as r", [token]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect((await segundo).rows[0].r).toEqual({ ok: false, erro: "convite_utilizado" });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from perfil where user_id = $1", [u])).rows[0].n).toBe(1);
  });

  it("I1 (auditoria do PR #11): o mesmo lote enviado duas vezes ao mesmo tempo dá um lote só; o segundo recebe o resultado", async () => {
    const { ent, pessoas } = await base();
    const chave = (await adm.query("select gen_random_uuid() as id")).rows[0].id as string;
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    const primeiro = await a.query("select public.emitir_convites($1, $2::uuid[], $3, $4) as r", [ent, pessoas, chave, JUSTIFICATIVA]);
    expect(primeiro.rows[0].r).toMatchObject({ ok: true, repetido: false });
    const segundo = b.query("select public.emitir_convites($1, $2::uuid[], $3, $4) as r", [ent, pessoas, chave, JUSTIFICATIVA]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    const r2 = (await segundo).rows[0].r;
    expect(r2).toMatchObject({ ok: true, repetido: true });
    expect(r2.convites.every((x: { token?: string }) => x.token === undefined)).toBe(true);
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from lote_convite where chave = $1", [chave])).rows[0].n).toBe(1);
    expect((await adm.query("select count(*)::int as n from convite where entidade_id = $1", [ent])).rows[0].n).toBe(2);
  });

  it("B2 (auditoria do PR #11): desligamento e confirmação do administrador ao mesmo tempo dão um resultado só", async () => {
    const { ent, ger } = await base();
    await como(a, EQUIPE, null, "aal2");
    const cargo = (await a.query("select id from cargo where entidade_id = $1 limit 1", [ent])).rows[0].id as string;
    const p = (await a.query("select (public.salvar_pessoa(null, $1, 'Diretora Fictícia', 'dir@conc.liame.test', $2, $3, $4, true)->>'id')::uuid as id", [
      ent, "18609139034", cargo, ger, // CPF fictício diferente dos de base()
    ])).rows[0].id as string;
    const conv = (await a.query("select public.emitir_convites($1, array[$2]::uuid[], gen_random_uuid(), $3) as r", [ent, p, JUSTIFICATIVA])).rows[0].r.convites[0];
    await a.query("commit");
    const u = (await adm.query("insert into auth.users (id, email) values (gen_random_uuid(), 'dir@conc.liame.test') returning id")).rows[0].id as string;
    await como(a, u, null);
    expect((await a.query("select public.aceitar_convite($1) as r", [conv.token])).rows[0].r).toMatchObject({ aguarda_confirmacao: true });
    await a.query("commit");
    // A: desliga a pessoa (o gatilho revoga o pedido e trava o convite). B: a equipe confirma e espera.
    await a.query("begin");
    await a.query("update pessoa set situacao = 'desligada' where id = $1", [p]);
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    const confirmar = b.query("select public.confirmar_administrador($1, $2) as r", [conv.convite_id, JUSTIFICATIVA]).then(
      () => "confirmou",
      (e: { hint?: string }) => e.hint,
    );
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await confirmar).toBe("convite_nao_pendente");
    await b.query("rollback");
    expect((await adm.query("select count(*)::int as n from perfil where user_id = $1 and papel = 'admin_entidade'", [u])).rows[0].n).toBe(0);
    expect((await adm.query("select situacao, motivo from convite where id = $1", [conv.convite_id])).rows[0]).toEqual({ situacao: "revogado", motivo: "desligamento" });
  });

  /** Entidade pronta para ativar: administradora confirmada (inserida direto, fora das sessões). */
  async function prontaParaAtivar() {
    const base0 = await base();
    const u = (await adm.query("insert into auth.users (id, email) values (gen_random_uuid(), 'admin@conc.liame.test') returning id")).rows[0].id as string;
    await adm.query("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Admin')", [u, base0.ent]);
    return base0;
  }

  it("I1 (2ª auditoria do PR #11): ativação antes da emissão — a emissão espera e a equipe é recusada", async () => {
    const { ent, pessoas } = await prontaParaAtivar();
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    expect((await a.query("select public.mudar_situacao_entidade($1, 'ativa', $2) as r", [ent, JUSTIFICATIVA])).rows[0].r).toEqual({ ok: true });
    const emissao = b.query("select public.emitir_convites($1, $2::uuid[], gen_random_uuid(), $3) as r", [ent, pessoas, JUSTIFICATIVA]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect((await emissao).rows[0].r).toMatchObject({ ok: false, erro: "sem_permissao" });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from convite where entidade_id = $1", [ent])).rows[0].n).toBe(0);
  });

  it("I1 (2ª auditoria do PR #11): emissão antes da ativação — a ativação espera e os convites continuam valendo", async () => {
    const { ent, pessoas } = await prontaParaAtivar();
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    expect((await a.query("select public.emitir_convites($1, $2::uuid[], gen_random_uuid(), $3) as r", [ent, pessoas, JUSTIFICATIVA])).rows[0].r)
      .toMatchObject({ ok: true });
    const ativacao = b.query("select public.mudar_situacao_entidade($1, 'ativa', $2) as r", [ent, JUSTIFICATIVA]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect((await ativacao).rows[0].r).toEqual({ ok: true });
    await b.query("commit");
    const c = await adm.query("select situacao, criado_por_tipo from convite where entidade_id = $1", [ent]);
    expect(c.rows).toEqual([
      { situacao: "pendente", criado_por_tipo: "equipe" },
      { situacao: "pendente", criado_por_tipo: "equipe" },
    ]);
  });

  it("S4 (auditoria do PR #12): duas sessões criando o mesmo cargo ao mesmo tempo gravam um só", async () => {
    const { ent } = await base();
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    expect((await a.query("select public.criar_cargo($1, 'Assessor(a)', true, false, '{}') as r", [ent])).rows[0].r).toMatchObject({ criados: 1 });
    const segunda = b.query("select public.criar_cargo($1, 'assessor(a)', true, false, '{}') as r", [ent]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect((await segunda).rows[0].r).toMatchObject({ ok: true, criados: 0, existentes: 1 });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from cargo where entidade_id = $1 and lower(nome) = 'assessor(a)'", [ent])).rows[0].n).toBe(1);
  });

  it("I1 (reauditoria do PR #12): duas sessões criando temas com as mesmas iniciais ficam com códigos diferentes", async () => {
    await como(a, EQUIPE, null, "aal2");
    await como(b, EQUIPE, null, "aal2");
    const pidB = await pidDe(b);
    const ra = (await a.query("select public.criar_tema('Recursos Humanos Conc', null, null, $1::text[]) as r", [["RHC", "REC", "RECU"]])).rows[0].r;
    const segunda = b.query("select public.criar_tema('Regulação Hospitalar Conc', null, null, $1::text[]) as r", [["RHC", "REG", "REGU"]]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    const rb = (await segunda).rows[0].r;
    await b.query("commit");
    expect(ra).toMatchObject({ ok: true, codigo: "RHC" });
    expect(rb).toMatchObject({ ok: true, codigo: "REG" });
    limpeza.push("delete from especialidade where codigo in ('RHC', 'REG')");
  });
});
