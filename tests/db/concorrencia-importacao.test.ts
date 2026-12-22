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
const OUTRA_EQUIPE = "5f000000-0000-4000-8000-000000000002";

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
  await adm.query("update equipe_liame set ativo = true where user_id = $1", [EQUIPE]);
  await adm.query("delete from equipe_liame where user_id = $1", [OUTRA_EQUIPE]);
  await adm.query("delete from auth.users where id = $1", [OUTRA_EQUIPE]);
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
async function base(sigla: string, paginas = 60) {
  await como(a, EQUIPE);
  const ent = (await val(a, "public.criar_entidade($1, 'Concorrência de importação (fictícia)', null)", [sigla])).id as string;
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
  const imps: string[] = [];
  for (let n = 1; n <= 2; n++) {
    const sha = n.toString(16).padStart(64, "0");
    await como(a, EQUIPE);
    const id = (await val(a, "public.criar_importacao($1, null, false)", [ent])).id as string;
    const arq = await val(a, "public.adicionar_arquivo($1, 'organograma', 'o.pdf', 'application/pdf', 100, $2)", [id, sha]);
    await a.query("commit");
    // No Supabase (CI), o objeto precisa estar no armazenamento (o teste faz o papel do navegador).
    if ((await adm.query("select to_regclass('storage.objects') is not null as tem")).rows[0].tem) {
      await adm.query("insert into storage.objects (bucket_id, name, metadata) values ('importacao', $1, '{\"size\": 100}')", [arq.caminho]);
    }
    // Verificação do servidor (B2). 60 páginas: reserva máxima de US$ 2,05 por leitura (I3).
    await adm.query("select public.registrar_verificacao($1, $2, $3, false, null)", [arq.id, sha, paginas]);
    await como(a, EQUIPE);
    expect(await val(a, "public.confirmar_envio($1)", [id])).toMatchObject({ ok: true });
    await a.query("commit");
    imps.push(id);
  }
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

  it("I3: duas importações disputando o restante do teto mensal: só a que cabe reserva", async () => {
    const { ent, imps } = await base("CIMD");
    // Restante do mês: exatamente uma reserva de 2,05 (isola o que outros testes deixaram no mês).
    const gasto = Number((await adm.query(
      `select coalesce(sum(coalesce(custo_usd, reserva_usd)), 0) as g from importacao_tentativa
        where iniciada_em >= date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
          and (custo_usd is not null or situacao = 'lendo' or custo_incerto)`)).rows[0].g);
    await adm.query("update plataforma_config set ia_leituras_dia = 100, ia_teto_mensal_usd = $1", [gasto + 2.05]);
    await como(a, EQUIPE);
    await como(b, EQUIPE);
    const pidB = await pidDe(b);
    expect(await val(a, "public.iniciar_leitura($1)", [imps[0]])).toMatchObject({ ok: true, reserva_usd: 2.05 });
    const segunda = val(b, "public.iniciar_leitura($1)", [imps[1]]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toEqual({ ok: false, erro: "importacao_teto_mensal" });
    await b.query("commit");
    expect((await adm.query("select count(*)::int as n from importacao_tentativa where entidade_id = $1", [ent])).rows[0].n).toBe(1);
  });

  /** Segunda conta fictícia da equipe (a última conta ativa não pode sair). */
  async function outraEquipe() {
    await adm.query("insert into auth.users (id, email) values ($1, 'outra-equipe-concorrencia@liame.test')", [OUTRA_EQUIPE]);
    await adm.query("insert into equipe_liame (user_id, nome) values ($1, 'Outra conta (fictícia)')", [OUTRA_EQUIPE]);
  }

  /** Proposta gravada como a Edge Function faria, pronta para aplicar. */
  async function comProposta(imp: string) {
    await como(a, EQUIPE);
    const t = (await val(a, "public.iniciar_leitura($1)", [imp])).tentativa as string;
    await a.query("commit");
    await adm.query("select public.registrar_resultado_leitura($1, $2::jsonb, null, 'x', 1, 1, 0.01, false)", [t, JSON.stringify(PROPOSTA)]);
  }

  it("I4: suspensão gravada enquanto a aplicação espera a trava: aplicação recusada, nada gravado", async () => {
    const { ent, imps } = await base("CIME", 1);
    await comProposta(imps[0]!);
    // Entidade já ativa (a ativação completa é coberta nos testes da implantação).
    await adm.query("begin");
    await adm.query("set local session_replication_role = replica");
    await adm.query("update entidade set situacao = 'ativa' where id = $1", [ent]);
    await adm.query("commit");
    await outraEquipe();
    // B suspende (pega a trava da estrutura e grava a entidade) e ainda não confirmou.
    await como(b, OUTRA_EQUIPE);
    expect(await val(b, "public.mudar_situacao_entidade($1, 'suspensa', 'Teste de concorrência (fictício)')", [ent])).toMatchObject({ ok: true });
    // A já passou pela conferência de antes das travas (entidade ainda ativa para ela) e espera.
    await como(a, EQUIPE);
    const pidA = await pidDe(a);
    const aplicacao = val(a, "public.aplicar_importacao($1, $2::jsonb)", [imps[0], JSON.stringify(ITENS)]);
    expect(await bloqueada(pidA)).toBe(true);
    await b.query("commit");
    expect(await aplicacao).toEqual({ ok: false, erro: "importacao_entidade_suspensa" });
    await a.query("commit");
    expect((await adm.query("select count(*)::int as n from area where entidade_id = $1 and sigla = 'GEADM'", [ent])).rows[0].n).toBe(0);
    expect((await adm.query("select situacao from importacao where id = $1", [imps[0]])).rows[0].situacao).toBe("proposta");
  });

  it("I4: permissão retirada enquanto a aplicação espera a trava: aplicação recusada, nada gravado", async () => {
    const { ent, imps } = await base("CIMF", 1);
    await comProposta(imps[0]!);
    await outraEquipe();
    // B segura a trava da estrutura (como qualquer mudança de estrutura) e desativa a conta de A.
    await b.query("begin");
    await b.query("select pg_advisory_xact_lock(hashtextextended('liame:estrutura:' || $1::text, 0))", [ent]);
    await b.query("update equipe_liame set ativo = false where user_id = $1", [EQUIPE]);
    await como(a, EQUIPE);
    const pidA = await pidDe(a);
    const aplicacao = val(a, "public.aplicar_importacao($1, $2::jsonb)", [imps[0], JSON.stringify(ITENS)]);
    expect(await bloqueada(pidA)).toBe(true);
    await b.query("commit");
    expect(await aplicacao).toEqual({ ok: false, erro: "sem_permissao" });
    await a.query("commit");
    expect((await adm.query("select count(*)::int as n from area where entidade_id = $1 and sigla = 'GEADM'", [ent])).rows[0].n).toBe(0);
  });

  it("S1 da reauditoria: duas aberturas simultâneas do mesmo documento geram um registro só", async () => {
    const { imps } = await base("CIMG", 1);
    const arq = (await adm.query("select id from importacao_arquivo where importacao_id = $1", [imps[0]])).rows[0].id as string;
    await como(a, EQUIPE);
    await como(b, EQUIPE);
    const pidB = await pidDe(b);
    expect(await val(a, "public.registrar_acesso_arquivo($1)", [arq])).toMatchObject({ ok: true });
    const segunda = val(b, "public.registrar_acesso_arquivo($1)", [arq]);
    expect(await bloqueada(pidB)).toBe(true);
    await a.query("commit");
    expect(await segunda).toMatchObject({ ok: true });
    await b.query("commit");
    const n = (await adm.query("select count(*)::int as n from registro_administrativo where operacao = 'importacao.ver_documento' and alvo_id = $1", [arq])).rows[0].n;
    expect(n).toBe(1);
  });
});
