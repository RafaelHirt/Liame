import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conectar } from "./helpers";

// Fase 2.5i · importação com duas sessões independentes do PostgreSQL: duas aplicações da mesma
// proposta e duas leituras disputando a última cota do dia. A sessão B precisa esperar a trava
// (conferido em pg_stat_activity) e decidir com o que A gravou. Limpeza no fim pela conexão de
// administração (gatilhos desligados só nessa limpeza). Dados fictícios.

const EQUIPE = "50000000-0000-4000-8000-000000000009";
const PROPOSTA = {
  titulo: "Teste",
  unidade_sugerida: null,
  caixas: [{ ref: "c1", nome: "Gerência Administrativa", sigla_sugerida: "GEADM", ligada_a_ref: null, e_diretoria_sugerida: false, conferir: false, motivo: "" }],
  ligacoes_consultivas: [],
  cargos: [],
  observacoes: [],
};
const ITENS = {
  caixas: [{ ref: "c1", nome: "Gerência Administrativa", sigla: "GEADM", diretoria: false, usar_existente: null, ligada_a_ref: null, ligada_a_id: null }],
  cargos: [{ nome: "Gerente", todos: true, corporativo: false, unidades: [], nova_unidade: false }],
};

let adm: Client;
let a: Client;
let b: Client;
let registroAntes = 0;
let limpeza: string[] = [];
let configAntes: Record<string, unknown> = {};

beforeAll(async () => {
  [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
});
afterAll(async () => {
  await Promise.all([adm?.end(), a?.end(), b?.end()]);
});
beforeEach(async () => {
  registroAntes = Number((await adm.query("select coalesce(max(id), 0) as m from registro_administrativo")).rows[0].m);
  configAntes = (await adm.query("select ia_leituras_dia, ia_teto_mensal_usd from plataforma_config")).rows[0];
  limpeza = [];
});
afterEach(async () => {
  await a.query("rollback").catch(() => undefined);
  await b.query("rollback").catch(() => undefined);
  await adm.query("begin");
  await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste confirmou
  for (const sql of limpeza) await adm.query(sql);
  await adm.query("delete from registro_administrativo where id > $1", [registroAntes]);
  await adm.query("update plataforma_config set ia_leituras_dia = $1, ia_teto_mensal_usd = $2", [configAntes.ia_leituras_dia, configAntes.ia_teto_mensal_usd]);
  await adm.query("commit");
});

async function como(c: Client, usuario: string) {
  await c.query("begin");
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated", aal: "aal2" })]);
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
const val = async (c: Client, sql: string, params: unknown[] = []) => (await c.query(`select ${sql} as r`, params)).rows[0].r;

/** Entidade e duas importações enviadas, confirmadas fora das sessões de teste. */
async function base(sigla: string) {
  await como(a, EQUIPE);
  const ent = (await val(a, "public.criar_entidade($1, 'Concorrência de importação (fictícia)', null)", [sigla])).id as string;
  const imps: string[] = [];
  for (let n = 1; n <= 2; n++) {
    const id = (await val(a, "public.criar_importacao($1, null, false)", [ent])).id as string;
    const arq = await val(a, "public.adicionar_arquivo($1, 'organograma', 'o.pdf', 'application/pdf', 100, $2)", [id, n.toString(16).padStart(64, "0")]);
    // No Supabase (CI), o objeto precisa estar no armazenamento (o teste faz o papel do navegador).
    if ((await adm.query("select to_regclass('storage.objects') is not null as tem")).rows[0].tem) {
      await adm.query("insert into storage.objects (bucket_id, name, metadata) values ('importacao', $1, '{\"size\": 100}')", [arq.caminho]);
    }
    await val(a, "public.confirmar_envio($1)", [id]);
    imps.push(id);
  }
  await a.query("commit");
  limpeza.push(
    `do $$ begin if to_regclass('storage.objects') is not null then
       delete from storage.objects where bucket_id = 'importacao' and name like '${ent}/%'; end if; end $$`,
    `update importacao set tentativa_atual = null where entidade_id = '${ent}'`,
    `delete from importacao_tentativa where entidade_id = '${ent}'`,
    `delete from importacao_arquivo where entidade_id = '${ent}'`,
    `delete from importacao where entidade_id = '${ent}'`,
    `delete from privado.estrutura_versao where entidade_id = '${ent}'`,
    `delete from cargo where entidade_id = '${ent}'`,
    `delete from area where entidade_id = '${ent}'`,
    `delete from unidade where entidade_id = '${ent}'`,
    `delete from entidade where id = '${ent}'`,
  );
  return { ent, imps };
}

describe("importação com duas sessões", () => {
  it("duas aplicações da mesma proposta ao mesmo tempo: só uma grava", async () => {
    const { ent, imps } = await base("CIMA");
    // Proposta gravada como a Edge Function faria.
    await como(a, EQUIPE);
    const t = (await val(a, "public.iniciar_leitura($1)", [imps[0]])).tentativa as string;
    await a.query("commit");
    await adm.query("select public.registrar_resultado_leitura($1, $2::jsonb, null, 'x', 1, 1, 0.01, false)", [t, JSON.stringify(PROPOSTA)]);

    await como(a, EQUIPE);
    await como(b, EQUIPE);
    const pidB = await pidDe(b);
    expect(await val(a, "public.aplicar_importacao($1, $2::jsonb)", [imps[0], JSON.stringify(ITENS)])).toMatchObject({ ok: true });
    const segunda = val(b, "public.aplicar_importacao($1, $2::jsonb)", [imps[0], JSON.stringify(ITENS)]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toEqual({ ok: false, erro: "importacao_situacao" });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from area where entidade_id = $1 and sigla = 'GEADM'", [ent])).rows[0].n).toBe(1);
    expect((await adm.query("select count(*)::int as n from cargo where entidade_id = $1", [ent])).rows[0].n).toBe(1);
  });

  it("duas leituras disputando a última cota do dia: só uma consome", async () => {
    const { ent, imps } = await base("CIMB");
    await adm.query("update plataforma_config set ia_leituras_dia = 1, ia_teto_mensal_usd = 1000");
    await como(a, EQUIPE);
    await como(b, EQUIPE);
    const pidB = await pidDe(b);
    expect(await val(a, "public.iniciar_leitura($1)", [imps[0]])).toMatchObject({ ok: true });
    const segunda = val(b, "public.iniciar_leitura($1)", [imps[1]]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toEqual({ ok: false, erro: "importacao_cota_diaria" });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from importacao_tentativa where entidade_id = $1", [ent])).rows[0].n).toBe(1);
  });

  it("duas leituras da mesma importação ao mesmo tempo: só uma vira tentativa", async () => {
    const { ent, imps } = await base("CIMC");
    await como(a, EQUIPE);
    await como(b, EQUIPE);
    const pidB = await pidDe(b);
    expect(await val(a, "public.iniciar_leitura($1)", [imps[0]])).toMatchObject({ ok: true });
    const segunda = val(b, "public.iniciar_leitura($1)", [imps[0]]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toEqual({ ok: false, erro: "importacao_lendo" });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from importacao_tentativa where entidade_id = $1", [ent])).rows[0].n).toBe(1);
  });
});
