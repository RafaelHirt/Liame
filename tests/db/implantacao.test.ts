import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Fase 2.5a · Implantação: estados da entidade com a regra central (privado.perfil_vigente),
// equipe Liame com identidade separada e segundo fator, registro administrativo, especialidades,
// organograma e último administrador. Cada teste roda numa transação desfeita no fim.

const U = ID.usuario;
const PF = ID.perfil;
const A = ID.area;
const P = ID.processo;
const HMTJ = ID.entidade.HMTJ;
const FAUR = ID.entidade.FAUR;
const EQUIPE = "50000000-0000-4000-8000-000000000009"; // implantacao@liame.test (seed)
const SEM_PERFIL = "50000000-0000-4000-8000-000000000008";
const ESP = { FIN: "80000000-0000-4000-8000-000000000001", PLA: "80000000-0000-4000-8000-000000000003" };
const JUSTIFICATIVA = "Teste automatizado da implantação (fictício).";

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

type Quem = (usuario: string, opcoes?: { perfil?: string | null; aal?: "aal1" | "aal2" }) => Promise<void>;
type Banco = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

/** Transação desfeita no fim; `quem` troca usuário, perfil em uso e nível do segundo fator; `banco` age como dono. */
async function cenario(fn: (quem: Quem, banco: Banco) => Promise<void>) {
  await c.query("begin");
  try {
    let atual = false;
    const quem: Quem = async (usuario, opcoes = {}) => {
      await c.query("set local role authenticated");
      const claims: Record<string, string> = { sub: usuario, role: "authenticated", aal: opcoes.aal ?? "aal1" };
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await emUso(c, opcoes.perfil === undefined ? (PERFIL_PADRAO[usuario] ?? null) : opcoes.perfil);
      atual = true;
    };
    const banco: Banco = async (sql, params = []) => {
      await c.query("reset role");
      await c.query("savepoint banco");
      try {
        const r = await c.query(sql, params);
        await c.query("release savepoint banco");
        return r;
      } catch (erro) {
        await c.query("rollback to savepoint banco");
        throw erro;
      } finally {
        if (atual) await c.query("set local role authenticated");
      }
    };
    await fn(quem, banco);
  } finally {
    await c.query("rollback");
  }
}

async function tenta(sql: string, params: unknown[] = []) {
  await c.query("savepoint t");
  try {
    const r = await c.query(sql, params);
    await c.query("release savepoint t");
    return r;
  } catch (erro) {
    await c.query("rollback to savepoint t");
    throw erro;
  }
}
const recusa = (sql: string, params: unknown[], hint: string) => expect(tenta(sql, params)).rejects.toMatchObject({ hint });
const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;

/**
 * Executa como dono, sem sessão de ninguém (claims vazios), opcionalmente no papel do serviço de
 * autenticação do Supabase; depois devolve a sessão e o papel que estavam em uso.
 */
async function semSessao(sql: string, params: unknown[] = []) {
  const antes = (await c.query("select current_user::text as papel, current_setting('request.jwt.claims', true) as claims")).rows[0];
  await c.query("reset role");
  await c.query("savepoint sem_sessao");
  try {
    await c.query("select set_config('request.jwt.claims', '', true)");
    const r = await c.query(sql, params);
    await c.query("reset role");
    await c.query("release savepoint sem_sessao");
    return r;
  } catch (erro) {
    await c.query("rollback to savepoint sem_sessao");
    throw erro;
  } finally {
    await c.query("reset role");
    await c.query("select set_config('request.jwt.claims', $1, true)", [antes.claims ?? ""]);
    if (antes.papel === "authenticated") await c.query("set local role authenticated");
  }
}
/**
 * Troca de fator sem sessão do app, como o Supabase Auth faz. Aqui a conexão não é a do serviço de
 * autenticação (o CI não deixa assumir esse papel), então a origem sai "banco_direto"; a origem
 * "servico_autenticacao" com o Auth de verdade é conferida no E2E (implantacao.spec.ts).
 */
const peloAuth = (sql: string, params: unknown[] = []) => semSessao(sql, params);
const um = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];
const equipe = (quem: Quem) => quem(EQUIPE, { aal: "aal2" });

/** Põe a entidade no estado pedido pelo caminho oficial (equipe com segundo fator). */
async function situacao(quem: Quem, entidade: string, estado: "ativa" | "suspensa") {
  await equipe(quem);
  const r = await um("select public.mudar_situacao_entidade($1, $2, $3) as r", [entidade, estado, JUSTIFICATIVA]);
  expect(r.r).toEqual({ ok: true });
}

/** Entidade nova em implantação (pela equipe), com unidade, diretoria e uma área. */
async function entidadeNova(quem: Quem, banco: Banco, sigla = "NOVA") {
  await equipe(quem);
  const r = await um("select public.criar_entidade($1, 'Entidade nova (fictícia)', null) as r", [sigla]);
  const ent = r.r.id as string;
  const un = (await um("insert into unidade (entidade_id, sigla, nome) values ($1, 'UNI', 'Unidade fictícia') returning id", [ent])).id as string;
  const dir = (await um(
    "insert into area (entidade_id, unidade_id, sigla, nome, e_diretoria) values ($1, $2, 'DIR', 'Diretoria fictícia', true) returning id",
    [ent, un],
  )).id as string;
  const ger = (await um(
    "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'GER', 'Gerência fictícia') returning id",
    [ent, un],
  )).id as string;
  void banco;
  return { ent, un, dir, ger };
}

// ------------------------------------------------------------------------------------------------
describe("estados da entidade: regra central em cada operação", () => {
  it("entidades que já existiam continuam ativas; entidade nova nasce em implantação", async () => {
    await cenario(async (quem, banco) => {
      expect((await banco("select situacao from entidade where id = $1", [HMTJ])).rows[0].situacao).toBe("ativa");
      const { ent } = await entidadeNova(quem, banco);
      expect((await banco("select situacao from entidade where id = $1", [ent])).rows[0].situacao).toBe("implantacao");
    });
  });

  it("suspensa: quem já estava logado perde leitura e escrita na próxima requisição", async () => {
    await cenario(async (quem) => {
      // Sessão "aberta": antes da suspensão, Juliana lê processos e a entidade.
      await quem(U.juliana);
      expect((await q("select id from processo")).length).toBeGreaterThan(0);
      await situacao(quem, HMTJ, "suspensa");
      await quem(U.juliana);
      expect(await q("select id from entidade")).toEqual([]);
      expect(await q("select id from processo")).toEqual([]);
      expect(await q("select id from documento")).toEqual([]);
      expect(await q("select id from andamento")).toEqual([]);
      expect(await q("select id from vw_controle")).toEqual([]);
      expect(await q("select id from vw_processo")).toEqual([]);
      expect(await q("select id from area")).toEqual([]);
      expect(await q("select id from unidade")).toEqual([]);
      expect(await q("select id from orgao_externo")).toEqual([]);
      expect(await q("select id from retorno_programado")).toEqual([]);
      await recusa("select * from public.pendencias($1)", [PF.juliana], "entidade_indisponivel");
      await recusa("select * from public.pendencias_da_area($1)", [PF.juliana], "entidade_indisponivel");
    });
  });

  it("suspensa: toda função pública que recebe p_perfil recusa com entidade_indisponivel", async () => {
    await cenario(async (quem) => {
      await situacao(quem, HMTJ, "suspensa");
      await quem(U.juliana);
      const funcoes = await q(`
        select p.oid::regprocedure::text as assinatura, p.pronargs as n
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proargnames[1] = 'p_perfil'
        order by 1`);
      expect(funcoes.length).toBeGreaterThan(20);
      // Exceções: o primeiro argumento não é o perfil de quem age, ou a função não decide acesso.
      const EXCECOES: Record<string, string> = {
        controle_com_marcador: "security invoker: recusa ou devolve vazio conforme o plano; conferido abaixo",
        contagens_caixa: "security invoker, só contagens: recusa ou devolve zeros (RLS); conferido abaixo",
        desativar_admin_emergencia: "p_perfil é o administrador-alvo; a função é da equipe Liame",
      };
      const fora: string[] = [];
      for (const f of funcoes) {
        const nome = String(f.assinatura).split("(")[0];
        if (nome in EXCECOES) continue;
        const args = [PF.juliana, ...Array.from({ length: Number(f.n) - 1 }, () => null)];
        const marcadores = args.map((_, i) => `$${i + 1}`).join(", ");
        try {
          await tenta(`select * from ${nome}(${marcadores})`, args);
          fora.push(`${f.assinatura}: não recusou`);
        } catch (erro) {
          if ((erro as { hint?: string }).hint !== "entidade_indisponivel") fora.push(`${f.assinatura}: ${(erro as Error).message}`);
        }
      }
      expect(fora).toEqual([]);
      // Conforme o plano de execução, recusa antes (perfil_atuante) ou devolve vazio (RLS): nunca linhas.
      const viaMarcador = await tenta("select id from public.controle_com_marcador($1, null)", [PF.juliana]).then(
        (r) => r.rows,
        (e: { hint?: string }) => e.hint,
      );
      expect([[], "entidade_indisponivel"]).toContainEqual(viaMarcador);
      const contagens = await tenta("select public.contagens_caixa($1, $2, $3, 'todos', current_date) as r", [PF.juliana, HMTJ, A.HEAL_GEFIN]).then(
        (r) => Object.values(r.rows[0].r as Record<string, Record<string, number>>).every((g) => Object.values(g).every((n) => n === 0)),
        (e: { hint?: string }) => e.hint === "entidade_indisponivel",
      );
      expect(contagens).toBe(true);
      // ler_documento recebe o perfil no 3º argumento: documento de quem estava logado também é recusado.
      await recusa("select public.ler_documento($1, null, $2)", [P.METAS, PF.juliana], "entidade_indisponivel");
    });
  });

  it("suspensa: administração não configura; monitora não acompanha; equipe ainda lê a estrutura", async () => {
    await cenario(async (quem) => {
      await situacao(quem, HMTJ, "suspensa");
      await quem(U.marta);
      expect(await q("select id from perfil where entidade_id = $1 and user_id <> $2", [HMTJ, U.marta])).toEqual([]);
      const r = await c.query("update area set nome = 'Tentativa' where id = $1", [A.HEAL_GEFIN]);
      expect(r.rowCount).toBe(0);
      expect((await um("select public.pedir_especialidade($1, 'Nova', 'Motivo fictício do pedido.') as r", [HMTJ])).r).toEqual({
        ok: false,
        erro: "sem_permissao",
      });
      await quem(U.bianca);
      expect(await q("select id from processo")).toEqual([]);
      expect(await q("select id from unidade")).toEqual([]);
      await equipe(quem);
      expect((await q("select id from area where entidade_id = $1", [HMTJ])).length).toBeGreaterThan(0);
      expect(await q("select id from processo")).toEqual([]); // a equipe nunca lê processos
    });
  });

  it("a mesma pessoa com perfis em duas entidades continua trabalhando na que está ativa", async () => {
    await cenario(async (quem, banco) => {
      await banco(
        "insert into perfil (id, user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, $3, 'area', $4, $5, 'Juliana Costa')",
        ["6f000000-0000-4000-8000-000000000001", U.juliana, FAUR, ID.unidade.UPAN, A.UPAN_GEFIN],
      );
      await situacao(quem, HMTJ, "suspensa");
      await quem(U.juliana, { perfil: "6f000000-0000-4000-8000-000000000001" });
      expect((await q("select sigla from entidade")).map((r) => r.sigla)).toEqual(["FAUR"]);
      expect((await q("select id from processo")).map((r) => r.id)).toContain(P.FAUR);
      await quem(U.juliana, { perfil: PF.juliana });
      expect(await q("select id from processo")).toEqual([]);
    });
  });

  it("implantação: administração configura e lê a estrutura; área e diretor não entram; ninguém autua", async () => {
    await cenario(async (quem, banco) => {
      const { ent, un, ger } = await entidadeNova(quem, banco);
      // Contas fictícias novas: administração e área da entidade em implantação.
      const adm = "5f000000-0000-4000-8000-000000000001";
      const area = "5f000000-0000-4000-8000-000000000002";
      for (const u of [adm, area]) {
        await banco("insert into auth.users (id, email) values ($1, $2)", [u, `${u}@nova.liame.test`]);
      }
      const pAdm = (await banco(
        "insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Admin fictícia') returning id",
        [adm, ent],
      )).rows[0].id as string;
      const pArea = (await banco(
        "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Área fictícia') returning id",
        [area, ent, un, ger],
      )).rows[0].id as string;

      await quem(adm);
      expect((await q("select situacao from entidade")).map((r) => r.situacao)).toEqual(["implantacao"]);
      expect((await c.query("update area set nome = 'Gerência renomeada' where id = $1", [ger])).rowCount).toBe(1);
      // A gerência, a Diretoria Executiva, que nasce com a entidade (2.5b1), e os Protocolos do
      // Corporativo e da Unidade, que nascem sozinhos (I7 do PR #35).
      expect((await q("select id from area where entidade_id = $1", [ent])).length).toBe(5);

      await quem(area);
      expect(await q("select id from entidade")).toEqual([]);
      expect(await q("select id from area")).toEqual([]);
      await recusa("select * from public.pendencias($1)", [pArea], "entidade_indisponivel");
      await recusa("select * from public.pessoas_da_area($1)", [pArea], "entidade_indisponivel");
      // A administração também não opera processos durante a implantação.
      await quem(adm, { perfil: pAdm });
      expect(await q("select id from processo")).toEqual([]);
    });
  });

  it("ativar exige os itens obrigatórios; suspender e reativar com justificativa", async () => {
    await cenario(async (quem, banco) => {
      const { ent, dir, ger } = await entidadeNova(quem, banco);
      await recusa("select public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUSTIFICATIVA], "implantacao_incompleta");
      await c.query("update area set especialidade_id = $1 where id in ($2, $3)", [ESP.FIN, dir, ger]);
      await recusa("select public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUSTIFICATIVA], "implantacao_incompleta");
      const adm = "5f000000-0000-4000-8000-000000000003";
      await banco("insert into auth.users (id, email) values ($1, 'adm3@nova.liame.test')", [adm]);
      await banco("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Admin fictícia')", [adm, ent]);
      await equipe(quem);
      await recusa("select public.mudar_situacao_entidade($1, 'ativa', 'curta')", [ent], "justificativa_invalida");
      expect((await um("select public.mudar_situacao_entidade($1, 'ativa', $2) as r", [ent, JUSTIFICATIVA])).r).toEqual({ ok: true });
      await recusa("select public.mudar_situacao_entidade($1, 'implantacao', $2)", [ent, JUSTIFICATIVA], "transicao_invalida");
      expect((await um("select public.mudar_situacao_entidade($1, 'suspensa', $2) as r", [ent, JUSTIFICATIVA])).r).toEqual({ ok: true });
      expect((await um("select public.mudar_situacao_entidade($1, 'ativa', $2) as r", [ent, JUSTIFICATIVA])).r).toEqual({ ok: true });
      const reg = await q(
        // Sem o registro do Protocolo criado sozinho com a entidade (I7 do PR #35).
        "select justificativa from registro_administrativo where entidade_id = $1 and operacao = 'entidade.alterar' and justificativa is distinct from 'Protocolo criado automaticamente (I7 do PR #35).' order by id",
        [ent],
      );
      expect(reg.map((r) => r.justificativa)).toEqual([JUSTIFICATIVA, JUSTIFICATIVA, JUSTIFICATIVA]);
    });
  });

  it("o estado não muda por atualização direta (nem pela administração, nem pela equipe)", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      await recusa("update entidade set situacao = 'suspensa' where id = $1", [HMTJ], "sem_permissao");
      await equipe(quem);
      const r = await tenta("update entidade set situacao = 'suspensa' where id = $1", [HMTJ]).catch((e) => e);
      expect(r.rowCount ?? 0).toBe(0); // sem política de alteração para a equipe
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("equipe Liame: identidade separada, segundo fator e poderes", () => {
  it("sem segundo fator (aal1), a conta da equipe não tem acesso administrativo; a recusa fica registrada", async () => {
    await cenario(async (quem) => {
      await quem(EQUIPE, { aal: "aal1" });
      expect((await um("select public.minha_equipe_liame() as r")).r).toBe("precisa_mfa");
      expect(await q("select id from entidade")).toEqual([]);
      expect((await um("select public.criar_entidade('XPTO', 'Recusada', null) as r")).r).toEqual({
        ok: false,
        erro: "sem_permissao",
      });
      await equipe(quem);
      expect((await um("select public.minha_equipe_liame() as r")).r).toBe("ok");
      const rec = await um(
        "select autor, autor_tipo, resultado from registro_administrativo where operacao = 'entidade.criar' order by id desc limit 1",
      );
      expect(rec).toMatchObject({ autor: EQUIPE, autor_tipo: "equipe", resultado: "recusa" });
    });
  });

  it("cliente não é da equipe, e tentar operação da equipe é recusado e registrado", async () => {
    await cenario(async (quem) => {
      await quem(U.marta, { aal: "aal2" });
      expect((await um("select public.minha_equipe_liame() as r")).r).toBe("nao");
      expect((await um("select public.criar_entidade('XPTO', 'Recusada', null) as r")).r).toMatchObject({ ok: false });
      expect((await um("select public.salvar_especialidade(null, 'XYZ', 'Recusada', null, true) as r")).r).toMatchObject({ ok: false });
      expect(await q("select * from public.administradores_da_entidade($1)", [HMTJ])).toEqual([]);
    });
  });

  it("integrante desativado perde o acesso na requisição seguinte; a última conta da equipe não é desativada", async () => {
    await cenario(async (quem, banco) => {
      await expect(banco("update equipe_liame set ativo = false where user_id = $1", [EQUIPE])).rejects.toMatchObject({ hint: "ultima_equipe" });
      await expect(banco("delete from equipe_liame where user_id = $1", [EQUIPE])).rejects.toMatchObject({ hint: "ultima_equipe" });
      const outra = "5f000000-0000-4000-8000-000000000010";
      await banco("insert into auth.users (id, email) values ($1, 'outra@equipe.liame.test')", [outra]);
      await banco("insert into equipe_liame (user_id, nome) values ($1, 'Outra pessoa da equipe (fictícia)')", [outra]);
      await equipe(quem);
      expect((await q("select id from entidade")).length).toBe(2);
      await banco("update equipe_liame set ativo = false where user_id = $1", [EQUIPE]);
      await equipe(quem);
      expect(await q("select id from entidade")).toEqual([]);
      expect((await um("select public.minha_equipe_liame() as r")).r).toBe("nao");
    });
  });

  it("conta da equipe não recebe perfil de cliente, e conta com perfil não entra na equipe", async () => {
    await cenario(async (quem, banco) => {
      await expect(
        banco("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Mistura')", [EQUIPE, HMTJ]),
      ).rejects.toMatchObject({ hint: "identidade_misturada" });
      await expect(banco("insert into equipe_liame (user_id, nome) values ($1, 'Juliana Costa')", [U.juliana])).rejects.toMatchObject({
        hint: "identidade_misturada",
      });
      // Perfil inativo não impede; reativar com a conta na equipe é recusado.
      await banco("insert into equipe_liame (user_id, nome) values ($1, 'Sem perfil')", [SEM_PERFIL]);
      await expect(
        banco("insert into perfil (user_id, entidade_id, papel, nome_exibicao, ativo) values ($1, $2, 'admin_entidade', 'X', true)", [SEM_PERFIL, HMTJ]),
      ).rejects.toMatchObject({ hint: "identidade_misturada" });
      void quem;
    });
  });

  it("ninguém concede perfil a si mesmo: a equipe não tem política sobre perfis e a administração não vira equipe", async () => {
    await cenario(async (quem) => {
      await equipe(quem);
      await expect(
        tenta("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Eu mesma')", [U.juliana, HMTJ]),
      ).rejects.toMatchObject({ code: "42501" });
      await quem(U.marta);
      await expect(tenta("insert into equipe_liame (user_id, nome) values ($1, 'Marta')", [U.marta])).rejects.toMatchObject({ code: "42501" });
      await expect(tenta("select * from equipe_liame")).rejects.toMatchObject({ code: "42501" });
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("Ambiente Liame: lista, indicadores e segundo fator", () => {
  it("lista paginada e com busca, implantações primeiro; indicadores por situação; só para a equipe", async () => {
    await cenario(async (quem, banco) => {
      await entidadeNova(quem, banco, "ZETA");
      await equipe(quem);
      const todas = await q("select sigla, situacao, pendentes, total from public.entidades_liame(null, null, 2, 0)");
      expect(todas.map((r) => r.sigla)).toEqual(["ZETA", "FAUR"]);
      expect(Number(todas[0].total)).toBe(3);
      expect(todas[0].pendentes).toBeGreaterThan(0);
      expect((await q("select sigla from public.entidades_liame(null, null, 2, 2)")).map((r) => r.sigla)).toEqual(["HMTJ"]);
      expect((await q("select sigla from public.entidades_liame('mtj', null, 25, 0)")).map((r) => r.sigla)).toEqual(["HMTJ"]);
      expect((await q("select sigla from public.entidades_liame(null, 'implantacao', 25, 0)")).map((r) => r.sigla)).toEqual(["ZETA"]);
      expect((await q("select count(*)::int as n from public.entidades_liame(null, null, 100000, 0)"))[0].n).toBe(3); // limite máximo 100
      expect(await um("select * from public.indicadores_liame()")).toEqual({ total: 3, implantacao: 1, ativas: 2, suspensas: 0, pedidos_pendentes: 0 });
      await quem(U.marta, { aal: "aal2" });
      expect(await q("select * from public.entidades_liame(null, null, 25, 0)")).toEqual([]);
      expect(await um("select * from public.indicadores_liame()")).toEqual({ total: 0, implantacao: 0, ativas: 0, suspensas: 0, pedidos_pendentes: 0 });
    });
  });

  it("troca de fator: registrada pelo próprio Auth, na mesma transação, inclusive cadastro e remoção sem sincronização entre eles", async () => {
    await cenario(async (quem, banco) => {
      const F1 = "f1000000-0000-4000-8000-000000000001";
      const F2 = "f1000000-0000-4000-8000-000000000002";
      const RAPIDO = "f1000000-0000-4000-8000-000000000004";
      const mfa = () =>
        q(
          `select operacao, alvo_id, antes, depois, autor, autor_tipo, origem, autoria from registro_administrativo
           where operacao in ('mfa.fator_cadastrado', 'mfa.fator_removido') and afetado = $1 order by id`,
          [EQUIPE],
        );
      const fator = (id: string, nome: string, segredo: string) =>
        peloAuth(
          `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
           values ($1, $2, $3, 'totp', 'unverified', $4, now(), now())`,
          [id, EQUIPE, nome, segredo],
        );
      const verificar = (id: string) => peloAuth("update auth.mfa_factors set status = 'verified', updated_at = now() where id = $1", [id]);
      // Sem sessão não há como saber quem pediu: autor nulo, nunca presumido como o titular.
      const peloServico = (operacao: string, id: string, nome: string) => ({
        operacao, alvo_id: id,
        antes: operacao === "mfa.fator_removido" ? { fator: nome } : null,
        depois: operacao === "mfa.fator_cadastrado" ? { fator: nome } : null,
        autor: null, autor_tipo: "sistema", origem: "banco_direto", autoria: "nao_comprovada",
      });
      // Cadastro (o Supabase cria não verificado e verifica com o código): só a verificação conta.
      await fator(F1, "Celular", "SEGREDO-FICTICIO-1");
      await equipe(quem);
      expect(await mfa()).toEqual([]);
      await verificar(F1);
      await fator(F2, "Contingência", "SEGREDO-FICTICIO-2");
      await verificar(F2);
      // Cenário da 2ª auditoria: cadastrado e removido sem nenhuma sincronização no meio (ex.: o app caiu).
      await fator(RAPIDO, "Aparelho emprestado", "SEGREDO-FICTICIO-4");
      await verificar(RAPIDO);
      await peloAuth("delete from auth.mfa_factors where id = $1", [RAPIDO]);
      // Fator nunca verificado e apagado (cadastro abandonado): nada.
      await fator("f1000000-0000-4000-8000-000000000003", "Abandonado", "SEGREDO-FICTICIO-3");
      await peloAuth("delete from auth.mfa_factors where id = 'f1000000-0000-4000-8000-000000000003'");
      expect(await mfa()).toEqual([
        peloServico("mfa.fator_cadastrado", F1, "Celular"),
        peloServico("mfa.fator_cadastrado", F2, "Contingência"),
        peloServico("mfa.fator_cadastrado", RAPIDO, "Aparelho emprestado"),
        peloServico("mfa.fator_removido", RAPIDO, "Aparelho emprestado"),
      ]);
      // A conferência pelo estado atual não duplica nada do que o gatilho já gravou.
      await quem(EQUIPE, { aal: "aal1" });
      expect((await um("select public.sincronizar_fatores_mfa() as r")).r).toEqual({ ok: true, cadastrados: 0, removidos: 0 });

      // Confirmação pela aplicação. Eventos do serviço de autenticação (origem que este teste não
      // consegue produzir pelo gatilho) entram direto no registro antes do fator: o gatilho, ao ver
      // o evento já gravado, não duplica.
      const FS = "f1000000-0000-4000-8000-000000000005"; // cadastro recente
      const FA = "f1000000-0000-4000-8000-000000000006"; // cadastro antigo (fora da janela)
      const FC = "f1000000-0000-4000-8000-000000000008"; // cadastro e remoção na mesma janela
      const evento = (id: string, operacao: string, minutos = 0) =>
        banco(
          `insert into registro_administrativo (em, autor, autor_tipo, operacao, alvo_tabela, alvo_id, antes, depois, afetado, origem, autoria)
           values (now() - make_interval(mins => $3), null, 'sistema', $2, 'auth.mfa_factors', $1,
                   case when $2 = 'mfa.fator_removido' then '{"fator":"X"}'::jsonb end,
                   case when $2 = 'mfa.fator_cadastrado' then '{"fator":"X"}'::jsonb end,
                   $4, 'servico_autenticacao', 'nao_comprovada')`,
          [id, operacao, minutos, EQUIPE],
        );
      const fatorVerificado = (id: string) =>
        peloAuth(
          `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
           values ($1, $2, $3, 'totp', 'verified', now(), now())`,
          [id, EQUIPE, `Fator ${id.slice(-2)}`], // o Auth exige nome único por conta
        );
      await evento(FS, "mfa.fator_cadastrado");
      await fatorVerificado(FS);
      await evento(FA, "mfa.fator_cadastrado", 11);
      await fatorVerificado(FA);
      await evento(FC, "mfa.fator_cadastrado");
      await evento(FC, "mfa.fator_removido");
      const confirmar = async (id: string, operacao: string) =>
        (await um("select public.confirmar_autoria_mfa($1, $2) as r", [id, operacao])).r;
      const confirmados = async (id: string) =>
        (await q("select depois ->> 'operacao' as op from registro_administrativo where operacao = 'mfa.autoria_confirmada' and alvo_id = $1 order by id", [id])).map((r) => r.op);
      // Só no segundo fator, só operação válida.
      expect(await confirmar(FS, "mfa.fator_cadastrado")).toEqual({ ok: false, erro: "sem_permissao" });
      await quem(EQUIPE, { aal: "aal2" });
      expect(await confirmar(FS, "outra.coisa")).toEqual({ ok: false, erro: "pedido_invalido" });
      // Cadastro recente: confirma uma vez; a operação errada (fator ainda existe) não confirma nada.
      expect(await confirmar(FS, "mfa.fator_removido")).toEqual({ ok: true, confirmados: 0 });
      expect(await confirmar(FS, "mfa.fator_cadastrado")).toEqual({ ok: true, confirmados: 1 });
      expect(await confirmar(FS, "mfa.fator_cadastrado")).toEqual({ ok: true, confirmados: 0 });
      expect(await confirmados(FS)).toEqual(["mfa.fator_cadastrado"]);
      // Fora da janela de 10 minutos: nada.
      expect(await confirmar(FA, "mfa.fator_cadastrado")).toEqual({ ok: true, confirmados: 0 });
      // 4ª auditoria: cadastro e remoção do mesmo fator na mesma janela. Confirmar a remoção
      // confirma só a remoção; o cadastro continua com autor não comprovado (e, sem o fator no
      // Auth, não pode mais ser confirmado).
      expect(await confirmar(FC, "mfa.fator_removido")).toEqual({ ok: true, confirmados: 1 });
      expect(await confirmar(FC, "mfa.fator_removido")).toEqual({ ok: true, confirmados: 0 });
      expect(await confirmar(FC, "mfa.fator_cadastrado")).toEqual({ ok: true, confirmados: 0 });
      expect(await confirmados(FC)).toEqual(["mfa.fator_removido"]);
      const conf = await um("select autor, autor_tipo, afetado, origem, autoria, depois from registro_administrativo where operacao = 'mfa.autoria_confirmada' and alvo_id = $1", [FC]);
      expect(conf).toMatchObject({ autor: EQUIPE, autor_tipo: "equipe", afetado: EQUIPE, origem: "aplicacao", autoria: "comprovada" });
      const remocao = await um("select id from registro_administrativo where operacao = 'mfa.fator_removido' and alvo_id = $1", [FC]);
      expect(conf.depois).toEqual({ registro: String(remocao.id), operacao: "mfa.fator_removido" });
      // Os eventos originais continuam como estavam (só inclusão).
      expect(await q("select operacao, autor, autoria from registro_administrativo where operacao like 'mfa.fator_%' and alvo_id = $1 order by id", [FC])).toEqual([
        { operacao: "mfa.fator_cadastrado", autor: null, autoria: "nao_comprovada" },
        { operacao: "mfa.fator_removido", autor: null, autoria: "nao_comprovada" },
      ]);
      // Nem o que foi gravado fora do serviço de autenticação (ex.: SQL), ainda que recente.
      expect(await confirmar(F2, "mfa.fator_cadastrado")).toEqual({ ok: true, confirmados: 0 });
      // Outro integrante da equipe não confirma evento de outra pessoa.
      const OUTRA = "5f000000-0000-4000-8000-000000000012";
      await banco("insert into auth.users (id, email) values ($1, 'recupera@equipe.liame.test')", [OUTRA]);
      await banco("insert into equipe_liame (user_id, nome) values ($1, 'Quem recupera (fictícia)')", [OUTRA]);
      const FO = "f1000000-0000-4000-8000-000000000007";
      await evento(FO, "mfa.fator_removido");
      await quem(OUTRA, { aal: "aal2" });
      expect(await confirmar(FO, "mfa.fator_removido")).toEqual({ ok: true, confirmados: 0 });
      await quem(EQUIPE, { aal: "aal2" });

      // 3ª auditoria: remoção feita fora da aplicação (ex.: SQL no painel), sem sessão de ninguém.
      // Nunca atribuída ao titular.
      await semSessao("delete from auth.mfa_factors where id = $1", [F1]);
      expect((await mfa()).filter((r) => r.alvo_id === F1).map((r) => [r.operacao, r.autor, r.autor_tipo, r.origem, r.autoria])).toEqual([
        ["mfa.fator_cadastrado", null, "sistema", "banco_direto", "nao_comprovada"],
        ["mfa.fator_removido", null, "sistema", "banco_direto", "nao_comprovada"],
      ]);

      // Recuperação administrativa declarada (README): outra pessoa ativa da equipe + justificativa.
      const recuperar = (autor: string, justificativa: string) =>
        semSessao(
          `with cfg as (select set_config('liame.autor_recuperacao', $2, true), set_config('liame.justificativa_recuperacao', $3, true))
           delete from auth.mfa_factors where id = $1 and (select count(*) from cfg) = 1`,
          [F2, autor, justificativa],
        );
      await expect(recuperar(EQUIPE, "Celular e contingência perdidos; identidade conferida por vídeo.")).rejects.toMatchObject({ hint: "recuperacao_mfa_invalida" });
      await expect(recuperar(OUTRA, "curta")).rejects.toMatchObject({ hint: "recuperacao_mfa_invalida" });
      expect((await banco("select 1 from auth.mfa_factors where id = $1", [F2])).rows).toHaveLength(1); // recusa desfaz a remoção
      await recuperar(OUTRA, "Celular e contingência perdidos; identidade conferida por vídeo.");
      await semSessao("select set_config('liame.autor_recuperacao', '', true), set_config('liame.justificativa_recuperacao', '', true)");
      expect(
        await um("select autor, autor_tipo, afetado, origem, autoria, justificativa from registro_administrativo where operacao = 'mfa.fator_removido' and alvo_id = $1", [F2]),
      ).toEqual({
        autor: OUTRA, autor_tipo: "equipe", afetado: EQUIPE, origem: "recuperacao_administrativa", autoria: "declarada",
        justificativa: "Celular e contingência perdidos; identidade conferida por vídeo.",
      });
      await quem(EQUIPE, { aal: "aal2" });
      expect((await um("select public.confirmar_autoria_mfa($1, 'mfa.fator_removido') as r", [F2])).r).toEqual({ ok: true, confirmados: 0 });
      // A conferência não duplica o que o gatilho e os eventos acima já gravaram.
      expect((await um("select public.sincronizar_fatores_mfa() as r")).r).toEqual({ ok: true, cadastrados: 0, removidos: 0 });

      // Recuperação emergencial do único integrante ativo (README): o registro complementar escrito no
      // SQL Editor, com autor declarado e justificativa, é aceito pelo banco como documentado.
      await semSessao(
        `insert into public.registro_administrativo
           (autor, autor_tipo, operacao, alvo_tabela, alvo_id, justificativa, afetado, origem, autoria)
         values ($1, 'equipe', 'mfa.recuperacao_emergencial', 'auth.users', $1,
                 'Único integrante perdeu o único autenticador; identidade pelo painel.', $1, 'recuperacao_administrativa', 'declarada')`,
        [EQUIPE],
      );
      expect(
        await um("select autor_tipo, origem, autoria from registro_administrativo where operacao = 'mfa.recuperacao_emergencial' and afetado = $1", [EQUIPE]),
      ).toEqual({ autor_tipo: "equipe", origem: "recuperacao_administrativa", autoria: "declarada" });

      // Nunca o segredo.
      expect(JSON.stringify(await q("select * from registro_administrativo where operacao like 'mfa.%'"))).not.toContain("SEGREDO");
      // Quem não é da equipe: o gatilho não registra nada (o Liame não exige fator dos clientes).
      await peloAuth(
        `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
         values ('f2000000-0000-4000-8000-000000000001', $1, 'Celular da Marta', 'totp', 'verified', now(), now())`,
        [U.marta],
      );
      expect(await q("select 1 from registro_administrativo where alvo_id = 'f2000000-0000-4000-8000-000000000001'")).toEqual([]);
      // Fora da equipe, a conferência e a confirmação são recusadas; integrante desativado também.
      await quem(U.marta, { aal: "aal2" });
      expect((await um("select public.sincronizar_fatores_mfa() as r")).r).toEqual({ ok: false, erro: "sem_permissao" });
      expect((await um("select public.confirmar_autoria_mfa($1, 'mfa.fator_removido') as r", [F2])).r).toEqual({ ok: false, erro: "sem_permissao" });
      await banco("update equipe_liame set ativo = false where user_id = $1", [EQUIPE]);
      await quem(EQUIPE, { aal: "aal2" });
      expect((await um("select public.sincronizar_fatores_mfa() as r")).r).toEqual({ ok: false, erro: "sem_permissao" });
    });
  });

  it("fator anterior à entrada na equipe: a conferência pelo estado atual registra uma vez", async () => {
    await cenario(async (quem, banco) => {
      // Sem desligar o gatilho (exige ser dono de auth.mfa_factors): o fator é cadastrado
      // antes de a pessoa entrar na equipe, então o gatilho não registra nada.
      const nova = "5f000000-0000-4000-8000-000000000011";
      const F = "f3000000-0000-4000-8000-000000000001";
      await banco("insert into auth.users (id, email) values ($1, 'antiga@equipe.liame.test')", [nova]);
      await banco(
        `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
         values ($1, $2, 'Antigo', 'totp', 'verified', now(), now())`,
        [F, nova],
      );
      expect(await q("select id from registro_administrativo where alvo_id = $1", [F])).toEqual([]);
      await banco("insert into equipe_liame (user_id, nome) values ($1, 'Pessoa da equipe (fictícia)')", [nova]);
      await quem(nova, { aal: "aal1" });
      expect((await um("select public.sincronizar_fatores_mfa() as r")).r).toEqual({ ok: true, cadastrados: 1, removidos: 0 });
      expect((await um("select public.sincronizar_fatores_mfa() as r")).r).toEqual({ ok: true, cadastrados: 0, removidos: 0 });
      // A conferência não sabe quem cadastrou: não atribui ao titular.
      expect((await banco("select autor, autor_tipo, afetado, origem, autoria from registro_administrativo where alvo_id = $1", [F])).rows[0]).toEqual({
        autor: null, autor_tipo: "sistema", afetado: nova, origem: "conferencia", autoria: "nao_comprovada",
      });
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("registro administrativo", () => {
  it("guarda autor, entidade, antes e depois só com campos permitidos; não aceita alteração nem exclusão", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.marta);
      await c.query("update area set nome = 'Gerência Financeira (renomeada)' where id = $1", [A.HEAL_GEFIN]);
      const r = await um(
        "select * from registro_administrativo where alvo_id = $1 and operacao = 'area.alterar' order by id desc limit 1",
        [A.HEAL_GEFIN],
      );
      expect(r).toMatchObject({ autor: U.marta, autor_tipo: "administracao", entidade_id: HMTJ, resultado: "sucesso" });
      expect(r.antes.nome).toBe("Gerência Financeira");
      expect(r.depois.nome).toBe("Gerência Financeira (renomeada)");
      expect(Object.keys(r.depois).sort()).toEqual(
        ["ativa", "e_diretoria", "e_diretoria_executiva", "especialidade_id", "ligada_a_id", "nome", "recebe_ciencia", "sigla", "unidade_id"].sort(),
      );
      // Perfil: nunca o nome nem o e-mail.
      await banco("update perfil set nome_exibicao = 'Outro nome' where id = $1", [PF.juliana]);
      const semMudanca = await q("select id from registro_administrativo where alvo_id = $1 and operacao = 'perfil.alterar'", [PF.juliana]);
      expect(semMudanca).toEqual([]); // só o nome mudou: nada a registrar
      await expect(banco("update registro_administrativo set operacao = 'x'")).rejects.toMatchObject({ hint: "historico_imutavel" });
      await expect(banco("delete from registro_administrativo")).rejects.toMatchObject({ hint: "historico_imutavel" });
      await expect(banco("truncate registro_administrativo")).rejects.toMatchObject({ hint: "historico_imutavel" });
    });
  });

  it("acesso: equipe vê tudo; administração vê só a própria entidade; demais perfis não veem", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      await c.query("update area set nome = 'GEFIN fictícia' where id = $1", [A.HEAL_GEFIN]);
      await quem(U.helena);
      await c.query("update area set nome = 'GEFIN da UPA' where id = $1", [A.UPAN_GEFIN]);
      await quem(U.marta);
      const daMarta = await q("select distinct entidade_id from registro_administrativo where entidade_id is not null");
      expect(daMarta.map((r) => r.entidade_id)).toEqual([HMTJ]);
      await quem(U.juliana);
      expect(await q("select id from registro_administrativo")).toEqual([]);
      await equipe(quem);
      const daEquipe = await q("select distinct entidade_id from registro_administrativo where entidade_id is not null");
      expect(daEquipe.map((r) => r.entidade_id).sort()).toEqual([HMTJ, FAUR].sort());
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("especialidades", () => {
  it("só a equipe grava o catálogo; o código é permanente; todos leem", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.marta);
      expect((await q("select codigo from especialidade order by codigo")).length).toBeGreaterThan(5);
      await expect(tenta("insert into especialidade (codigo, nome) values ('XYZ', 'Direta')")).rejects.toThrow();
      await equipe(quem);
      await expect(tenta("select public.salvar_especialidade(null, 'ENG2', 'Inválida', null, true)")).rejects.toMatchObject({ code: "23514" });
      await expect(tenta("select public.salvar_especialidade(null, 'FIN', 'Repetida', null, true)")).rejects.toMatchObject({ code: "23505" });
      const ok = await um("select public.salvar_especialidade(null, ' engc ', 'Engenharia Clínica', 'Equipamentos', true) as r");
      expect(ok.r.ok).toBe(true);
      await um("select public.salvar_especialidade($1, null, 'Engenharia Clínica e Hospitalar', null, true)", [ok.r.id]);
      expect((await um("select codigo, nome from especialidade where id = $1", [ok.r.id]))).toEqual({
        codigo: "ENGC",
        nome: "Engenharia Clínica e Hospitalar",
      });
      await expect(banco("update especialidade set codigo = 'OUTRO' where id = $1", [ok.r.id])).rejects.toMatchObject({ hint: "codigo_permanente" });
    });
  });

  it("área só recebe especialidade ativa; desativar não mexe nas áreas que já usam", async () => {
    await cenario(async (quem) => {
      await equipe(quem);
      await um("select public.salvar_especialidade($1, null, 'Planejamento', null, false)", [ESP.PLA]);
      await quem(U.marta);
      await recusa("update area set especialidade_id = $1 where id = $2", [ESP.PLA, A.HEAL_GEPES], "especialidade_invalida");
      // GEMOD já era Planejamento: continua, e pode mudar outro campo sem trocar a especialidade.
      expect((await um("select especialidade_id from area where id = $1", [A.HEAL_GEMOD])).especialidade_id).toBe(ESP.PLA);
      await c.query("update area set nome = 'GEMOD renomeada' where id = $1", [A.HEAL_GEMOD]);
    });
  });

  it("pedido de especialidade: a administração pede, a equipe aprova (cria no catálogo) ou recusa com motivo", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const p1 = (await um("select public.pedir_especialidade($1, 'Residência Médica', 'Temos uma área só para residência.') as r", [HMTJ])).r;
      const p2 = (await um("select public.pedir_especialidade($1, 'Outra coisa', 'Pedido que será recusado no teste.') as r", [HMTJ])).r;
      expect(p1.ok && p2.ok).toBe(true);
      await quem(U.helena);
      expect(await q("select id from pedido_especialidade")).toEqual([]); // outra entidade não vê
      await equipe(quem);
      const ap = (await um("select public.responder_pedido_especialidade($1, true, 'RES', null) as r", [p1.id])).r;
      expect((await um("select codigo, nome from especialidade where id = $1", [ap.especialidade_id]))).toEqual({ codigo: "RES", nome: "Residência Médica" });
      await recusa("select public.responder_pedido_especialidade($1, false, null, 'curta')", [p2.id], "justificativa_invalida");
      await um("select public.responder_pedido_especialidade($1, false, null, 'Use a especialidade Gestão.')", [p2.id]);
      await recusa("select public.responder_pedido_especialidade($1, true, 'OUT', null)", [p2.id], "pedido_respondido");
      expect((await um("select situacao from pedido_especialidade where id = $1", [p1.id])).situacao).toBe("aprovado");
      expect((await um("select situacao from pedido_especialidade where id = $1", [p2.id])).situacao).toBe("recusado");
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("organograma", () => {
  it("corporativa só se liga a corporativa; área de unidade liga à própria unidade ou à corporativa", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      // A DIREX agora é a Diretoria Executiva (fica no topo, 2.5b1): o teste usa outra corporativa.
      const corp = (await um(
        "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, null, 'ASCOM', 'Assessoria (fictícia)') returning id",
        [HMTJ],
      )).id as string;
      await recusa("update area set ligada_a_id = $1 where id = $2", [A.HEAL_DIR, corp], "organograma_corporativa");
      await recusa("update area set ligada_a_id = $1 where id = $2", [A.HEAL_DIR, A.DIREX], "organograma_dex");
      await recusa("update area set ligada_a_id = $1 where id = $2", [A.HCRI_DIR, A.HEAL_GEFIN], "organograma_outra_unidade");
      await c.query("update area set ligada_a_id = $1 where id = $2", [A.DIREX, A.HEAL_DIR]);
      await c.query("update area set ligada_a_id = $1 where id = $2", [A.HEAL_DIR, A.HEAL_GEFIN]);
      // Outra entidade: a chave estrangeira composta recusa.
      await expect(tenta("update area set ligada_a_id = $1 where id = $2", [A.UPAN_GEFIN, A.HEAL_GEPES])).rejects.toThrow();
      const reg = await um(
        "select antes->>'ligada_a_id' as antes, depois->>'ligada_a_id' as depois from registro_administrativo where alvo_id = $1 order by id desc limit 1",
        [A.HEAL_GEFIN],
      );
      expect(reg).toEqual({ antes: null, depois: A.HEAL_DIR });
    });
  });

  it("sem ciclos, sem ligar a área desativada, e não desativa área com subordinadas ativas", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      await recusa("update area set ligada_a_id = $1 where id = $1", [A.HEAL_GEFIN], "organograma_ciclo");
      await c.query("update area set ligada_a_id = $1 where id = $2", [A.HEAL_DIR, A.HEAL_GEFIN]);
      await c.query("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEFIN, A.HEAL_GEPES]);
      await recusa("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEPES, A.HEAL_DIR], "organograma_ciclo");
      await recusa("update area set ativa = false where id = $1", [A.HEAL_GEFIN], "area_com_subordinadas");
      // Área desativada não recebe ligação (área nova, sem perfis, criada e desativada no teste).
      const nova = (await um(
        "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'TMP', 'Área temporária') returning id",
        [HMTJ, ID.unidade.HEAL],
      )).id;
      await c.query("update area set ativa = false where id = $1", [nova]);
      await recusa("update area set ligada_a_id = $1 where id = $2", [nova, A.HEAL_GAS], "organograma_superior_inativa");
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("último administrador", () => {
  it("não desativa o último administrador de entidade ativa; o procedimento emergencial da equipe registra a justificativa", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      await recusa("update perfil set ativo = false where id = $1", [PF.marta], "ultimo_administrador");
      await equipe(quem);
      expect((await q("select nome, ativo from public.administradores_da_entidade($1)", [HMTJ]))).toEqual([{ nome: "Marta Ribeiro", ativo: true }]);
      await recusa("select public.desativar_admin_emergencia($1, 'curta')", [PF.marta], "justificativa_invalida");
      expect((await um("select public.desativar_admin_emergencia($1, $2) as r", [PF.marta, JUSTIFICATIVA])).r).toEqual({ ok: true });
      const reg = await um(
        "select autor_tipo, justificativa, depois->>'ativo' as ativo from registro_administrativo where alvo_id = $1 order by id desc limit 1",
        [PF.marta],
      );
      expect(reg).toEqual({ autor_tipo: "equipe", justificativa: JUSTIFICATIVA, ativo: "false" });
      const painel = await q("select etapa, ok, detalhe from public.painel_implantacao($1) where etapa = 'administrador'", [HMTJ]);
      expect(painel).toEqual([{ etapa: "administrador", ok: false, detalhe: "pendente" }]);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("teste de catálogo (proteção complementar dos testes funcionais)", () => {
  it("permissões das tabelas: anon não tem nenhuma; authenticated nunca apaga nem trunca; tabelas da plataforma só leitura", async () => {
    // No Supabase, tabelas novas em public nascem com todas as permissões para anon e authenticated
    // (o dublê local imita isso). Cada migração precisa revogar explicitamente.
    const indevidas = await q(`
      select grantee || ' ' || table_name || ' ' || privilege_type as p from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated')
        and (grantee = 'anon' or privilege_type in ('DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'))
      order by 1`);
    expect(indevidas.map((r) => r.p)).toEqual([]);
    const plataforma = await q(`
      select table_name || ' ' || string_agg(privilege_type, ',' order by privilege_type) as p
      from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'authenticated'
        and table_name in ('equipe_liame', 'registro_administrativo', 'especialidade', 'pedido_especialidade', 'ideia', 'ente_publico', 'ente_setor')
      group by table_name order by 1`);
    expect(plataforma.map((r) => r.p)).toEqual(["ente_publico SELECT", "ente_setor SELECT", "especialidade SELECT", "ideia SELECT", "pedido_especialidade SELECT", "registro_administrativo SELECT"]);
    const funcoesAnon = await q(`
      select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1`);
    // Única exceção (2.5b1): a página do convite, antes de entrar, protegida pelo link de 256 bits.
    expect(funcoesAnon.map((r) => r.f)).toEqual(["consultar_convite(text,text)"]);
    // As funções de privado ficam fora do alcance: sem USAGE no schema, nada ali é chamável pela API.
    const usoPrivado = await um(
      "select has_schema_privilege('anon', 'privado', 'usage') as anon, has_schema_privilege('authenticated', 'privado', 'usage') as autenticado",
    );
    expect(usoPrivado.anon).toBe(false);
  });

  it("nenhuma função ou política lê perfil.ativo sem a regra central, salvo exceções justificadas", async () => {
    // Exceções: não decidem acesso de quem chama.
    const EXCECOES: Record<string, string> = {
      perfil_vigente: "é a própria regra central",
      perfil_atuante: "lê o perfil ativo só para escolher a mensagem; decide pela regra central em seguida",
      valida_perfil: "validação de dados do perfil (área e unidade ativas)",
      valida_area: "regra de estrutura: área com perfis ativos não é desativada",
      valida_unidade: "regra de estrutura: unidade com perfis ativos não é desativada",
      nome_na_entidade: "retrato do nome para o histórico, sem decidir acesso",
      solta_atribuicoes: "gatilho que solta atribuições quando o perfil sai",
      perfil_solta_atribuicoes: "gatilho que solta atribuições quando o perfil sai",
      atribuir: "confere a pessoa-alvo na área do perfil já validado pela regra central",
      assumir_processo: "confere a pessoa-alvo na área do perfil já validado pela regra central",
      equipe_sem_perfil: "separação de identidades (qualquer perfil ativo conta)",
      perfil_sem_equipe: "separação de identidades",
      protege_ultimo_admin: "último administrador (estrutura)",
      painel_implantacao: "contagem do painel, para equipe ou administração já autorizadas",
      administradores_da_entidade: "lista para a equipe, já autorizada pela regra da equipe",
      mudar_situacao_entidade: "requisito de ativação (administrador ativo)",
      pessoas_por_area: "contagem para equipe ou administração já autorizadas",
      pessoas_da_area: "lista de pessoas da área do perfil já validado pela regra central",
      resumo_implantacao: "contagem do resumo, para equipe ou administração já autorizadas",
      confirmar_administrador: "cria o perfil de administração confirmado pela equipe (não decide acesso de quem chama)",
      aceitar_convite: "cria os perfis do convite (não decide acesso de quem chama)",
    };
    const funcoes = await q(`
      select p.proname as nome from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'privado')
        and p.prosrc ~* 'public\\.perfil\\b'
        and p.prosrc ~* '\\mativo\\M'
        and p.prosrc !~* 'perfil_vigente'
      order by 1`);
    const semRegra = funcoes.map((f) => String(f.nome)).filter((n) => !(n in EXCECOES));
    expect(semRegra).toEqual([]);
    const politicas = await q(`
      select tablename, policyname from pg_policies
      where schemaname = 'public'
        and (coalesce(qual, '') ~* '\\mperfil\\M.*\\mativo\\M' or coalesce(with_check, '') ~* '\\mperfil\\M.*\\mativo\\M')`);
    expect(politicas).toEqual([]);
  });
});
