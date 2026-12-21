import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Fase 2.3 · Usabilidade: pendências da área (contadores e lista), "parado" por área e ciclo,
// colunas novas das views sem duplicar linhas nem afrouxar o RLS, busca normalizada e assumir.

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

const U = ID.usuario;
const P = ID.processo;
const A = ID.area;
const PF = ID.perfil;
const HMTJ = ID.entidade.HMTJ;

type Quem = (usuario: string, perfil?: string | null) => Promise<void>;
type Banco = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

/** Transação desfeita no fim; `quem` troca usuário e perfil em uso; `banco` age como dono. */
async function cenario(fn: (quem: Quem, banco: Banco) => Promise<void>) {
  await c.query("begin");
  try {
    let atual = false;
    const quem: Quem = async (usuario, perfil) => {
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated" })]);
      await emUso(c, perfil === undefined ? (PERFIL_PADRAO[usuario] ?? null) : perfil);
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
  await c.query("savepoint esperado");
  try {
    const r = await c.query(sql, params);
    await c.query("release savepoint esperado");
    return r;
  } catch (erro) {
    await c.query("rollback to savepoint esperado");
    throw erro;
  }
}
const recusa = (sql: string, params: unknown[], hint: string) => expect(tenta(sql, params)).rejects.toMatchObject({ hint });
const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
const um = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];

let seq = 0;
/**
 * Processo fictício da HEAL (NUP LIA-2099.9xxxxx) com prazo em `dias` a partir de hoje (fuso de
 * São Paulo) e as linhas de área pedidas. Linhas abertas, recebidas e atribuídas, salvo indicação.
 */
async function processo(
  banco: Banco,
  dias: number,
  linhas: { area: string; papel?: "providencias" | "conhecimento"; recebida?: boolean; atribuida?: string | null; abertaHa?: number; aberta?: boolean }[],
) {
  seq += 1;
  const id = `7d000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
  await banco(
    `insert into processo (id, entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo)
     values ($1, $2, $3, 'Solicitação de informações', 'Demanda fictícia de teste', $4, $5,
             least(privado.hoje(), privado.hoje() + $6::int) - 1, privado.hoje() + $6::int, 'data_fixa')`,
    [id, HMTJ, `LIA-2099.9${String(seq).padStart(5, "0")}`, ID.orgao.GEMOD, ID.unidade.HEAL, dias],
  );
  for (const l of linhas) {
    const aberta = l.aberta ?? true;
    await banco(
      `insert into processo_area (processo_id, entidade_id, area_id, papel, aberta, aberta_em, fechada_em, recebida_em, atribuida_a, atribuida_nome, atribuida_em)
       values ($1, $2, $3, $4, $5, now() - make_interval(days => $6), case when $5 then null else now() end,
               case when $7 then now() - make_interval(days => $6) end, $8,
               (select nome_exibicao from perfil where user_id = $8 limit 1), case when $8::uuid is null then null else now() end)`,
      [id, HMTJ, l.area, l.papel ?? "providencias", aberta, l.abertaHa ?? 0, l.recebida ?? true, aberta ? (l.atribuida === undefined ? U.juliana : l.atribuida) : null],
    );
  }
  return id;
}
const pend = async (perfil: string, filtro: string | null = null) =>
  await q("select * from public.pendencias($1, $2)", [perfil, filtro]);
const linhaDe = async (perfil: string, id: string) => (await pend(perfil)).find((r) => r.id === id);

// ------------------------------------------------------------------------------------------------
describe("pendências da área: contadores", () => {
  it("prazo do órgão nos limites: ontem, hoje, amanhã, D+3 e D+4", async () => {
    await cenario(async (quem, banco) => {
      const ids = {
        ontem: await processo(banco, -1, [{ area: A.HEAL_GEMOD }]),
        hoje: await processo(banco, 0, [{ area: A.HEAL_GEMOD }]),
        amanha: await processo(banco, 1, [{ area: A.HEAL_GEMOD }]),
        d3: await processo(banco, 3, [{ area: A.HEAL_GEMOD }]),
        d4: await processo(banco, 4, [{ area: A.HEAL_GEMOD }]),
      };
      await quem(U.juliana);
      const marca = async (id: string) => {
        const r = await linhaDe(PF.juliana, id);
        return { vencido: r?.vencido, hoje: r?.vence_hoje, proximos: r?.proximos };
      };
      expect(await marca(ids.ontem)).toEqual({ vencido: true, hoje: false, proximos: false });
      expect(await marca(ids.hoje)).toEqual({ vencido: false, hoje: true, proximos: false });
      expect(await marca(ids.amanha)).toEqual({ vencido: false, hoje: false, proximos: true });
      expect(await marca(ids.d3)).toEqual({ vencido: false, hoje: false, proximos: true });
      expect(await marca(ids.d4)).toEqual({ vencido: false, hoje: false, proximos: false });
      // Contadores = mesma regra da lista (o seed já tem METAS vencido na GEMOD).
      const n = await um("select * from public.pendencias_da_area($1)", [PF.juliana]);
      expect(n.vencidos).toBe((await pend(PF.juliana, "vencidos")).length);
      expect(n.vence_hoje).toBe(1);
      expect(n.proximos).toBe(2);
      expect((await pend(PF.juliana, "proximos")).map((r) => r.id).sort()).toEqual([ids.amanha, ids.d3].sort());
    });
  });

  it("conhecimento não conta em prazo nem em sem responsável, mas conta como novo", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, -2, [{ area: A.HEAL_GEMOD, papel: "conhecimento", recebida: false, atribuida: null }]);
      await quem(U.juliana);
      const r = await linhaDe(PF.juliana, id);
      expect(r).toMatchObject({ vencido: false, sem_responsavel: false, novo: true, parado: false });
    });
  });

  it("sem responsável e novos só da área do perfil", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 10, [
        { area: A.HEAL_GEMOD, atribuida: null, recebida: false },
        { area: A.HEAL_GEFIN, atribuida: U.roberto },
      ]);
      await quem(U.juliana);
      expect(await linhaDe(PF.juliana, id)).toMatchObject({ sem_responsavel: true, novo: true });
      await quem(U.roberto);
      expect(await linhaDe(PF.roberto, id)).toMatchObject({ sem_responsavel: false, novo: false });
    });
  });

  it("processo aberto em três áreas: uma linha por área, sem duplicar contadores", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, -1, [
        { area: A.HEAL_GEMOD, atribuida: U.juliana },
        { area: A.HEAL_GEFIN, atribuida: U.roberto },
        { area: A.HEAL_DIR, papel: "conhecimento", atribuida: null },
      ]);
      await quem(U.juliana);
      const controle = await q("select * from vw_controle where id = $1 and area_id = $2", [id, A.HEAL_GEMOD]);
      expect(controle.length).toBe(1);
      expect(controle[0]).toMatchObject({ atribuida_nome: "Juliana Costa", providencias_abertas: ["HMTJ/HEAL/GEFIN", "HMTJ/HEAL/GEMOD"] });
      expect((await pend(PF.juliana)).filter((r) => r.id === id).length).toBe(1);
      expect((await pend(PF.juliana, "vencidos")).filter((r) => r.id === id).length).toBe(1);
      // Na view, o processo tem uma linha por área aberta (3), nunca mais que isso.
      expect((await um("select count(*)::int as n from vw_controle where id = $1", [id])).n).toBe(3);
    });
  });

  it("aguardando retorno aparece mesmo sem o processo aberto na área; para devolver não usa o prazo do órgão", async () => {
    await cenario(async (quem, banco) => {
      // GEMOD encaminhou sem manter aberto e espera a GEFIN; a GEFIN deve devolver (vencido), prazo do órgão futuro.
      const id = await processo(banco, 8, [
        { area: A.HEAL_GEMOD, aberta: false },
        { area: A.HEAL_GEFIN, atribuida: U.roberto },
      ]);
      await banco(
        "insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data) values ($1, $2, $3, $4, privado.hoje() - 2)",
        [HMTJ, id, A.HEAL_GEMOD, A.HEAL_GEFIN],
      );
      await quem(U.juliana);
      expect(await q("select id from vw_controle where id = $1 and area_id = $2", [id, A.HEAL_GEMOD])).toEqual([]);
      expect(await linhaDe(PF.juliana, id)).toMatchObject({ aguardando: true, aguardando_de: "HMTJ/HEAL/GEFIN", papel: null, vencido: false });
      expect((await pend(PF.juliana, "aguardando")).map((r) => r.id)).toContain(id);
      await quem(U.roberto);
      const r = await linhaDe(PF.roberto, id);
      expect(r).toMatchObject({ para_devolver: true, devolver_para: "HMTJ/HEAL/GEMOD", vencido: false, vence_hoje: false, proximos: false });
      expect(r?.urgencia).toEqual(r?.devolver_data);
      expect((await pend(PF.roberto, "vencidos")).map((x) => x.id)).not.toContain(id);
    });
  });

  it("vários retornos aguardados: o mais próximo em destaque, conta os que passam do prazo e o processo conta uma vez", async () => {
    await cenario(async (quem, banco) => {
      // Prazo do órgão em 10 dias. A GEMOD espera três áreas: a mais próxima (D+2) dentro do prazo,
      // as outras (D+12 e D+15) depois dele. Só olhar o mais próximo esconderia o problema.
      const id = await processo(banco, 10, [
        { area: A.HEAL_GEMOD, aberta: false },
        { area: A.HEAL_GEFIN, atribuida: U.roberto },
        { area: A.HEAL_GEPES, atribuida: null },
        { area: A.HEAL_DITEC, atribuida: null },
      ]);
      await quem(U.juliana);
      const antes = await um("select * from public.pendencias_da_area($1)", [PF.juliana]);
      for (const [destino, dias] of [[A.HEAL_GEPES, 12], [A.HEAL_GEFIN, 2], [A.HEAL_DITEC, 15]] as const) {
        await banco(
          "insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data) values ($1, $2, $3, $4, privado.hoje() + $5::int)",
          [HMTJ, id, A.HEAL_GEMOD, destino, dias],
        );
      }
      const linhas = (await pend(PF.juliana)).filter((r) => r.id === id);
      expect(linhas).toHaveLength(1);
      expect(linhas[0]).toMatchObject({ aguardando: true, aguardando_de: "HMTJ/HEAL/GEFIN", aguardando_total: 3, aguardando_apos_prazo: 2 });
      expect(linhas[0].aguardando_data).toEqual((await um("select privado.hoje() + 2 as d")).d);
      expect(linhas[0].urgencia).toEqual(linhas[0].aguardando_data);
      expect((await pend(PF.juliana, "aguardando")).filter((r) => r.id === id)).toHaveLength(1);
      const depois = await um("select * from public.pendencias_da_area($1)", [PF.juliana]);
      expect(depois.aguardando - antes.aguardando).toBe(1);

      // Cada área destino ainda vê só o próprio retorno a devolver; nenhuma "aguarda" nada.
      await quem(U.roberto);
      expect(await linhaDe(PF.roberto, id)).toMatchObject({ para_devolver: true, devolver_para: "HMTJ/HEAL/GEMOD", aguardando: false, aguardando_total: 0, aguardando_apos_prazo: 0 });
    });
  });

  it("filtro inválido é recusado; perfil sem área não tem lista", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await recusa("select * from public.pendencias($1, 'tudo')", [PF.juliana], "filtro_invalido");
      await quem(U.marta, PF.marta);
      expect(await pend(PF.marta)).toEqual([]);
      expect(await um("select * from public.pendencias_da_area($1)", [PF.marta])).toMatchObject({ vencidos: 0, aguardando: 0 });
      await quem(U.bianca);
      expect(await pend(PF.bianca)).toEqual([]);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("parado na área", () => {
  const andamento = (banco: Banco, id: string, area: string, acao: string, diasAtras = 0) =>
    banco(
      `insert into andamento (entidade_id, processo_id, ator, user_id, area_id, ator_rotulo, acao, criado_em)
       values ($1, $2, 'usuario', $3, $4, 'teste', $5, now() - make_interval(days => $6))`,
      [HMTJ, id, U.juliana, area, acao, diasAtras],
    );

  it("ato de outra área, receber ou atribuir não reiniciam; ato relevante da área reinicia", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 20, [{ area: A.HEAL_GEMOD, abertaHa: 10 }, { area: A.HEAL_GEFIN, atribuida: U.roberto }]);
      await quem(U.juliana);
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(true);
      await andamento(banco, id, A.HEAL_GEFIN, "despacho");
      await andamento(banco, id, A.HEAL_GEMOD, "recebido");
      await andamento(banco, id, A.HEAL_GEMOD, "atribuido");
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(true);
      await andamento(banco, id, A.HEAL_GEMOD, "despacho", 3);
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(false); // 3 dias: abaixo do limiar de 4
      const controle = await um("select parado_desde from vw_controle where id = $1 and area_id = $2", [id, A.HEAL_GEMOD]);
      const desde = await um("select max(criado_em) as t from andamento where processo_id = $1 and area_id = $2 and acao = 'despacho'", [id, A.HEAL_GEMOD]);
      expect(controle.parado_desde).toEqual(desde.t);
    });
  });

  it("ato de um ciclo anterior não conta; reabrir começa um ciclo novo", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 20, [{ area: A.HEAL_GEMOD, abertaHa: 6 }]);
      await andamento(banco, id, A.HEAL_GEMOD, "despacho", 8); // antes da abertura do ciclo atual
      await quem(U.juliana);
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(true);
      // Fecha e reabre pela função: ciclo novo, aberta_em = agora.
      await banco("update processo_area set aberta = false, fechada_em = now() where processo_id = $1", [id]);
      await um("select public.reabrir($1, $2)", [PF.juliana, id]);
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(false);
    });
  });
});

// Regressões do Codex (1ª auditoria do PR #6): um ciclo novo com a linha ainda aberta não renova
// aberta_em; o "parado" tem de contar da entrada do ciclo atual (evento_area), não da abertura antiga.
describe("parado na área: ciclo novo com a linha já aberta", () => {
  const cicloDe = async (id: string, area: string) =>
    (await um("select ciclo, aberta_em, recebida_em from processo_area where processo_id = $1 and area_id = $2", [id, area]));

  it("devolução à área que manteve o processo aberto: chega nova, não parada", async () => {
    await cenario(async (quem, banco) => {
      // Diretoria aberta há 6 dias; GEFIN deve devolver a ela.
      const id = await processo(banco, 20, [
        { area: A.HEAL_DIR, abertaHa: 6, atribuida: U.carlos },
        { area: A.HEAL_GEFIN, atribuida: U.roberto },
      ]);
      await banco(
        `insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data, criado_por)
         values ($1, $2, $3, $4, privado.hoje() + 3, $5)`,
        [HMTJ, id, A.HEAL_DIR, A.HEAL_GEFIN, U.carlos],
      );
      await quem(U.carlos);
      expect((await linhaDe(PF.carlos, id))?.parado).toBe(true);
      await quem(U.roberto);
      await um("select public.tramitar($1, $2, $3, null, false)", [PF.roberto, id, [A.HEAL_DIR]]);
      const linha = await cicloDe(id, A.HEAL_DIR);
      expect(linha.ciclo).toBe(2);
      // aberta_em continua antiga (a linha nunca fechou): é exatamente o caso do bug.
      expect(Date.now() - new Date(linha.aberta_em as string).getTime()).toBeGreaterThan(5 * 86_400_000);
      await quem(U.carlos);
      const r = await linhaDe(PF.carlos, id);
      expect(r).toMatchObject({ novo: true, parado: false });
      const controle = await um("select parado_desde from vw_controle where id = $1 and area_id = $2", [id, A.HEAL_DIR]);
      expect(Date.now() - new Date(controle.parado_desde as string).getTime()).toBeLessThan(60_000);
    });
  });

  it("conhecimento que vira providências: o ciclo de providências começa agora", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 20, [
        { area: A.HEAL_GEMOD, papel: "conhecimento", abertaHa: 6 },
        { area: A.HEAL_GEFIN, atribuida: U.roberto },
      ]);
      await quem(U.roberto);
      await um("select public.tramitar($1, $2, $3, null, true)", [PF.roberto, id, [A.HEAL_GEMOD]]);
      const linha = await cicloDe(id, A.HEAL_GEMOD);
      expect(linha.ciclo).toBe(2);
      await quem(U.juliana);
      expect(await linhaDe(PF.juliana, id)).toMatchObject({ papel: "providencias", novo: true, parado: false });
    });
  });

  it("redistribuição para uma área que já participava (conhecimento): não nasce parada", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 20, [
        { area: A.HEAL_GEMOD, papel: "conhecimento", abertaHa: 6 },
        { area: A.HEAL_GEFIN, atribuida: U.roberto, abertaHa: 6 },
      ]);
      await quem(U.marta, PF.marta);
      await um("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_GEFIN, A.HEAL_GEMOD]);
      expect((await cicloDe(id, A.HEAL_GEMOD)).ciclo).toBe(2);
      await quem(U.juliana);
      expect(await linhaDe(PF.juliana, id)).toMatchObject({ papel: "providencias", parado: false });
    });
  });

  it("fechar e reabrir normalmente: ciclo novo e relógio zerado (como antes)", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 20, [{ area: A.HEAL_GEMOD, abertaHa: 6 }]);
      await quem(U.juliana);
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(true);
      await um("select public.concluir_na_area($1, $2)", [PF.juliana, id]);
      await um("select public.reabrir($1, $2)", [PF.juliana, id]);
      expect((await cicloDe(id, A.HEAL_GEMOD)).ciclo).toBe(2);
      expect((await linhaDe(PF.juliana, id))?.parado).toBe(false);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("perfis e visibilidade", () => {
  it("dois perfis: contagens diferentes por perfil; sem cabeçalho recusa; perfil único funciona sem cabeçalho", async () => {
    await cenario(async (quem, banco) => {
      await processo(banco, -1, [{ area: A.DIREX }]);
      await quem(U.marta, PF.marta_direx);
      expect((await um("select * from public.pendencias_da_area($1)", [PF.marta_direx])).vencidos).toBe(1);
      await quem(U.marta, PF.marta);
      expect((await um("select * from public.pendencias_da_area($1)", [PF.marta])).vencidos).toBe(0);
      await quem(U.marta, null);
      await recusa("select * from public.pendencias_da_area($1)", [PF.marta_direx], "perfil_nao_selecionado");
      await quem(U.marta, PF.marta);
      await recusa("select * from public.pendencias($1)", [PF.marta_direx], "perfil_divergente");
      await quem(U.roberto, null);
      expect(Array.isArray(await pend(PF.roberto))).toBe(true);
    });
  });

  it("monitor continua vendo só as unidades atribuídas (colunas novas não ampliam linhas)", async () => {
    await cenario(async (quem) => {
      await quem(U.bianca);
      const ids = (await q("select distinct id from vw_controle")).map((r) => r.id);
      expect(ids).toContain(P.METAS);
      expect(ids).not.toContain(P.UPAS);
      expect(ids).not.toContain(P.FAUR);
      expect((await q("select id from vw_processo where id = $1", [P.UPAS])).length).toBe(0);
    });
  });

  it("outra área não lê as pendências da GEMOD com o próprio perfil nem com o perfil alheio", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      await recusa("select * from public.pendencias($1)", [PF.juliana], "sem_permissao");
      expect((await pend(PF.roberto)).map((r) => r.id)).not.toContain(P.METAS);
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Insere mais de 1.000 registros: no runner do CI leva de 3 a 5 s; margem própria para não falhar por lentidão.
describe("listas grandes e Controle combinado", { timeout: 20_000 }, () => {
  const N = 1105;
  async function muitos(banco: Banco) {
    await banco(
      `insert into processo (id, entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo)
       select ('7c000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, 'LIA-2098.' || lpad(n::text, 6, '0'),
              'Solicitação de informações', 'Demanda fictícia ' || n, $2, $3, privado.hoje() - 30,
              privado.hoje() + (n % 3) - 1, 'data_fixa'
       from generate_series(1, $4::int) n`,
      [HMTJ, ID.orgao.GEMOD, ID.unidade.HEAL, N],
    );
    await banco(
      `insert into processo_area (processo_id, entidade_id, area_id, papel, recebida_em, atribuida_a, atribuida_nome, atribuida_em)
       select ('7c000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, $2, 'providencias', now(),
              case when n % 2 = 0 then $3::uuid end, case when n % 2 = 0 then 'Juliana Costa' end, case when n % 2 = 0 then now() end
       from generate_series(1, $4::int) n`,
      [HMTJ, A.HEAL_GEMOD, U.juliana, N],
    );
  }

  it("mais de 1.000 processos: contagens no banco e última página da lista", async () => {
    await cenario(async (quem, banco) => {
      await muitos(banco);
      await quem(U.juliana);
      const n = await um("select * from public.pendencias_da_area($1)", [PF.juliana]);
      // prazo = hoje + (n % 3) - 1: n%3=0 vencido, 1 hoje, 2 amanhã. Mais METAS (vencido, do seed).
      const conta = (resto: number) => Array.from({ length: N }, (_, i) => i + 1).filter((x) => x % 3 === resto).length;
      expect(n.vencidos).toBe(conta(0) + 1);
      expect(n.vence_hoje).toBe(conta(1));
      expect(n.proximos).toBe(conta(2));
      expect(n.sem_responsavel).toBe(Math.ceil(N / 2));
      const total = (await um("select count(*)::int as n from public.pendencias($1, 'vence_hoje')", [PF.juliana])).n;
      expect(total).toBe(conta(1));
      const ultima = await q("select nup from public.pendencias($1, 'vence_hoje') order by urgencia, nup, id offset $2 limit 50", [
        PF.juliana,
        Math.floor((total - 1) / 50) * 50,
      ]);
      expect(ultima.length).toBe(total % 50 || 50);
      expect(ultima.at(-1)?.nup).toBe(`LIA-2098.${String([...Array(N).keys()].map((i) => i + 1).filter((x) => x % 3 === 1).at(-1)).padStart(6, "0")}`);
    });
  });

  it("Controle: marcador + situação do prazo + atribuição + paginação combinados", async () => {
    await cenario(async (quem, banco) => {
      await muitos(banco);
      await quem(U.juliana);
      const m = (await um("select public.criar_marcador($1, 'Lote', 'azul') as id", [PF.juliana])).id;
      await banco(
        `insert into processo_marcador (entidade_id, processo_id, area_id, marcador_id, marcado_por)
         select $1, ('7c000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $2, $3, $4 from generate_series(1, $5::int) n`,
        [HMTJ, A.HEAL_GEMOD, m, U.juliana, N],
      );
      const filtro = "from public.controle_com_marcador($1, $2) c where c.area_id = $3 and c.prazo < privado.hoje() and c.atribuida_a = $4";
      const esperado = Array.from({ length: N }, (_, i) => i + 1).filter((x) => x % 3 === 0 && x % 2 === 0);
      expect((await um(`select count(*)::int as n ${filtro}`, [PF.juliana, m, A.HEAL_GEMOD, U.juliana])).n).toBe(esperado.length);
      const ultima = await q(`select c.nup, c.providencias_abertas, c.parado_desde ${filtro} order by c.prazo, c.nup offset $5 limit 50`, [
        PF.juliana,
        m,
        A.HEAL_GEMOD,
        U.juliana,
        Math.floor((esperado.length - 1) / 50) * 50,
      ]);
      expect(ultima.at(-1)?.nup).toBe(`LIA-2098.${String(esperado.at(-1)).padStart(6, "0")}`);
      // A função que devolve o tipo da vw_controle traz as colunas novas.
      expect(ultima[0]?.providencias_abertas).toEqual(["HMTJ/HEAL/GEMOD"]);
      expect(ultima[0]?.parado_desde).toBeTruthy();
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("busca normalizada", () => {
  const chave = async (t: string | null) => (await um("select privado.chave_busca($1) as k", [t])).k;

  // Mesmos exemplos do teste de unidade de chaveBusca (src/lib/busca.test.ts).
  const { casos } = JSON.parse(
    readFileSync(fileURLToPath(new URL("../fixtures/chave-busca.json", import.meta.url)), "utf8"),
  ) as { casos: [string | null, string | null][] };

  it("chave igual à do app nos exemplos compartilhados, com qualquer configuração regional", async () => {
    for (const [termo, esperado] of casos) {
      expect(await chave(termo), JSON.stringify(termo)).toBe(esperado);
      // Ordenação/caixa "C" (sem regras regionais): o Codex viu "Ç" sumir com lower() nela.
      expect((await um('select privado.chave_busca($1::text collate "C") as k', [termo])).k, `C: ${JSON.stringify(termo)}`).toBe(esperado);
    }
  });

  it("tabela do plano: número do documento e NUP com e sem pontuação", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const acha = async (termo: string) => {
        const k = await chave(termo);
        if (!k) return [];
        return (
          await q("select id from vw_processo where nup_busca like '%' || $1 || '%' or numero_busca like '%' || $1 || '%'", [k])
        ).map((r) => r.id);
      };
      for (const t of ["2184/2026", "21842026", "2.184/2026", "2184", "LIA2026000412", "lia-2026.000412", "2026000412"]) {
        expect(await acha(t), t).toContain(P.METAS);
      }
      expect(await acha("2184/2025")).not.toContain(P.METAS);
      expect(await acha("./")).toEqual([]);
      // Campo nulo não quebra nem casa.
      expect(await q("select id from vw_processo where numero_busca is null and numero_busca like '%2184%'")).toEqual([]);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("assumir processo", () => {
  it("só sem responsável; quem chega depois recebe o nome de quem assumiu; a própria pessoa não muda nada", async () => {
    await cenario(async (quem, banco) => {
      const id = await processo(banco, 10, [{ area: A.HEAL_GEMOD, atribuida: null }]);
      const outro = (await banco(
        "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto Lima') returning id",
        [U.roberto, HMTJ, ID.unidade.HEAL, A.HEAL_GEMOD],
      )).rows[0]!.id as string;
      await quem(U.juliana);
      await um("select public.assumir_processo($1, $2)", [PF.juliana, id]);
      expect((await um("select atribuida_a from processo_area where processo_id = $1", [id])).atribuida_a).toBe(U.juliana);
      const antes = (await um("select count(*)::int as n from andamento where processo_id = $1 and acao = 'atribuido'", [id])).n;
      await um("select public.assumir_processo($1, $2)", [PF.juliana, id]); // já é dela: nada muda
      expect((await um("select count(*)::int as n from andamento where processo_id = $1 and acao = 'atribuido'", [id])).n).toBe(antes);
      await quem(U.roberto, outro);
      await expect(tenta("select public.assumir_processo($1, $2)", [outro, id])).rejects.toMatchObject({
        hint: "ja_atribuido",
        detail: "Juliana Costa",
        message: "Este processo acabou de ser assumido por Juliana Costa.",
      });
      expect((await um("select atribuida_a from processo_area where processo_id = $1", [id])).atribuida_a).toBe(U.juliana);
      // Reatribuir de propósito continua sendo atribuir.
      await um("select public.atribuir($1, $2, $3)", [outro, id, U.roberto]);
      expect((await um("select atribuida_a from processo_area where processo_id = $1", [id])).atribuida_a).toBe(U.roberto);
    });
  });

  it("recusa conhecimento, processo não aberto na área e processo concluído", async () => {
    await cenario(async (quem, banco) => {
      const conhecimento = await processo(banco, 10, [{ area: A.HEAL_GEMOD, papel: "conhecimento", atribuida: null }]);
      const fechado = await processo(banco, 10, [{ area: A.HEAL_GEMOD, aberta: false, atribuida: null }]);
      const concluido = await processo(banco, 10, [{ area: A.HEAL_GEMOD, atribuida: null }]);
      await banco("update processo set concluido_em = privado.hoje() where id = $1", [concluido]);
      await quem(U.juliana);
      await recusa("select public.assumir_processo($1, $2)", [PF.juliana, conhecimento], "so_providencias");
      await recusa("select public.assumir_processo($1, $2)", [PF.juliana, fechado], "nao_aberto_na_area");
      await recusa("select public.assumir_processo($1, $2)", [PF.juliana, concluido], "processo_concluido");
      await quem(U.marta, null);
      await recusa("select public.assumir_processo($1, $2)", [PF.marta_direx, conhecimento], "perfil_nao_selecionado");
    });
  });
});
