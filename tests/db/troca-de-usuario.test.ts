import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { conectar, ID } from "./helpers";

// Troca de usuário na homologação (plano v4, docs/PLANO-troca-de-usuario.md). Contas e sessões
// fictícias. As sessões do Supabase são simuladas (linhas em auth.sessions criadas na transação
// do teste); o bloco final usa a API de verdade (PostgREST, Auth, Storage e a Edge Function) para
// provar a checagem antes de toda requisição (pgrst.db_pre_request) e a revogação.

const EQUIPE = "50000000-0000-4000-8000-000000000009"; // implantacao@liame.test (seed)
const CARLOS = ID.usuario.carlos; // HMTJ
const JULIANA = ID.usuario.juliana; // HMTJ
const HMTJ = ID.entidade.HMTJ;
const FAUR = ID.entidade.FAUR;

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

type Token = { sub?: string | null; sessao?: string | null; aal?: "aal1" | "aal2" };

// Regra (d): sessão comum só vale se existir no Auth. Cada sessão simulada é criada em auth.sessions
// na primeira vez que aparece (dentro da transação do teste); uma vez apagada, não volta.
const vistas = new Set<string>();

/** Transação desfeita no fim. Começa como dono, com a troca ligada. */
async function cenario(fn: () => Promise<void>) {
  await c.query("begin");
  emTransacao = true;
  try {
    await c.query("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true')");
    await fn();
  } finally {
    emTransacao = false;
    await c.query("rollback");
  }
}

/** Roda `sql` com o token informado (papel authenticated) num ponto de salvamento; volta ao dono. */
async function com<T = Record<string, unknown>>(t: Token, sql: string, params: unknown[] = []): Promise<T[]> {
  await c.query("savepoint s");
  try {
    // Cada requisição da API é uma transação: a sessão de teste da anterior não vale para esta.
    await c.query("select set_config('liame.sessao_teste', '', true)");
    if (t.sub && t.sessao && !vistas.has(t.sessao)) {
      vistas.add(t.sessao);
      await c.query("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()) on conflict (id) do nothing", [t.sessao, t.sub]);
    }
    if (t.sub) {
      await c.query("set local role authenticated");
      const claims: Record<string, string> = { sub: t.sub, role: "authenticated", aal: t.aal ?? "aal1" };
      if (t.sessao) claims.session_id = t.sessao;
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    } else {
      await c.query("set local role service_role");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    }
    const r = await c.query(sql, params);
    await c.query("reset role");
    await c.query("release savepoint s");
    return r.rows as T[];
  } catch (erro) {
    await c.query("rollback to savepoint s");
    throw erro;
  } finally {
    await c.query("reset role");
    await c.query("select set_config('request.jwt.claims', '', true)");
  }
}
let emTransacao = false;
async function dono(sql: string, params: unknown[] = []) {
  if (!emTransacao) return (await c.query(sql, params)).rows;
  await c.query("savepoint d");
  try {
    const r = await c.query(sql, params);
    await c.query("release savepoint d");
    return r.rows;
  } catch (erro) {
    await c.query("rollback to savepoint d");
    throw erro;
  }
}
const servico = (sql: string, params: unknown[] = []) => com({}, sql, params);
const equipe = (sessao: string) => ({ sub: EQUIPE, sessao, aal: "aal2" as const });

/** Checagem central como a API faz antes de cada requisição; devolve a sessão de teste da requisição. */
async function passa(t: Token): Promise<string> {
  const [r] = await com<{ s: string }>(t, "select gancho.antes_da_requisicao(), current_setting('liame.sessao_teste', true) as s");
  return r!.s;
}
const recusada = (t: Token) => expect(passa(t)).rejects.toMatchObject({ hint: "sessao_teste_encerrada" });

async function marcar(conta: string, entidade: string = HMTJ) {
  await com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, true)", [conta, entidade]);
}

/** Começa (equipe → conta) ou troca (conta atual → outra) como a Edge Function faz. */
/** Sessão de origem real no Auth (troca_conferir exige que exista e seja de quem pede). */
async function origem(user: string = EQUIPE) {
  const id = randomUUID();
  vistas.add(id);
  await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())", [id, user]);
  return id;
}

async function trocar(solicitante: string, sessao: string, aal: string, conta: string) {
  if (!vistas.has(sessao)) {
    vistas.add(sessao);
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()) on conflict (id) do nothing", [sessao, solicitante]);
  }
  const nova = randomUUID();
  // A sessão nova existe no Auth (a Edge Function a cria antes de registrar).
  vistas.add(nova);
  await dono("insert into auth.sessions (id, user_id) values ($1, $2)", [nova, conta]);
  const [r] = await servico("select public.troca_registrar($1, $2, $3, $4, $5) as r", [solicitante, sessao, aal, conta, nova]);
  return { nova, ...(r!.r as { sessao_teste: string; vence_em: string; anterior: string }) };
}

/** Segunda pessoa da equipe (fictícia, criada só na transação do teste). */
async function outraEquipe() {
  const outra = randomUUID();
  await dono("insert into auth.users (id, email, aud, role) values ($1, 'outra.equipe@liame.test', 'authenticated', 'authenticated')", [outra]);
  await dono("insert into public.equipe_liame (user_id, nome, ativo) values ($1, 'Outra Pessoa (fictícia)', true)", [outra]);
  return outra;
}

describe("contas de teste", () => {
  it("só a equipe com segundo fator marca; conta exclusiva de uma entidade; recurso desligado recusa", async () => {
    await cenario(async () => {
      await expect(com({ sub: EQUIPE, sessao: randomUUID(), aal: "aal1" }, "select public.marcar_conta_de_teste($1, $2, true)", [CARLOS, HMTJ]))
        .rejects.toMatchObject({ hint: "sem_permissao" });
      await expect(com({ sub: ID.usuario.marta }, "select public.marcar_conta_de_teste($1, $2, true)", [CARLOS, HMTJ]))
        .rejects.toMatchObject({ hint: "sem_permissao" });
      // Conta da equipe (e-mail @liame.test, não .liame.test) não é conta de teste.
      await expect(com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, true)", [ID.usuario.bianca, HMTJ]))
        .rejects.toMatchObject({ hint: "conta_nao_ficticia" });
      await marcar(CARLOS);
      expect(await dono("select entidade_id from privado.conta_ficticia where user_id = $1", [CARLOS])).toEqual([{ entidade_id: HMTJ }]);
      // Conta fictícia não ganha perfil em outra entidade.
      await expect(dono(
        "insert into public.perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Carlos (fictício)')",
        [CARLOS, FAUR],
      )).rejects.toMatchObject({ hint: "conta_ficticia_exclusiva" });
      // Conta com perfil em outra entidade não é marcada.
      await dono("insert into public.perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Juliana (fictícia)')", [JULIANA, FAUR]);
      await expect(marcar(JULIANA)).rejects.toMatchObject({ hint: "conta_ficticia_exclusiva" });
      expect(await dono("select operacao from public.registro_administrativo where alvo_id = $1 order by id desc limit 1", [CARLOS]))
        .toEqual([{ operacao: "marcar_conta_de_teste" }]);
      await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
      await expect(marcar(ID.usuario.roberto)).rejects.toMatchObject({ hint: "troca_desligada" });
    });
  });
});

describe("origem da sessão (checagem central)", () => {
  it("conta fictícia com sessão não registrada é recusada; contas comuns seguem", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      await recusada({ sub: CARLOS, sessao: randomUUID() });
      expect(await passa({ sub: JULIANA, sessao: randomUUID() })).toBe("");
      expect(await passa({ sub: null })).toBe("");
    });
  });

  it("organograma: a equipe vê as contas de teste marcadas na caixa em que estão; mais ninguém", async () => {
    await cenario(async () => {
      const ler = (t: Token) => com<{ user_id: string; nome: string; area_id: string }>(t, "select * from public.contas_de_teste_nas_caixas($1)", [HMTJ]);
      expect(await ler(equipe(randomUUID()))).toEqual([]);
      await marcar(CARLOS);
      const linhas = await ler(equipe(randomUUID()));
      expect(linhas.map((l) => l.user_id)).toContain(CARLOS);
      expect(linhas.every((l) => l.area_id)).toBe(true);
      const [areaCarlos] = await dono("select area_id from public.perfil where user_id = $1 and entidade_id = $2 and ativo and area_id is not null order by criado_em limit 1", [CARLOS, HMTJ]);
      expect(linhas.find((l) => l.user_id === CARLOS)?.area_id).toBe(areaCarlos.area_id);
      // Sem segundo fator, ou fora da equipe: nada.
      expect(await ler({ sub: EQUIPE, sessao: randomUUID(), aal: "aal1" })).toEqual([]);
      expect(await ler({ sub: CARLOS, sessao: randomUUID(), aal: "aal1" })).toEqual([]);
    });
  });

  it("começar: sessão da equipe recusada para sempre; a assumida passa; registro com a equipe como autora", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const se = randomUUID();
      const t = await trocar(EQUIPE, se, "aal2", CARLOS);
      expect(t.anterior).toBe(se);
      expect(await passa({ sub: CARLOS, sessao: t.nova })).toBe(t.sessao_teste);
      await recusada(equipe(se));
      // Novo login da equipe (outra sessão) segue normal.
      expect(await passa(equipe(randomUUID()))).toBe("");
      const [st] = await dono("select vence_em - iniciada_em = interval '8 hours' as oito, equipe_user_id from privado.sessao_teste where id = $1", [t.sessao_teste]);
      expect(st).toEqual({ oito: true, equipe_user_id: EQUIPE });
      expect(await dono(
        "select autor, autor_tipo, operacao from public.registro_administrativo where alvo_id = $1 and operacao = 'entrar_como_conta_de_teste'",
        [CARLOS],
      )).toEqual([{ autor: EQUIPE, autor_tipo: "equipe", operacao: "entrar_como_conta_de_teste" }]);
      // A sessão da equipe guardada continua recusada mesmo depois do fim do teste.
      await servico("select public.troca_encerrar($1, $2, 'voltou')", [CARLOS, t.nova]);
      await recusada(equipe(se));
      await recusada({ sub: CARLOS, sessao: t.nova });
    });
  });

  it("começar exige equipe ativa com segundo fator; sem recurso, recusa", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      await expect(trocar(EQUIPE, randomUUID(), "aal1", CARLOS)).rejects.toMatchObject({ hint: "sem_permissao" });
      await expect(trocar(ID.usuario.marta, randomUUID(), "aal2", CARLOS)).rejects.toMatchObject({ hint: "sem_permissao" });
      await expect(trocar(EQUIPE, randomUUID(), "aal2", ID.usuario.roberto)).rejects.toMatchObject({ hint: "conta_indisponivel" });
      await dono("update privado.configuracao set valor = 'false' where chave = 'troca_de_usuario'");
      await expect(trocar(EQUIPE, randomUUID(), "aal2", CARLOS)).rejects.toMatchObject({ hint: "troca_desligada" });
      // Pela requisição ninguém chama as operações da Edge Function.
      await expect(com(equipe(randomUUID()), "select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, randomUUID(), CARLOS, randomUUID()]))
        .rejects.toMatchObject({ code: "42501" });
    });
  });

  it("trocar: a sessão anterior para na hora; o prazo não se renova; a outra conta é da mesma entidade", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      await marcar(JULIANA);
      await marcar(ID.usuario.helena, FAUR);
      const t1 = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      const [antes] = await dono("select vence_em from privado.sessao_teste where id = $1", [t1.sessao_teste]);
      const t2 = await trocar(CARLOS, t1.nova, "aal1", JULIANA);
      expect(t2.sessao_teste).toBe(t1.sessao_teste);
      expect(await passa({ sub: JULIANA, sessao: t2.nova })).toBe(t1.sessao_teste);
      await recusada({ sub: CARLOS, sessao: t1.nova });
      // A sessão anterior não troca de novo.
      await expect(trocar(CARLOS, t1.nova, "aal1", JULIANA)).rejects.toMatchObject({ hint: "sessao_teste_encerrada" });
      // Conta de outra entidade não entra na mesma sessão de teste.
      await expect(trocar(JULIANA, t2.nova, "aal1", ID.usuario.helena)).rejects.toMatchObject({ hint: "conta_indisponivel" });
      const [depois] = await dono("select vence_em from privado.sessao_teste where id = $1", [t1.sessao_teste]);
      expect(depois!.vence_em).toEqual(antes!.vence_em);
      await expect(dono("update privado.sessao_teste set vence_em = vence_em + interval '1 hour' where id = $1", [t1.sessao_teste]))
        .rejects.toMatchObject({ hint: "imutavel" });
      await expect(dono("delete from privado.sessao_teste_conta where auth_session_id = $1", [t1.nova]))
        .rejects.toMatchObject({ hint: "imutavel" });
    });
  });

  it("conta desmarcada durante o teste: a sessão assumida segue recusada (não vira comum)", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      await com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, false)", [CARLOS, HMTJ]);
      expect(await dono("select count(*)::int as n from privado.conta_ficticia where user_id = $1", [CARLOS])).toEqual([{ n: 0 }]);
      await recusada({ sub: CARLOS, sessao: t.nova });
      expect(await dono("select motivo_encerramento from privado.sessao_teste where id = $1", [t.sessao_teste]))
        .toEqual([{ motivo_encerramento: "conta_desmarcada" }]);
      // Um login comum novo da pessoa (fora da troca) volta a ser sessão comum.
      expect(await passa({ sub: CARLOS, sessao: randomUUID() })).toBe("");
    });
  });

  it.each([
    ["entidade suspensa", "suspender", [], "entidade_suspensa"],
    ["equipe desativada", "desativar", [], "equipe_desativada"],
    ["recurso desligado", "delete from privado.configuracao where chave = 'troca_de_usuario'", [], "recurso_desligado"],
  ])("%s encerra o teste e recusa a sessão", async (_nome, sql, params, motivo) => {
    await cenario(async () => {
      await marcar(CARLOS);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      if (sql === "suspender") {
        await com(equipe(randomUUID()), "select public.mudar_situacao_entidade($1, 'suspensa', 'Suspensão fictícia para o teste')", [HMTJ]);
      } else if (sql === "desativar") {
        // Outra pessoa ativa na equipe (a última não pode ser desativada).
        const outra = await outraEquipe();
        await dono("update public.equipe_liame set ativo = false where user_id = $1", [EQUIPE]);
        expect(outra).toBeTruthy();
      } else {
        await dono(sql as string, params as unknown[]);
      }
      await recusada({ sub: CARLOS, sessao: t.nova });
      expect(await dono("select motivo_encerramento from privado.sessao_teste where id = $1", [t.sessao_teste]))
        .toEqual([{ motivo_encerramento: motivo }]);
    });
  });

  it("depois de 8 horas a sessão é recusada", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const st = randomUUID();
      const sessao = randomUUID();
      await dono(
        `insert into privado.sessao_teste (id, equipe_user_id, entidade_id, iniciada_em, vence_em, sessao_equipe, sessao_atual)
         values ($1, $2, $3, now() - interval '9 hours', now() - interval '1 hour', $4, $5)`,
        [st, EQUIPE, HMTJ, randomUUID(), sessao],
      );
      await dono("insert into privado.sessao_teste_conta (sessao_teste_id, user_id, auth_session_id) values ($1, $2, $3)", [st, CARLOS, sessao]);
      await recusada({ sub: CARLOS, sessao });
      // A limpeza (dentro da troca) fecha o teste vencido e apaga a sessão no Auth: a troca a partir
      // dela é recusada por falta da sessão de origem.
      await expect(trocar(CARLOS, sessao, "aal1", CARLOS)).rejects.toMatchObject({ hint: "sem_sessao" });
    });
  });

  it("segunda barreira: funções de acesso negam a sessão recusada", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const se = randomUUID();
      const t = await trocar(EQUIPE, se, "aal2", CARLOS);
      const [ok] = await com({ sub: CARLOS, sessao: t.nova }, "select privado.sessao_permitida() as p, (select count(*)::int from public.processo) as n");
      expect(ok).toMatchObject({ p: true });
      expect(ok!.n).toBeGreaterThan(0);
      await trocar(CARLOS, t.nova, "aal1", CARLOS);
      const [nao] = await com({ sub: CARLOS, sessao: t.nova }, "select privado.sessao_permitida() as p, (select count(*)::int from public.processo) as n");
      expect(nao).toEqual({ p: false, n: 0 });
      const [eq] = await com(equipe(se), "select privado.e_equipe_liame() as e");
      expect(eq).toEqual({ e: false });
    });
  });
});

describe("duas pessoas da equipe na mesma conta fictícia", () => {
  it("cada uma tem sua sessão; uma volta para si e a outra continua; a limpeza apaga só as dela", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const se1 = randomUUID();
      const t1 = await trocar(EQUIPE, se1, "aal2", CARLOS);
      const outra = await outraEquipe();
      const t2 = await trocar(outra, randomUUID(), "aal2", CARLOS);
      expect(t2.sessao_teste).not.toBe(t1.sessao_teste);
      // Uma sessão comum da conta (fictícia) para provar que a limpeza é individual.
      const comum = randomUUID();
      await dono("insert into auth.sessions (id, user_id) values ($1, $2)", [comum, CARLOS]);

      const [r] = await servico("select public.troca_encerrar($1, $2, 'voltou') as s", [CARLOS, t1.nova]);
      const enc = r!.s as { estado: string; sessoes: string[] };
      expect(enc.estado).toBe("encerrada");
      expect(new Set(enc.sessoes)).toEqual(new Set([t1.nova, se1]));
      await recusada({ sub: CARLOS, sessao: t1.nova });
      expect(await passa({ sub: CARLOS, sessao: t2.nova })).toBe(t2.sessao_teste);
      // O encerramento já apagou no Auth as sessões daquele teste; a outra pessoa e a sessão comum seguem.
      expect((await dono("select id from auth.sessions where id = any($1::uuid[])", [[t1.nova, t2.nova, comum]])).map((x) => x.id).sort())
        .toEqual([t2.nova, comum].sort());
      // A limpeza pela Edge Function não alcança sessão que não nasceu de troca.
      const [n] = await servico("select public.troca_apagar_sessoes($1::uuid[]) as n", [[comum]]);
      expect(n).toEqual({ n: 0 });
    });
  });
});

describe("auditoria das ações", () => {
  it("gatilho genérico em todas as tabelas de public", async () => {
    const faltando = await dono(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'acao_teste')`);
    expect(faltando).toEqual([]);
  });

  it("escrita numa sessão de teste fica ligada à pessoa real; chave composta vira a/b", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      await dono("select set_config('liame.sessao_teste', $1, true)", [t.sessao_teste]);
      await dono("insert into public.feriado (entidade_id, data, descricao) values ($1, '2031-01-02', 'Feriado fictício')", [HMTJ]);
      // Marcador criado pelo próprio teste (S1): a chave composta sempre é exercitada.
      const [m] = await dono(
        "insert into public.marcador (entidade_id, area_id, nome, cor) values ($1, $2, 'Marcador fictício do teste', (enum_range(null::public.cor_marcador))[1]) returning id",
        [HMTJ, ID.area.HEAL_GEMOD],
      );
      await dono("insert into public.processo_marcador (entidade_id, processo_id, area_id, marcador_id) values ($1, $2, $3, $4)", [HMTJ, ID.processo.METAS, ID.area.HEAL_GEMOD, m!.id]);
      await dono("select set_config('liame.sessao_teste', '', true)");
      await dono("insert into public.feriado (entidade_id, data, descricao) values ($1, '2031-01-03', 'Fora do teste (fictício)')", [HMTJ]);
      const acoes = await dono(
        `select a.tabela, a.operacao, a.linha_id, s.equipe_user_id from privado.acao_teste a
           join privado.sessao_teste s on s.id = a.sessao_teste_id where a.sessao_teste_id = $1 order by a.id`,
        [t.sessao_teste],
      );
      expect(acoes[0]).toMatchObject({ tabela: "feriado", operacao: "insert", equipe_user_id: EQUIPE });
      expect(acoes.find((a) => a.tabela === "processo_marcador")?.linha_id).toBe(`${ID.processo.METAS}/${m!.id}`);
      expect(acoes.filter((a) => a.tabela === "feriado")).toHaveLength(1);
    });
  });
});

describe("inventário fora da API de dados", () => {
  it("checagem central configurada e política restritiva no Storage", async () => {
    const [cfg] = await dono(`
      select exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
                      where r.rolname = 'authenticator'
                        and 'pgrst.db_pre_request=gancho.antes_da_requisicao' = any (s.setconfig)) as ok`);
    expect(cfg).toEqual({ ok: true });
    const pol = await dono("select permissive, qual from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'sessao_de_teste'");
    expect(pol).toHaveLength(1);
    expect(pol[0]).toMatchObject({ permissive: "RESTRICTIVE" });
    expect(String(pol[0]!.qual)).toContain("sessao_permitida");
  });
});

describe("telas", () => {
  it("lista de contas: equipe vê todas; na sessão de teste, só a entidade; desligado = nulo", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      await marcar(JULIANA);
      await marcar(ID.usuario.helena, FAUR);
      const [todas] = await com(equipe(randomUUID()), "select public.troca_contas() as l");
      expect((todas!.l as { entidade: string }[]).map((x) => x.entidade).sort()).toEqual(["FAUR", "HMTJ", "HMTJ"]);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      const [r] = await com({ sub: CARLOS, sessao: t.nova }, "select gancho.antes_da_requisicao(), public.troca_contas() as l, public.minha_sessao_teste() as m");
      const lista = r!.l as { user_id: string; atual: boolean; entidade: string }[];
      expect(lista.every((x) => x.entidade === "HMTJ")).toBe(true);
      // A usada por último vem primeiro.
      expect(lista[0]).toMatchObject({ user_id: CARLOS, atual: true });
      expect(r!.m).toMatchObject({ entidade: "HMTJ", equipe: "implantacao" });
      const [comum] = await com({ sub: ID.usuario.marta }, "select public.troca_contas() as l, public.minha_sessao_teste() as m");
      expect(comum).toEqual({ l: null, m: null });
    });
  });
});

describe("revogação e recuperação (auditoria do PR #21)", () => {
  it("B1: sessão assumida que saiu do Auth é recusada na hora; a limpeza fecha o teste como sessão revogada", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      expect(await passa({ sub: CARLOS, sessao: t.nova })).toBe(t.sessao_teste);
      // Saída local (o Auth apaga a sessão) com o encerramento do teste falhando: o token já não vale.
      await dono("delete from auth.sessions where id = $1", [t.nova]);
      await recusada({ sub: CARLOS, sessao: t.nova });
      const [nao] = await com({ sub: CARLOS, sessao: t.nova }, "select privado.sessao_permitida() as p");
      expect(nao).toEqual({ p: false });
      await dono("select privado.limpar_sessoes_teste()");
      expect(await dono("select motivo_encerramento from privado.sessao_teste where id = $1", [t.sessao_teste]))
        .toEqual([{ motivo_encerramento: "sessao_revogada" }]);
    });
  });

  it("B1: encerrar é idempotente e diz o que aconteceu", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      await marcar(JULIANA);
      const se = randomUUID();
      const t1 = await trocar(EQUIPE, se, "aal2", CARLOS);
      const t2 = await trocar(CARLOS, t1.nova, "aal1", JULIANA);
      const enc = async (conta: string, sessao: string) =>
        (await servico("select public.troca_encerrar($1, $2, 'voltou') as r", [conta, sessao]))[0]!.r as { estado: string; sessoes: string[] };
      expect(await enc(CARLOS, t1.nova)).toEqual({ estado: "nao_atual", sessoes: [t1.nova] });
      expect(await enc(ID.usuario.marta, randomUUID())).toEqual({ estado: "nao_e_teste", sessoes: [] });
      const primeira = await enc(JULIANA, t2.nova);
      expect(primeira.estado).toBe("encerrada");
      expect(new Set(primeira.sessoes)).toEqual(new Set([t1.nova, t2.nova, se]));
      expect((await enc(JULIANA, t2.nova)).estado).toBe("ja_encerrada");
      expect(await dono("select count(*)::int as n from public.registro_administrativo where operacao = 'encerrar_teste' and depois ->> 'sessao_teste' = $1", [t1.sessao_teste]))
        .toEqual([{ n: 1 }]);
    });
  });

  it("I1: descartar apaga só a sessão nova sem vínculo, da conta informada", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const solta = randomUUID();
      const outraConta = randomUUID();
      await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()), ($3, $4, now())", [solta, CARLOS, outraConta, JULIANA]);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      const descartar = async (conta: string, sessao: string) =>
        (await servico("select public.troca_descartar_sessao($1, $2) as ok", [conta, sessao]))[0]!.ok;
      expect(await descartar(CARLOS, outraConta)).toBe(false); // de outra conta: fica
      expect(await descartar(CARLOS, t.nova)).toBe(false); // já registrada: fica
      expect(await descartar(CARLOS, solta)).toBe(true);
      expect(await dono("select id from auth.sessions where id = any($1::uuid[]) order by id", [[solta, outraConta, t.nova]]))
        .toHaveLength(2);
      await expect(com(equipe(randomUUID()), "select public.troca_descartar_sessao($1, $2)", [CARLOS, t.nova])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("I1: encerramento automático e vencimento apagam no Auth as sessões do teste", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      await marcar(JULIANA);
      const se1 = randomUUID();
      await dono("insert into auth.sessions (id, user_id) values ($1, $2)", [se1, EQUIPE]);
      const t1 = await trocar(EQUIPE, se1, "aal2", CARLOS);
      await com(equipe(randomUUID()), "select public.mudar_situacao_entidade($1, 'suspensa', 'Suspensão fictícia para o teste')", [HMTJ]);
      expect(await dono("select count(*)::int as n from auth.sessions where id = any($1::uuid[])", [[t1.nova, se1]])).toEqual([{ n: 0 }]);
    });
    await cenario(async () => {
      await marcar(CARLOS);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", CARLOS);
      // Vence (relógio simulado: o teste começou há 9 horas).
      await dono("alter table privado.sessao_teste disable trigger protege");
      await dono("update privado.sessao_teste set iniciada_em = iniciada_em - interval '9 hours', vence_em = vence_em - interval '9 hours' where id = $1", [t.sessao_teste]);
      await dono("alter table privado.sessao_teste enable trigger protege");
      await recusada({ sub: CARLOS, sessao: t.nova });
      await dono("select privado.limpar_sessoes_teste()");
      expect(await dono("select motivo_encerramento from privado.sessao_teste where id = $1", [t.sessao_teste])).toEqual([{ motivo_encerramento: "venceu" }]);
      expect(await dono("select count(*)::int as n from auth.sessions where id = $1", [t.nova])).toEqual([{ n: 0 }]);
    });
  });

  it("I3: marcar e desmarcar apagam toda sessão anterior da conta (a aberta com senha não vira comum)", async () => {
    await cenario(async () => {
      const antes = randomUUID();
      await dono("insert into auth.sessions (id, user_id) values ($1, $2)", [antes, CARLOS]);
      await marcar(CARLOS);
      expect(await dono("select count(*)::int as n from auth.sessions where user_id = $1", [CARLOS])).toEqual([{ n: 0 }]);
      const comSenha = randomUUID();
      await dono("insert into auth.sessions (id, user_id) values ($1, $2)", [comSenha, CARLOS]);
      await recusada({ sub: CARLOS, sessao: comSenha });
      await com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, false)", [CARLOS, HMTJ]);
      expect(await dono("select count(*)::int as n from auth.sessions where user_id = $1", [CARLOS])).toEqual([{ n: 0 }]);
    });
  });

  it("regra (d) e B1 da reauditoria: sessão comum apagada no Auth não vale; marcar e desmarcar não a ressuscitam", async () => {
    await cenario(async () => {
      const comum = randomUUID();
      expect(await passa({ sub: CARLOS, sessao: comum })).toBe("");
      await dono("delete from auth.sessions where id = $1", [comum]);
      await expect(passa({ sub: CARLOS, sessao: comum })).rejects.toMatchObject({ hint: "sessao_encerrada" });
      const [nao] = await com({ sub: CARLOS, sessao: comum }, "select privado.sessao_permitida() as p");
      expect(nao).toEqual({ p: false });
      // Sessão aberta antes de marcar: marcar apaga; desmarcar não a traz de volta.
      const antiga = randomUUID();
      expect(await passa({ sub: JULIANA, sessao: antiga })).toBe("");
      await marcar(JULIANA);
      await recusada({ sub: JULIANA, sessao: antiga });
      await com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, false)", [JULIANA, HMTJ]);
      await expect(passa({ sub: JULIANA, sessao: antiga })).rejects.toMatchObject({ hint: "sessao_encerrada" });
      // A equipe que saiu localmente também não volta.
      const daEquipe = randomUUID();
      expect(await passa(equipe(daEquipe))).toBe("");
      await dono("delete from auth.sessions where id = $1", [daEquipe]);
      const [eq] = await com(equipe(daEquipe), "select privado.e_equipe_liame() as e");
      expect(eq).toEqual({ e: false });
    });
  });

  it("B2 da reauditoria: marcar e desmarcar são idempotentes e só alcançam aquela conta naquela entidade", async () => {
    await cenario(async () => {
      const marcarComo = async (conta: string, entidade: string, marcada: boolean) =>
        (await com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, $3) as mudou", [conta, entidade, marcada]))[0]!.mudou;
      const sessoesDe = async (conta: string) => (await dono("select count(*)::int as n from auth.sessions where user_id = $1", [conta]))[0]!.n;
      const registros = async (conta: string) =>
        (await dono("select count(*)::int as n from public.registro_administrativo where alvo_id = $1 and operacao like '%conta_de_teste'", [conta]))[0]!.n;
      const comum = randomUUID();
      const daHelena = randomUUID();
      await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()), ($3, $4, now())", [comum, ID.usuario.marta, daHelena, ID.usuario.helena]);
      // Conta comum sem marcação: nada muda, a sessão dela segue.
      expect(await marcarComo(ID.usuario.marta, HMTJ, false)).toBe(false);
      expect(await sessoesDe(ID.usuario.marta)).toBe(1);
      expect(await passa({ sub: ID.usuario.marta, sessao: comum })).toBe("");
      // Conta marcada em outra entidade: desmarcar pela HMTJ não toca nela.
      expect(await marcarComo(ID.usuario.helena, FAUR, true)).toBe(true);
      await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())", [daHelena, ID.usuario.helena]);
      expect(await marcarComo(ID.usuario.helena, HMTJ, false)).toBe(false);
      expect(await sessoesDe(ID.usuario.helena)).toBe(1);
      expect(await dono("select entidade_id from privado.conta_ficticia where user_id = $1", [ID.usuario.helena])).toEqual([{ entidade_id: FAUR }]);
      // Repetir a marcação: nada muda, nenhuma sessão apagada, nenhum registro novo.
      const antes = await registros(ID.usuario.helena);
      expect(await marcarComo(ID.usuario.helena, FAUR, true)).toBe(false);
      expect(await sessoesDe(ID.usuario.helena)).toBe(1);
      expect(await registros(ID.usuario.helena)).toBe(antes);
      // Marcar em outra entidade estando marcada: recusa.
      await expect(marcarComo(ID.usuario.helena, HMTJ, true)).rejects.toMatchObject({ hint: expect.stringMatching(/conta_nao_ficticia|conta_ficticia_exclusiva/) });
      // Desmarcar de fato apaga; repetir não faz nada.
      expect(await marcarComo(ID.usuario.helena, FAUR, false)).toBe(true);
      expect(await sessoesDe(ID.usuario.helena)).toBe(0);
      const depois = await registros(ID.usuario.helena);
      expect(await marcarComo(ID.usuario.helena, FAUR, false)).toBe(false);
      expect(await registros(ID.usuario.helena)).toBe(depois);
    });
  });

  it("S1 da 5ª auditoria: o resultado guardado vale só para a consulta; a seguinte recalcula", async () => {
    await cenario(async () => {
      const sessao = randomUUID();
      const permitida = async () => (await com({ sub: CARLOS, sessao }, "select privado.sessao_permitida() as p"))[0]!.p;
      expect(await permitida()).toBe(true);
      expect((await dono("select current_setting('liame.sessao_ok_valor', true) as v"))[0]!.v).toBe("t");
      await dono("delete from auth.sessions where id = $1", [sessao]);
      expect(await permitida()).toBe(false); // mesma transação, consulta seguinte: recalculou
      // Um valor gravado à mão com outra chave não vale.
      await dono("select set_config('liame.sessao_ok_valor', 't', true), set_config('liame.sessao_ok_chave', 'forjada', true)");
      expect(await permitida()).toBe(false);
    });
  });

  it("I1 da 3ª auditoria: parâmetros nulos são recusados e nada é apagado", async () => {
    await cenario(async () => {
      const sessao = randomUUID();
      await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())", [sessao, ID.usuario.marta]);
      const antes = (await dono("select count(*)::int as n from public.registro_administrativo"))[0]!.n;
      for (const [entidade, marcada] of [[null, false], [null, true], [HMTJ, null]] as const) {
        await expect(com(equipe(randomUUID()), "select public.marcar_conta_de_teste($1, $2, $3)", [ID.usuario.marta, entidade, marcada]))
          .rejects.toMatchObject({ hint: "pedido_invalido" });
      }
      expect(await dono("select count(*)::int as n from auth.sessions where id = $1", [sessao])).toEqual([{ n: 1 }]);
      expect(await passa({ sub: ID.usuario.marta, sessao })).toBe("");
      expect((await dono("select count(*)::int as n from public.registro_administrativo"))[0]!.n).toBe(antes);
    });
  });

  it("I2 da reauditoria: registrar recusa sessão nova que não é da conta de destino (ou não existe)", async () => {
    await cenario(async () => {
      await marcar(CARLOS);
      const deOutra = randomUUID();
      await dono("insert into auth.sessions (id, user_id) values ($1, $2)", [deOutra, JULIANA]);
      await expect(servico("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, await origem(), CARLOS, deOutra]))
        .rejects.toMatchObject({ hint: "sessao_invalida" });
      await expect(servico("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, await origem(), CARLOS, randomUUID()]))
        .rejects.toMatchObject({ hint: "sessao_invalida" });
      expect(await dono("select count(*)::int as n from privado.sessao_teste where equipe_user_id = $1", [EQUIPE])).toEqual([{ n: 0 }]);
    });
  });

  it("B3: sessão vigente fica presa à entidade e ao destino válido (perfil desativado no meio recusa)", async () => {
    await cenario(async () => {
      await marcar(JULIANA);
      const t = await trocar(EQUIPE, randomUUID(), "aal2", JULIANA);
      expect(await passa({ sub: JULIANA, sessao: t.nova })).toBe(t.sessao_teste);
      await dono("update public.perfil set ativo = false where user_id = $1", [JULIANA]);
      await recusada({ sub: JULIANA, sessao: t.nova });
    });
  });
});

describe("B3: marcar e cadastrar perfil em outra entidade ao mesmo tempo (duas conexões)", () => {
  const conta = randomUUID();
  const email = `concorrencia.${conta.slice(0, 8)}@hmtj.liame.test`;
  let a: Client;
  let b: Client;
  // S1 da reauditoria: só libera a primeira transação quando a segunda está de fato esperando a trava.
  async function esperandoTrava(cx: Client) {
    const [{ pid }] = (await cx.query("select pg_backend_pid() as pid")).rows as [{ pid: number }];
    return async () => {
      for (let i = 0; i < 100; i++) {
        const [r] = await dono("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
        if (r?.wait_event_type === "Lock") return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error("a segunda conexão não chegou a esperar a trava");
    };
  }

  beforeAll(async () => {
    a = await conectar();
    b = await conectar();
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into auth.users (id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')", [conta, email]);
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())", [sessaoEquipe, EQUIPE]);
    await dono("insert into public.perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Pessoa da concorrência (fictícia)')",
      [conta, HMTJ, ID.unidade.HEAL, ID.area.HEAL_GEMOD]);
  });
  afterAll(async () => {
    await a?.end();
    await b?.end();
    await dono("delete from privado.conta_ficticia where user_id = $1", [conta]);
    await dono("delete from public.perfil where user_id = $1", [conta]);
    await dono("delete from auth.users where id = $1", [conta]);
    await dono("delete from auth.sessions where id = $1", [sessaoEquipe]);
    await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
  });

  const sessaoEquipe = randomUUID();
  async function marcarEm(cx: Client) {
    await cx.query("begin");
    await cx.query("set local role authenticated");
    await cx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: EQUIPE, role: "authenticated", aal: "aal2", session_id: sessaoEquipe })]);
    await cx.query("select public.marcar_conta_de_teste($1, $2, true)", [conta, HMTJ]);
  }
  const perfilNaFaur = (cx: Client) =>
    cx.query("insert into public.perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Pessoa da concorrência (fictícia)')", [conta, FAUR]);

  it("marcar primeiro: o perfil na outra entidade espera e é recusado", async () => {
    await marcarEm(a);
    await b.query("begin");
    const aguardar = await esperandoTrava(b);
    const pendente = perfilNaFaur(b).then(() => "gravou", (e: { hint?: string }) => e.hint);
    await aguardar();
    await a.query("commit");
    expect(await pendente).toBe("conta_ficticia_exclusiva");
    await b.query("rollback");
    expect(await dono("select count(*)::int as n from public.perfil where user_id = $1 and entidade_id = $2", [conta, FAUR])).toEqual([{ n: 0 }]);
    await dono("delete from privado.conta_ficticia where user_id = $1", [conta]);
  });

  it("perfil primeiro: a marcação espera e é recusada", async () => {
    await b.query("begin");
    await perfilNaFaur(b);
    const aguardar = await esperandoTrava(a);
    const pendente = marcarEm(a).then(() => "marcou", (e: { hint?: string }) => e.hint);
    await aguardar();
    await b.query("commit");
    expect(await pendente).toBe("conta_ficticia_exclusiva");
    await a.query("rollback");
    expect(await dono("select count(*)::int as n from privado.conta_ficticia where user_id = $1", [conta])).toEqual([{ n: 0 }]);
  });
});

describe("B1 da 3ª auditoria: saída da equipe durante uma troca em andamento (duas conexões)", () => {
  let a: Client;
  let b: Client;
  async function esperandoTrava(cx: Client) {
    const [{ pid }] = (await cx.query("select pg_backend_pid() as pid")).rows as [{ pid: number }];
    return async () => {
      for (let i = 0; i < 100; i++) {
        const [r] = await dono("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
        if (r?.wait_event_type === "Lock") return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error("a segunda conexão não chegou a esperar a trava");
    };
  }
  async function sessoes(conta: string) {
    const origemDaEquipe = randomUUID();
    const nova = randomUUID();
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()), ($3, $4, now())", [origemDaEquipe, EQUIPE, nova, conta]);
    return { origemDaEquipe, nova };
  }
  const registrar = (cx: Client, o: string, nova: string) =>
    cx.query("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, o, CARLOS, nova]);
  const sair = (cx: Client, o: string) => cx.query("delete from auth.sessions where id = $1", [o]);

  beforeAll(async () => {
    a = await conectar();
    b = await conectar();
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values ($1, $2, $3) on conflict do nothing", [CARLOS, HMTJ, EQUIPE]);
  });
  afterAll(async () => {
    await a?.end();
    await b?.end();
    await dono("delete from auth.sessions where user_id = $1", [CARLOS]);
    await dono("delete from privado.conta_ficticia where user_id = $1", [CARLOS]);
    await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
  });

  it("a saída chega primeiro: a troca espera, é recusada e a sessão nova é descartada", async () => {
    const { origemDaEquipe, nova } = await sessoes(CARLOS);
    await a.query("begin");
    await sair(a, origemDaEquipe);
    await b.query("begin");
    const aguardar = await esperandoTrava(b);
    const pendente = registrar(b, origemDaEquipe, nova).then(() => "registrou", (e: { hint?: string }) => e.hint);
    await aguardar();
    await a.query("commit");
    expect(await pendente).toBe("sem_sessao");
    await b.query("rollback");
    expect(await dono("select count(*)::int as n from privado.sessao_teste where sessao_equipe = $1", [origemDaEquipe])).toEqual([{ n: 0 }]);
    // O que a Edge Function faz em seguida (descartar): a sessão nova some.
    expect(await dono("select public.troca_descartar_sessao($1, $2) as ok", [CARLOS, nova])).toEqual([{ ok: true }]);
  });

  it("a troca chega primeiro: a saída espera o fim da gravação (ordem consistente)", async () => {
    const { origemDaEquipe, nova } = await sessoes(CARLOS);
    await b.query("begin");
    await registrar(b, origemDaEquipe, nova);
    const aguardar = await esperandoTrava(a);
    const pendente = sair(a, origemDaEquipe).then(() => "saiu");
    await aguardar();
    await b.query("commit");
    expect(await pendente).toBe("saiu");
    expect(await dono("select count(*)::int as n from auth.sessions where id = $1", [origemDaEquipe])).toEqual([{ n: 0 }]);
    expect(await dono("select count(*)::int as n from privado.sessao_teste where sessao_equipe = $1", [origemDaEquipe])).toEqual([{ n: 1 }]);
  });

  it("sessão de origem que já saiu (ou é de outra pessoa): recusa sem gravar", async () => {
    const { origemDaEquipe, nova } = await sessoes(CARLOS);
    await dono("delete from auth.sessions where id = $1", [origemDaEquipe]);
    await expect(registrar(a, origemDaEquipe, nova)).rejects.toMatchObject({ hint: "sem_sessao" });
    const deOutra = randomUUID();
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())", [deOutra, JULIANA]);
    await expect(registrar(a, deOutra, nova)).rejects.toMatchObject({ hint: "sem_sessao" });
    await dono("delete from auth.sessions where id = $1", [deOutra]);
    expect(await dono("select count(*)::int as n from privado.sessao_teste where sessao_equipe = any($1)", [[origemDaEquipe, deOutra]])).toEqual([{ n: 0 }]);
  });
});

describe("I1 da 4ª auditoria: trocar e voltar ao mesmo tempo na mesma sessão de teste (duas conexões)", () => {
  let a: Client;
  let b: Client;
  async function esperandoTrava(cx: Client) {
    const [{ pid }] = (await cx.query("select pg_backend_pid() as pid")).rows as [{ pid: number }];
    return async () => {
      for (let i = 0; i < 100; i++) {
        const [r] = await dono("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
        if (r?.wait_event_type === "Lock") return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error("a segunda conexão não chegou a esperar a trava");
    };
  }
  /** Sessão de teste já iniciada: a equipe entrou como CARLOS; prepara a sessão nova de JULIANA. */
  async function testeIniciado() {
    const [origemDaEquipe, comoCarlos, novaJuliana] = [randomUUID(), randomUUID(), randomUUID()];
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()), ($3, $4, now()), ($5, $6, now())",
      [origemDaEquipe, EQUIPE, comoCarlos, CARLOS, novaJuliana, JULIANA]);
    await dono("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, origemDaEquipe, CARLOS, comoCarlos]);
    return { comoCarlos, novaJuliana };
  }
  const trocar = (cx: Client, de: string, nova: string) =>
    cx.query("select public.troca_registrar($1, $2, 'aal1', $3, $4)", [CARLOS, de, JULIANA, nova]);
  const voltar = (cx: Client, de: string) =>
    cx.query("select public.troca_encerrar($1, $2, 'voltou') as r", [CARLOS, de]);
  const resultado = (p: Promise<{ rows: { r?: { estado: string } }[] }>) =>
    p.then((x) => x.rows[0]?.r?.estado ?? "ok", (e: { code?: string; hint?: string }) => e.code === "40P01" ? "40P01" : (e.hint ?? e.code));

  beforeAll(async () => {
    a = await conectar();
    b = await conectar();
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values ($1, $3, $4), ($2, $3, $4) on conflict do nothing",
      [CARLOS, JULIANA, HMTJ, EQUIPE]);
  });
  afterAll(async () => {
    await a?.end();
    await b?.end();
    await dono("delete from auth.sessions where user_id = any($1::uuid[])", [[CARLOS, JULIANA]]);
    await dono("delete from privado.conta_ficticia where user_id = any($1::uuid[])", [[CARLOS, JULIANA]]);
    await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
  });

  it("trocar chega primeiro: voltar espera e responde nao_atual, sem deadlock", async () => {
    const { comoCarlos, novaJuliana } = await testeIniciado();
    await a.query("begin");
    expect(await resultado(trocar(a, comoCarlos, novaJuliana))).toBe("ok");
    await b.query("begin");
    const aguardar = await esperandoTrava(b);
    const pendente = resultado(voltar(b, comoCarlos));
    await aguardar();
    await a.query("commit");
    expect(await pendente).toBe("nao_atual");
    await b.query("commit");
  });

  it("intercaladas (a reprodução da auditoria): trocar parado logo após seus primeiros passos, voltar no meio", async () => {
    const { comoCarlos, novaJuliana } = await testeIniciado();
    await a.query("begin");
    // Exatamente os primeiros passos de troca_registrar: a trava da troca e a linha da sessão de origem.
    await a.query("select privado.trava_troca()");
    await a.query("select 1 from auth.sessions where id = $1 for update", [comoCarlos]);
    await b.query("begin");
    const aguardar = await esperandoTrava(b);
    const voltou = resultado(voltar(b, comoCarlos));
    await aguardar();
    const trocou = resultado(trocar(a, comoCarlos, novaJuliana));
    const r = [await trocou];
    await a.query(r[0] === "ok" ? "commit" : "rollback");
    r.push(await voltou);
    await b.query("commit").catch(() => b.query("rollback"));
    expect(r).not.toContain("40P01");
    expect(r).toEqual(["ok", "nao_atual"]);
  });

  it("voltar chega primeiro: trocar espera e é recusado, sem deadlock", async () => {
    const { comoCarlos, novaJuliana } = await testeIniciado();
    await b.query("begin");
    expect(await resultado(voltar(b, comoCarlos))).toBe("encerrada");
    await a.query("begin");
    const aguardar = await esperandoTrava(a);
    const pendente = resultado(trocar(a, comoCarlos, novaJuliana));
    await aguardar();
    await b.query("commit");
    expect(await pendente).toBe("sem_sessao");
    await a.query("rollback");
  });
});

describe("I1 da 5ª auditoria: suspender a entidade e iniciar um teste nela ao mesmo tempo (duas conexões)", () => {
  const HELENA = ID.usuario.helena; // admin da FAUR (fictícia)
  const sessaoEquipe = randomUUID();
  let a: Client;
  let b: Client;
  async function esperandoTrava(cx: Client) {
    const [{ pid }] = (await cx.query("select pg_backend_pid() as pid")).rows as [{ pid: number }];
    return async () => {
      for (let i = 0; i < 100; i++) {
        const [r] = await dono("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
        if (r?.wait_event_type === "Lock") return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error("a segunda conexão não chegou a esperar a trava");
    };
  }
  /** Equipe muda a situação da FAUR (transação aberta em cx). */
  async function situacao(cx: Client, nova: "suspensa" | "ativa") {
    await cx.query("begin");
    await cx.query("set local role authenticated");
    await cx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: EQUIPE, role: "authenticated", aal: "aal2", session_id: sessaoEquipe })]);
    return cx.query("select public.mudar_situacao_entidade($1, $2, 'Teste de concorrência (fictício)') as r", [FAUR, nova]);
  }
  async function preparar() {
    const [origemDaEquipe, nova] = [randomUUID(), randomUUID()];
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now()), ($3, $4, now())", [origemDaEquipe, EQUIPE, nova, HELENA]);
    return { origemDaEquipe, nova };
  }
  const registrar = (cx: Client, o: string, nova: string) =>
    cx.query("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, o, HELENA, nova]);
  const resultado = (p: Promise<unknown>) =>
    p.then(() => "ok", (e: { code?: string; hint?: string }) => (e.code === "40P01" ? "40P01" : (e.hint ?? e.code ?? "erro")));
  const abertasNaFaur = async () =>
    (await dono("select count(*)::int as n from privado.sessao_teste where entidade_id = $1 and encerrada_em is null", [FAUR]))[0]!.n;

  beforeAll(async () => {
    a = await conectar();
    b = await conectar();
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())", [sessaoEquipe, EQUIPE]);
    await dono("insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values ($1, $2, $3) on conflict do nothing", [HELENA, FAUR, EQUIPE]);
  });
  afterEach(async () => {
    // Volta a FAUR a ativa (pela mesma função), se ficou suspensa.
    if ((await dono("select situacao from public.entidade where id = $1", [FAUR]))[0]!.situacao === "suspensa") {
      await situacao(a, "ativa");
      await a.query("commit");
    }
  });
  afterAll(async () => {
    await a?.end();
    await b?.end();
    await dono("delete from auth.sessions where user_id = $1 or id = $2", [HELENA, sessaoEquipe]);
    await dono("delete from privado.conta_ficticia where user_id = $1", [HELENA]);
    await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
  });

  it("suspender chega primeiro: a troca espera e é recusada; nenhum teste aberto na entidade", async () => {
    const { origemDaEquipe, nova } = await preparar();
    expect(await resultado(situacao(a, "suspensa"))).toBe("ok");
    await b.query("begin");
    const aguardar = await esperandoTrava(b);
    const trocou = resultado(registrar(b, origemDaEquipe, nova));
    await aguardar();
    await a.query("commit");
    const r = await trocou;
    await b.query(r === "ok" ? "commit" : "rollback");
    expect(r).not.toBe("40P01");
    expect(r).not.toBe("ok");
    expect(await abertasNaFaur()).toBe(0);
  });

  it("a troca chega primeiro: a suspensão espera e encerra o teste recém-criado", async () => {
    const { origemDaEquipe, nova } = await preparar();
    await b.query("begin");
    expect(await resultado(registrar(b, origemDaEquipe, nova))).toBe("ok");
    const aguardar = await esperandoTrava(a);
    const suspendeu = resultado(situacao(a, "suspensa"));
    await aguardar();
    await b.query("commit");
    expect(await suspendeu).toBe("ok");
    await a.query("commit");
    expect(await abertasNaFaur()).toBe(0);
    expect(await dono("select motivo_encerramento as m from privado.sessao_teste where sessao_equipe = $1", [origemDaEquipe])).toEqual([{ m: "entidade_suspensa" }]);
  });

  it("intercaladas (a reprodução da auditoria): troca parada logo após a trava, suspensão no meio", async () => {
    const { origemDaEquipe, nova } = await preparar();
    await b.query("begin");
    await b.query("select privado.trava_troca()"); // o primeiro passo de troca_registrar
    const aguardar = await esperandoTrava(a);
    const suspendeu = resultado(situacao(a, "suspensa"));
    await aguardar();
    const trocou = await resultado(registrar(b, origemDaEquipe, nova));
    await b.query(trocou === "ok" ? "commit" : "rollback");
    const s = await suspendeu;
    await a.query(s === "ok" ? "commit" : "rollback");
    expect([trocou, s]).toEqual(["ok", "ok"]);
    expect(await abertasNaFaur()).toBe(0);
  });
});

// API de verdade: a checagem roda antes de cada requisição do PostgREST.
const URL_API = process.env.NEXT_PUBLIC_SUPABASE_URL;
const CHAVE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

describe("pela API (PostgREST)", () => {
  // Contas fictícias pouco usadas nos outros testes (dir.upas e gas.hcri, ambas da HMTJ).
  const UPAS = "50000000-0000-4000-8000-000000000017";
  const GAS = "50000000-0000-4000-8000-000000000016";

  async function entrar(email: string) {
    const s = createClient(URL_API!, CHAVE!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await s.auth.signInWithPassword({ email, password: "LiameDemo2026" });
    if (error || !data.session) throw new Error("login do teste falhou");
    const sessao = JSON.parse(Buffer.from(data.session.access_token.split(".")[1]!, "base64url").toString()).session_id as string;
    return { s, sessao };
  }
  type Cliente = Awaited<ReturnType<typeof entrar>>["s"];
  const ler = async (s: Cliente) => {
    const { error } = await s.from("perfil").select("id").limit(1);
    return error?.hint ?? "ok";
  };

  it("sessão anterior recusada com o token ainda válido; contas comuns seguem", async () => {
    expect(URL_API && CHAVE, "faltam NEXT_PUBLIC_SUPABASE_URL e a chave pública").toBeTruthy();
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values ($1, $3, $4), ($2, $3, $4)", [UPAS, GAS, HMTJ, EQUIPE]);
    try {
      const comum = await entrar("roberto@hmtj.liame.test");
      expect(await ler(comum.s)).toBe("ok");
      const upas = await entrar("dir.upas@hmtj.liame.test");
      // Login comum de conta fictícia (fora da troca): recusado.
      expect(await ler(upas.s)).toBe("sessao_teste_encerrada");
      await dono("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, await origem(), UPAS, upas.sessao]);
      expect(await ler(upas.s)).toBe("ok");
      const gas = await entrar("gas.hcri@hmtj.liame.test");
      await dono("select public.troca_registrar($1, $2, 'aal1', $3, $4)", [UPAS, upas.sessao, GAS, gas.sessao]);
      expect(await ler(gas.s)).toBe("ok");
      expect(await ler(upas.s)).toBe("sessao_teste_encerrada");
      // RPC também passa pela checagem.
      const { error } = await upas.s.rpc("troca_contas");
      expect(error?.hint).toBe("sessao_teste_encerrada");
      expect(await ler(comum.s)).toBe("ok");
    } finally {
      await dono("delete from privado.conta_ficticia where user_id = any($1::uuid[])", [[UPAS, GAS]]);
      await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
    }
  });

  const FUNCAO = `${URL_API}/functions/v1/trocar-usuario`;
  const chamar = async (token: string, corpo: unknown, servidor: string | null = process.env.TROCA_TOKEN_SERVIDOR ?? "") => {
    const r = await fetch(FUNCAO, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CHAVE!, Authorization: `Bearer ${token}`, ...(servidor === null ? {} : { "x-liame-servidor": servidor }) },
      body: JSON.stringify(corpo),
    });
    return { status: r.status, corpo: (await r.json()) as Record<string, unknown> };
  };
  const tokenDe = async (s: Cliente) => (await s.auth.getSession()).data.session!.access_token;

  it("Edge Function: só com o segredo do servidor (I2); registro que falha não deixa sessão nova (I1)", async () => {
    expect(process.env.TROCA_TOKEN_SERVIDOR, "falta TROCA_TOKEN_SERVIDOR").toBeTruthy();
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values ($1, $3, $4), ($2, $3, $4)", [UPAS, GAS, HMTJ, EQUIPE]);
    try {
      const upas = await entrar("dir.upas@hmtj.liame.test");
      await dono("select public.troca_registrar($1, $2, 'aal2', $3, $4)", [EQUIPE, await origem(), UPAS, upas.sessao]);
      const token = await tokenDe(upas.s);
      expect((await chamar(token, { acao: "entrar", conta: GAS }, null)).status).toBe(401);
      expect((await chamar(token, { acao: "entrar", conta: GAS }, "x".repeat(64))).corpo).toEqual({ ok: false, erro: "sem_permissao" });
      // Falha forçada no registro (gatilho temporário): a sessão criada para a GAS some do Auth.
      const [{ n: antes }] = (await dono("select count(*)::int as n from auth.sessions where user_id = $1", [GAS])) as [{ n: number }];
      await dono(`create function privado.falha_teste() returns trigger language plpgsql as $f$
                  begin raise exception 'falha simulada'; end $f$`);
      await dono("create trigger falha_teste before insert on privado.sessao_teste_conta for each row execute function privado.falha_teste()");
      try {
        const r = await chamar(token, { acao: "entrar", conta: GAS });
        expect(r.corpo.ok).toBe(false);
        expect(JSON.stringify(r.corpo)).not.toContain("token");
      } finally {
        await dono("drop trigger falha_teste on privado.sessao_teste_conta");
        await dono("drop function privado.falha_teste()");
      }
      expect(await dono("select count(*)::int as n from auth.sessions where user_id = $1", [GAS])).toEqual([{ n: antes }]);
      // A troca de verdade, com o segredo, segue funcionando.
      const ok = await chamar(token, { acao: "entrar", conta: GAS });
      expect(ok.corpo).toMatchObject({ ok: true });
      expect(await ler(upas.s)).toBe("sessao_teste_encerrada");
      await chamar(ok.corpo.access_token as string, { acao: "encerrar", motivo: "voltou" });
    } finally {
      await dono("delete from privado.conta_ficticia where user_id = any($1::uuid[])", [[UPAS, GAS]]);
      await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
    }
  });

  it("B1: encerramento que falha não vira sucesso; a saída local revoga o token na API de dados e no Storage", async () => {
    const segredo = process.env.SUPABASE_SECRET_KEY;
    expect(segredo, "falta SUPABASE_SECRET_KEY").toBeTruthy();
    const admin = createClient(URL_API!, segredo!, { auth: { persistSession: false, autoRefreshToken: false } });
    const balde = `teste-troca-${randomUUID().slice(0, 8)}`;
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await dono("insert into privado.conta_ficticia (user_id, entidade_id, marcada_por) values ($1, $2, $3)", [UPAS, HMTJ, EQUIPE]);
    await admin.storage.createBucket(balde, { public: false });
    await admin.storage.from(balde).upload("ficticio.txt", new Blob(["conteúdo fictício"]), { contentType: "text/plain" });
    // Política permissiva temporária só deste balde, para o Storage ter o que recusar.
    await dono(`create policy teste_troca on storage.objects for select to authenticated using (bucket_id = '${balde}')`);
    try {
      const upas = await entrar("dir.upas@hmtj.liame.test");
      const [{ r }] = (await dono("select public.troca_registrar($1, $2, 'aal2', $3, $4) as r", [EQUIPE, await origem(), UPAS, upas.sessao])) as [{ r: { sessao_teste: string } }];
      const token = await tokenDe(upas.s);
      const baixar = async () => (await upas.s.storage.from(balde).download("ficticio.txt")).error ? "recusado" : "ok";
      expect(await ler(upas.s)).toBe("ok");
      expect(await baixar()).toBe("ok");

      // Banco falhando no encerramento (gatilho temporário): a função responde falha, nunca sucesso.
      await dono(`create function privado.falha_teste() returns trigger language plpgsql as $f$
                  begin raise exception 'falha simulada'; end $f$`);
      await dono("create trigger falha_teste before update on privado.sessao_teste for each row execute function privado.falha_teste()");
      try {
        const r = await chamar(token, { acao: "encerrar", motivo: "voltou" });
        expect(r.status).toBe(503);
        expect(r.corpo).toEqual({ ok: false, erro: "falha" });
      } finally {
        await dono("drop trigger falha_teste on privado.sessao_teste");
        await dono("drop function privado.falha_teste()");
      }
      // A aplicação sai localmente (só esta sessão): o token antigo para de valer na hora.
      const sair = await fetch(`${URL_API}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: CHAVE!, Authorization: `Bearer ${token}` } });
      expect(sair.status).toBe(204);
      expect(await ler(upas.s)).toBe("sessao_teste_encerrada");
      expect(await baixar()).toBe("recusado");
      // Repetir o encerramento depois da saída é seguro.
      expect((await chamar(token, { acao: "encerrar", motivo: "voltou" })).corpo).toEqual({ ok: true, estado: "sem_sessao" });
      // Recuperação: a próxima operação da troca fecha o teste que ficou aberto.
      await dono("select privado.limpar_sessoes_teste()");
      expect(await dono("select motivo_encerramento from privado.sessao_teste where id = $1", [r.sessao_teste]))
        .toEqual([{ motivo_encerramento: "sessao_revogada" }]);
    } finally {
      await dono("drop policy if exists teste_troca on storage.objects");
      await admin.storage.from(balde).remove(["ficticio.txt"]);
      await admin.storage.deleteBucket(balde);
      await dono("delete from privado.conta_ficticia where user_id = $1", [UPAS]);
      await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
    }
  });

  it("B1 da reauditoria: token comum emitido antes de marcar não volta a valer depois de desmarcar (API e Storage)", async () => {
    const admin = createClient(URL_API!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const balde = `teste-troca-${randomUUID().slice(0, 8)}`;
    const sessaoEquipe = randomUUID();
    const marcarPelaEquipe = async (marcada: boolean) => {
      await c.query("begin");
      try {
        await com(equipe(sessaoEquipe), "select public.marcar_conta_de_teste($1, $2, $3)", [UPAS, HMTJ, marcada]);
        await c.query("commit");
      } catch (e) {
        await c.query("rollback");
        throw e;
      }
    };
    await dono("insert into privado.configuracao (chave, valor) values ('troca_de_usuario', 'true') on conflict (chave) do update set valor = 'true'");
    await admin.storage.createBucket(balde, { public: false });
    await admin.storage.from(balde).upload("ficticio.txt", new Blob(["conteúdo fictício"]), { contentType: "text/plain" });
    await dono(`create policy teste_troca on storage.objects for select to authenticated using (bucket_id = '${balde}')`);
    try {
      const upas = await entrar("dir.upas@hmtj.liame.test");
      const baixar = async () => ((await upas.s.storage.from(balde).download("ficticio.txt")).error ? "recusado" : "ok");
      expect(await ler(upas.s)).toBe("ok");
      expect(await baixar()).toBe("ok");
      await marcarPelaEquipe(true);
      expect(await ler(upas.s)).toBe("sessao_teste_encerrada");
      expect(await baixar()).toBe("recusado");
      await marcarPelaEquipe(false);
      // A marcação saiu, mas a sessão foi apagada no Auth: o token antigo (ainda não expirado) segue recusado.
      expect(await ler(upas.s)).toBe("sessao_encerrada");
      expect(await baixar()).toBe("recusado");
      // Um login novo da pessoa volta a funcionar normalmente.
      const nova = await entrar("dir.upas@hmtj.liame.test");
      expect(await ler(nova.s)).toBe("ok");
    } finally {
      await dono("drop policy if exists teste_troca on storage.objects");
      await admin.storage.from(balde).remove(["ficticio.txt"]);
      await admin.storage.deleteBucket(balde);
      await dono("delete from privado.conta_ficticia where user_id = $1", [UPAS]);
      await dono("delete from auth.sessions where id = $1", [sessaoEquipe]);
      await dono("delete from privado.configuracao where chave = 'troca_de_usuario'");
    }
  });
});
