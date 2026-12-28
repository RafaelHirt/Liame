import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Caixa sem ninguém não recebe (docs/PLANO-caixa-sem-ninguem.md, seção 8): resolução, quem conta,
// duplicidade, disponibilidade parcial, devolução, conclusão, caixa máxima, competência de resposta,
// painel e concorrência com duas sessões. As caixas vazias são criadas (ou esvaziadas) no próprio
// teste; tudo é desfeito no fim.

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
const HEAL = ID.unidade.HEAL;
const HCRI = ID.unidade.HCRI;
const EQUIPE = "50000000-0000-4000-8000-000000000009"; // implantacao@liame.test (seed)

type Quem = (usuario: string, perfil?: string | null, aal?: "aal1" | "aal2") => Promise<void>;
async function cenario(fn: (quem: Quem) => Promise<void>) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await fn(async (usuario, perfil, aal = "aal1") => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated", aal })]);
      await emUso(c, perfil === undefined ? (PERFIL_PADRAO[usuario] ?? null) : perfil);
    });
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

/** Como o dono do banco, no meio do cenário (preparação e conferência fora do RLS). */
async function dono(sql: string, params: unknown[] = []) {
  await c.query("reset role");
  const r = await c.query(sql, params); // em erro, a transação já abortou: o erro original sobe
  await c.query("set local role authenticated");
  return r.rows;
}
const esvaziar = (area: string) => dono("update perfil set ativo = false where area_id = $1 and ativo", [area]);
async function novaArea(sigla: string, unidade: string | null, ligada: string | null = null) {
  return (await dono("insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, $3, $4, $5) returning id",
    [HMTJ, unidade, sigla, `Caixa ${sigla}`, ligada]))[0].id as string;
}
async function lotar(usuario: string, area: string, unidade: string | null, nome = "Pessoa fictícia") {
  return (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, $5) returning id",
    [usuario, HMTJ, unidade, area, nome]))[0].id as string;
}
async function resolver(areas: string[], simular = false) {
  const r = await dono("select pretendida, efetiva, motivo from privado.resolver_caixas($1, $2::uuid[], $3)", [HMTJ, areas, simular]);
  return Object.fromEntries(r.map((x) => [x.pretendida, { efetiva: x.efetiva, motivo: x.motivo }]));
}
const abertas = async (processo: string) =>
  (await dono(
    `select va.caminho || ':' || pa.papel as l from processo_area pa join vw_area va on va.id = pa.area_id
     where pa.processo_id = $1 and pa.aberta order by 1`, [processo])).map((r) => r.l as string);
const linha = async (processo: string, area: string) =>
  (await dono("select aberta, papel, substitui_area_id from processo_area where processo_id = $1 and area_id = $2", [processo, area]))[0];
const ultimo = async (processo: string, acao: string) =>
  (await dono("select detalhe from andamento where processo_id = $1 and acao = $2 order by criado_em desc, ordem desc limit 1", [processo, acao]))[0]?.detalhe;

let hoje: string;
const dia = (n: number) => new Date(Date.parse(`${hoje}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
beforeAll(async () => {
  hoje = (await c.query("select privado.hoje()::text as d")).rows[0].d;
});

const TRAMITAR = "select public.tramitar($1, $2, $3::uuid[], null, $4, $5) as r";
const AUTUAR = `select public.autuar($1, $2, $3, 'Solicitação de informações', 'Assunto de teste', null, 'Ofício nº 1/2026',
  'Texto fictício do documento recebido.', null, 'corridos', 10, null, $4::uuid[], null) as id`;

describe("regra única de resolução (seção 2)", () => {
  it("própria área, subida de um e de vários níveis, diretoria, caixa máxima e cadeia toda vazia", async () => {
    await cenario(async () => {
      const x1 = await novaArea("X1", HEAL, A.HEAL_GEFIN);
      const x2 = await novaArea("X2", HEAL, x1);
      expect(await resolver([A.HEAL_GEMOD, x1, x2])).toEqual({
        [A.HEAL_GEMOD]: { efetiva: A.HEAL_GEMOD, motivo: "propria" },
        [x1]: { efetiva: A.HEAL_GEFIN, motivo: "superior" },
        [x2]: { efetiva: A.HEAL_GEFIN, motivo: "superior" },
      });
      await esvaziar(A.HEAL_GEFIN);
      expect((await resolver([x2]))[x2]).toEqual({ efetiva: A.HEAL_DIR, motivo: "diretoria" });
      await esvaziar(A.HEAL_DIR);
      expect((await resolver([x2]))[x2]).toEqual({ efetiva: A.DIREX, motivo: "caixa_maxima" });
      await esvaziar(A.DIREX);
      expect((await resolver([x2]))[x2]).toEqual({ efetiva: null, motivo: "sem_destino" });
    });
  });

  it("a subida nunca vai para área irmã nem passa da diretoria; área de outra entidade não resolve", async () => {
    await cenario(async () => {
      // A GEMOD (irmã, com gente) não recebe o que era da X1; a diretoria vazia não sobe para a DIREX
      // pela ligação: a DIREX só entra como caixa máxima.
      const x1 = await novaArea("X1", HEAL, A.HEAL_DIR);
      await esvaziar(A.HEAL_DIR);
      expect((await resolver([x1]))[x1]).toEqual({ efetiva: A.DIREX, motivo: "caixa_maxima" });
      expect(await resolver([A.UPAN_GEFIN])).toEqual({});
    });
  });

  it("Corporativo: sobe pela cadeia corporativa, vai à Diretoria Executiva e depois à caixa máxima do Corporativo", async () => {
    await cenario(async (quem) => {
      const cj = await novaArea("CJ", null, A.DIREX);
      expect((await resolver([cj]))[cj]).toEqual({ efetiva: A.DIREX, motivo: "superior" });
      const cm = await novaArea("CM", null, A.DIREX);
      await lotar(U.roberto, cm, null);
      await quem(U.marta);
      expect((await c.query("select public.definir_caixa_maxima($1, null, $2) as r", [HMTJ, cm])).rows[0].r).toEqual({ ok: true });
      await esvaziar(A.DIREX);
      expect((await resolver([cj]))[cj]).toEqual({ efetiva: cm, motivo: "caixa_maxima" });
    });
  });

  it("diretoria vazia, superior corporativo ocupado e caixa máxima personalizada: prevalece a caixa máxima", async () => {
    await cenario(async (quem) => {
      const corp = await novaArea("CORP", null, A.DIREX);
      await lotar(U.roberto, corp, null);
      const jur = await novaArea("JUR", null, A.DIREX);
      await lotar(U.juliana, jur, null);
      const x = await novaArea("XX", HEAL, corp);
      await quem(U.marta);
      await c.query("select public.definir_caixa_maxima($1, $2, $3)", [HMTJ, HEAL, jur]);
      await esvaziar(A.HEAL_DIR);
      expect((await resolver([x]))[x]).toEqual({ efetiva: jur, motivo: "caixa_maxima" });
      // Caixa máxima desativada depois: nenhum redirecionamento silencioso para a Diretoria Executiva.
      await esvaziar(jur);
      await dono("update area set ativa = false where id = $1", [jur]);
      expect((await resolver([x]))[x]).toEqual({ efetiva: null, motivo: "sem_destino" });
    });
  });

  it("consulta agrupada com muitas áreas: uma chamada resolve 300 caixas encadeadas", async () => {
    await cenario(async () => {
      const ids = (await dono(
        `with recursive s(i) as (select 1 union all select i + 1 from s where i < 300)
         insert into area (entidade_id, unidade_id, sigla, nome) select $1, $2, 'Q' || i, 'Caixa ' || i from s returning id`,
        [HMTJ, HEAL])).map((r) => r.id as string);
      await dono("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEFIN, ids[0]]);
      for (let i = 1; i < 20; i++) await dono("update area set ligada_a_id = $1 where id = $2", [ids[i - 1], ids[i]]);
      // Uma chamada só resolve as 300 caixas (o que o teste garante). O limite de tempo é uma
      // proteção contra regressão grosseira (ex.: uma consulta por caixa); a máquina do CI do
      // GitHub é mais lenta e varia (3,1 s a 3,6 s nas últimas execuções), então lá a folga é maior.
      const limite = process.env.CI ? 10_000 : 3000;
      const inicio = Date.now();
      const r = await resolver(ids);
      expect(Date.now() - inicio).toBeLessThan(limite);
      // Todas as 300 voltam, cada uma com o destino certo: as 20 encadeadas sobem até a GEFIN; as
      // outras 280, soltas, vão para a diretoria.
      expect(Object.keys(r)).toHaveLength(300);
      ids.forEach((id, i) =>
        expect(r[id], `caixa ${i}`).toEqual(i < 20 ? { efetiva: A.HEAL_GEFIN, motivo: "superior" } : { efetiva: A.HEAL_DIR, motivo: "diretoria" }),
      );
    });
    // Tempo do próprio Vitest (padrão 5 s): no CI, folga para criar as caixas, consultar (até 10 s)
    // e desfazer a transação.
  }, process.env.CI ? 15_000 : undefined);
});

describe("quem conta como alguém (seção 1)", () => {
  it("perfil operacional ativo e lotado conta na hora; inativo, transferido ou de outra área não conta", async () => {
    await cenario(async () => {
      const q = await novaArea("QQ", HEAL);
      const pf = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao, ativo) values ($1, $2, 'area', $3, $4, 'Roberto Lima', false) returning id",
        [U.roberto, HMTJ, HEAL, q]))[0].id;
      expect((await resolver([q]))[q].motivo).toBe("diretoria");
      await dono("update perfil set ativo = true where id = $1", [pf]);
      expect((await resolver([q]))[q]).toEqual({ efetiva: q, motivo: "propria" });
      // Transferência do último servidor esvazia a caixa.
      await dono("update perfil set area_id = $1 where id = $2", [A.HEAL_GEPES, pf]);
      expect((await resolver([q]))[q].motivo).toBe("diretoria");
      // Administração sem lotação na área e monitora não contam (perfis sem área).
      expect(await dono("select count(*)::int as n from privado.areas_com_alguem(array[$1]::uuid[])", [q])).toEqual([{ n: 0 }]);
    });
  });

  it("entidade suspensa: ninguém recebe; em implantação, só a simulação conta os perfis", async () => {
    await cenario(async () => {
      await dono("select set_config('liame.mudando_situacao', $1, true)", [HMTJ]); // como a função da equipe
      await dono("update entidade set situacao = 'suspensa' where id = $1", [HMTJ]);
      expect((await resolver([A.HEAL_GEMOD]))[A.HEAL_GEMOD].motivo).toBe("sem_destino");
      await dono("update entidade set situacao = 'implantacao' where id = $1", [HMTJ]);
      expect((await resolver([A.HEAL_GEMOD]))[A.HEAL_GEMOD].motivo).toBe("sem_destino");
      expect((await resolver([A.HEAL_GEMOD], true))[A.HEAL_GEMOD]).toEqual({ efetiva: A.HEAL_GEMOD, motivo: "propria" });
    });
  });
});

describe("tramitar com a resolução (seção 3)", () => {
  it("duas caixas vazias com o mesmo superior: uma única entrega e um único retorno, com o histórico estruturado", async () => {
    await cenario(async (quem) => {
      const e1 = await novaArea("E1", HEAL, A.HEAL_GEFIN);
      const e2 = await novaArea("E2", HEAL, A.HEAL_GEFIN);
      await quem(U.juliana);
      const r = (await c.query(TRAMITAR, [PF.juliana, P.METAS, [e1, e2], false, dia(5)])).rows[0].r;
      expect(r).toMatchObject({ entregues: ["HMTJ/HEAL/GEFIN"], nao_entregues: [], origem_aberta: false });
      expect(r.redirecionados).toHaveLength(2);
      expect(await abertas(P.METAS)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEFIN:providencias"]);
      expect(await dono("select count(*)::int as n from retorno_programado where processo_id = $1 and situacao = 'pendente'", [P.METAS])).toEqual([{ n: 1 }]);
      expect((await linha(P.METAS, A.HEAL_GEFIN)).substitui_area_id).toBe(e1);
      const d = await ultimo(P.METAS, "tramitado");
      expect(d.redirecionamentos[0]).toMatchObject({
        pretendida: { id: e1, sigla: "E1", caminho: "HMTJ/HEAL/E1" },
        efetiva: { id: A.HEAL_GEFIN, caminho: "HMTJ/HEAL/GEFIN" },
        motivo: "superior", participacao: "providencias",
      });
      // Mudar o organograma depois não altera a leitura do histórico.
      await dono("update area set sigla = 'E1NOVA', nome = 'Outro nome' where id = $1", [e1]);
      expect((await ultimo(P.METAS, "tramitado")).redirecionamentos[0].pretendida.caminho).toBe("HMTJ/HEAL/E1");
    });
  });

  it("vários destinos, um indisponível: entrega o possível, sem retorno para quem não recebeu, e a origem continua aberta", async () => {
    await cenario(async (quem) => {
      const e3 = await novaArea("E3", HEAL);
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.DIREX);
      await quem(U.juliana);
      const r = (await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN, e3], false, dia(5)])).rows[0].r;
      expect(r).toMatchObject({ entregues: ["HMTJ/HEAL/GEFIN"], nao_entregues: ["HMTJ/HEAL/E3"], origem_aberta: true });
      expect(await abertas(P.METAS)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEFIN:providencias", "HMTJ/HEAL/GEMOD:providencias"]);
      expect(await dono("select area_destino_id from retorno_programado where processo_id = $1 and situacao = 'pendente'", [P.METAS]))
        .toEqual([{ area_destino_id: A.HEAL_GEFIN }]);
      // O painel mostra o envio que não pôde ser entregue.
      await quem(U.marta);
      const naoEntregues = async () => (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p.nao_entregues;
      expect((await naoEntregues()).itens).toEqual([expect.objectContaining({
        processo_id: P.METAS, pretendidas: [expect.objectContaining({ id: e3 })],
      })]);
      // Uma movimentação posterior não esconde a pendência (I2): ela é por processo e destino.
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GAS], true, null]);
      await quem(U.marta);
      expect((await naoEntregues()).total).toBe(1);
      // Resolvida quando o destino passa a receber e recebe.
      await lotar(U.roberto, e3, HEAL);
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [e3], true, null]);
      await quem(U.marta);
      expect(await naoEntregues()).toMatchObject({ itens: [], total: 0 });
    });
  });

  it("reauditoria I2 e I3: passagem só para ciência não resolve a providência pendente; o filtro inclui a unidade só com pendências", async () => {
    await cenario(async (quem) => {
      const e8 = await novaArea("E8", HEAL);
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.DIREX);
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [e8], true, null]);
      // O envio frustrado fica uma hora no passado (na mesma transação, now() não anda).
      await dono(`set local session_replication_role = replica;
        update andamento set criado_em = criado_em - interval '1 hour' where processo_id = '${P.METAS}' and acao = 'tramitado';
        set local session_replication_role = origin;`);
      await quem(U.marta);
      const painel = async (unidade: string | null = null) =>
        (await c.query("select public.painel_caixas($1, $2) as p", [HMTJ, unidade])).rows[0].p;
      expect((await painel()).resumo_nao_entregues).toEqual([{ id: HEAL, sigla: "HEAL", total: 1 }]);
      // Filtro em outra unidade: a lista fica vazia, mas a unidade com pendência continua no filtro.
      const outra = await painel(HCRI);
      expect(outra.nao_entregues.total).toBe(0);
      expect(outra.resumo_nao_entregues).toEqual([{ id: HEAL, sigla: "HEAL", total: 1 }]);
      // A caixa passa a ter alguém e recebe só para ciência: a providência continua pendente.
      await lotar(U.roberto, e8, HEAL);
      await dono("select privado.abrir_na_area(p, $2, 'conhecimento') from processo p where p.id = $1", [P.METAS, e8]);
      expect((await linha(P.METAS, e8)).papel).toBe("conhecimento");
      expect((await painel()).nao_entregues.total).toBe(1);
      // Recebe para providências: resolvida.
      await dono("select privado.abrir_na_area(p, $2, 'providencias') from processo p where p.id = $1", [P.METAS, e8]);
      expect((await linha(P.METAS, e8)).papel).toBe("providencias");
      expect(await painel()).toMatchObject({ nao_entregues: { total: 0 }, resumo_nao_entregues: [] });
    });
  });

  it("superior igual ao remetente: não fecha a última participação; nenhum destino possível não é erro", async () => {
    await cenario(async (quem) => {
      const e4 = await novaArea("E4", HEAL, A.HEAL_GEMOD);
      await quem(U.juliana);
      const r = (await c.query(TRAMITAR, [PF.juliana, P.METAS, [e4], false, null])).rows[0].r;
      expect(r).toMatchObject({ entregues: [], origem_aberta: true });
      expect((await linha(P.METAS, A.HEAL_GEMOD)).aberta).toBe(true);
      // Escolher só quem já tem o processo continua sendo recusado, como antes.
      await recusa(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEMOD], false, null], "sem_destino");
    });
  });

  it("devolução para caixa que esvaziou: o retorno é cumprido e a caixa de cima recebe; autocobrança não existe", async () => {
    await cenario(async (quem) => {
      // MANUTENCAO: a HEAL/GEFIN deve retorno à HEAL/DIR, que fica sem ninguém.
      await esvaziar(A.HEAL_DIR);
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.MANUTENCAO, [A.HEAL_DIR], false, null]);
      expect(await dono("select situacao from retorno_programado where processo_id = $1", [P.MANUTENCAO])).toEqual([{ situacao: "devolvido" }]);
      expect(await linha(P.MANUTENCAO, A.DIREX)).toEqual({ aberta: true, papel: "providencias", substitui_area_id: A.HEAL_DIR });
      expect((await ultimo(P.MANUTENCAO, "tramitado")).retornos_cumpridos).toEqual([expect.objectContaining({
        solicitante: expect.objectContaining({ id: A.HEAL_DIR }), recebido_por: expect.objectContaining({ id: A.DIREX }), motivo: "caixa_maxima",
      })]);
    });
    await cenario(async (quem) => {
      // Quem pediu o retorno ficou vazio e a caixa de cima é a própria área que devolve.
      const aa = await novaArea("AA", HEAL, A.HEAL_GEMOD);
      await dono("insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data) values ($1, $2, $3, $4, $5)",
        [HMTJ, P.METAS, aa, A.HEAL_GEMOD, dia(5)]);
      await quem(U.juliana);
      const r = (await c.query(TRAMITAR, [PF.juliana, P.METAS, [aa], false, null])).rows[0].r;
      expect(r).toMatchObject({ entregues: [], origem_aberta: true });
      expect(await dono("select situacao from retorno_programado where processo_id = $1 and area_origem_id = $2", [P.METAS, aa]))
        .toEqual([{ situacao: "devolvido" }]);
      expect(await dono("select ciclo from processo_area where processo_id = $1 and area_id = $2", [P.METAS, A.HEAL_GEMOD])).toEqual([{ ciclo: 1 }]);
    });
  });

  it("reauditoria I4: segunda devolução no lugar da mesma caixa mantém a marca de substituição", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR);
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.MANUTENCAO, [A.HEAL_DIR], false, null]);
      expect(await linha(P.MANUTENCAO, A.DIREX)).toEqual({ aberta: true, papel: "providencias", substitui_area_id: A.HEAL_DIR });
      // A GEFIN recebe de novo e volta a dever retorno à diretoria vazia; a DIREX continua aberta.
      await dono("select privado.abrir_na_area(p, $2, 'providencias') from processo p where p.id = $1", [P.MANUTENCAO, A.HEAL_GEFIN]);
      await dono("insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data) values ($1, $2, $3, $4, $5)",
        [HMTJ, P.MANUTENCAO, A.HEAL_DIR, A.HEAL_GEFIN, dia(5)]);
      const antes = (await dono("select ciclo from processo_area where processo_id = $1 and area_id = $2", [P.MANUTENCAO, A.DIREX]))[0].ciclo;
      await c.query(TRAMITAR, [PF.roberto, P.MANUTENCAO, [A.HEAL_DIR], false, null]);
      expect(await dono("select ciclo, substitui_area_id from processo_area where processo_id = $1 and area_id = $2", [P.MANUTENCAO, A.DIREX]))
        .toEqual([{ ciclo: antes + 1, substitui_area_id: A.HEAL_DIR }]);
    });
  });

  it("redistribuir exige destino com alguém", async () => {
    await cenario(async (quem) => {
      const vazia = await novaArea("VZ", HEAL);
      await quem(U.marta);
      await recusa("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_GEFIN, vazia], "destino_sem_pessoas");
    });
  });
});

describe("autuação e conclusão (seção 3)", () => {
  it("ciência e providência na mesma caixa: prevalece a providência; cadeia toda vazia: fica na área que iniciou", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_GAS); // a ciência da GAS sobe para a diretoria, que já recebe providências
      await quem(U.juliana);
      const id = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [A.HEAL_DIR]])).rows[0].id;
      expect(await abertas(id)).toEqual(["HMTJ/HEAL/DIR:providencias"]);
      expect((await ultimo(id, "encaminhado")).redirecionamentos).toEqual([expect.objectContaining({
        pretendida: expect.objectContaining({ id: A.HEAL_GAS }), efetiva: expect.objectContaining({ id: A.HEAL_DIR }), participacao: "conhecimento",
      })]);
    });
    await cenario(async (quem) => {
      const e5 = await novaArea("E5", HEAL);
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.DIREX);
      await quem(U.juliana);
      const id = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [e5]])).rows[0].id;
      // A ciência da diretoria vazia não tem destinatário: registra e segue.
      expect(await abertas(id)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEMOD:providencias"]);
      expect(await ultimo(id, "encaminhado")).toMatchObject({ ficou_na_origem: true });
    });
  });

  it("autuação parcial: uma providência sem destino mantém a área que iniciou aberta (I1); ciência sozinha não", async () => {
    await cenario(async (quem) => {
      const e5 = await novaArea("E5", HEAL);
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.DIREX);
      await quem(U.juliana);
      const id = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEFIN, e5]])).rows[0].id;
      expect(await abertas(id)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEFIN:providencias", "HMTJ/HEAL/GEMOD:providencias"]);
      expect(await ultimo(id, "encaminhado")).toMatchObject({ ficou_na_origem: false, origem_aberta: true });
      expect((await linha(id, A.HEAL_GEMOD)).substitui_area_id).toBeNull();
      // Só a ciência sem destinatário (diretoria e caixa máxima vazias): a origem não fica.
      const id2 = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEFIN]])).rows[0].id;
      expect(await abertas(id2)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEFIN:providencias"]);
      expect(await ultimo(id2, "encaminhado")).toMatchObject({ ficou_na_origem: false, origem_aberta: false });
    });
  });

  it("reauditoria B3: autuar com a caixa original do tema registra a substituição; sem ninguém, a tentativa fica no painel", async () => {
    await cenario(async (quem) => {
      const tema = await novaArea("TM", HEAL, A.HEAL_GEFIN); // a tela marca a GEFIN, mas envia a TM
      await quem(U.juliana);
      const id = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [tema]])).rows[0].id;
      expect(await linha(id, A.HEAL_GEFIN)).toEqual({ aberta: true, papel: "providencias", substitui_area_id: tema });
      expect((await ultimo(id, "encaminhado")).redirecionamentos).toEqual(expect.arrayContaining([expect.objectContaining({
        pretendida: expect.objectContaining({ id: tema }), efetiva: expect.objectContaining({ id: A.HEAL_GEFIN }), motivo: "superior",
      })]));
      await quem(U.marta);
      const p1 = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      expect(p1.substituicoes.itens).toEqual(expect.arrayContaining([expect.objectContaining({
        processo_id: id, caixa: expect.objectContaining({ id: A.HEAL_GEFIN }), no_lugar_de: expect.objectContaining({ id: tema }),
      })]));
    });
    await cenario(async (quem) => {
      // Ninguém pode receber pelo tema: o processo fica na área de quem inicia e a tentativa aparece no painel.
      const tema = await novaArea("TN", HEAL);
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.DIREX);
      await quem(U.juliana);
      const id = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [tema]])).rows[0].id;
      expect(await abertas(id)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEMOD:providencias"]);
      expect(await ultimo(id, "encaminhado")).toMatchObject({ ficou_na_origem: true });
      await quem(U.marta);
      const p2 = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      expect(p2.nao_entregues.itens).toEqual(expect.arrayContaining([expect.objectContaining({
        processo_id: id, pretendidas: [expect.objectContaining({ id: tema })],
      })]));
    });
  });

  it("nova passagem pela mesma caixa zera a marca de substituição (I4)", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR);
      await quem(U.juliana);
      await c.query("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      expect((await linha(P.METAS, A.DIREX)).substitui_area_id).toBe(A.HEAL_DIR);
      // Fecha e reabre por outro caminho (reabertura, redistribuição): a passagem nova é direta.
      await dono("update processo_area set aberta = false, fechada_em = now(), atribuida_a = null, atribuida_nome = null, atribuida_em = null where processo_id = $1 and area_id = $2", [P.METAS, A.DIREX]);
      expect((await linha(P.METAS, A.DIREX)).substitui_area_id).toBe(A.HEAL_DIR); // fechada: o registro fica
      await dono("select privado.abrir_na_area(p, $2, 'providencias') from processo p where p.id = $1", [P.METAS, A.DIREX]);
      expect(await linha(P.METAS, A.DIREX)).toEqual({ aberta: true, papel: "providencias", substitui_area_id: null });
      // De ciência para providências também é passagem nova.
      await dono("update processo_area set papel = 'conhecimento', substitui_area_id = $3 where processo_id = $1 and area_id = $2", [P.METAS, A.DIREX, A.HEAL_DIR]);
      await dono("select privado.abrir_na_area(p, $2, 'providencias') from processo p where p.id = $1", [P.METAS, A.DIREX]);
      expect((await linha(P.METAS, A.DIREX)).substitui_area_id).toBeNull();
    });
  });

  it("última providência com a diretoria vazia vai para a caixa máxima, que não conclui para si mesma", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR);
      await quem(U.juliana);
      await c.query("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      expect(await linha(P.METAS, A.DIREX)).toEqual({ aberta: true, papel: "providencias", substitui_area_id: A.HEAL_DIR });
      expect(await ultimo(P.METAS, "devolvido_diretoria")).toMatchObject({
        diretoria: "HMTJ/DIREX", motivo: "caixa_maxima",
        pretendida: { id: A.HEAL_DIR }, efetiva: { id: A.DIREX },
      });
      await quem(U.marta, PF.marta_direx);
      await recusa("select public.concluir_na_area($1, $2)", [PF.marta_direx, P.METAS], "diretoria_responde");
    });
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.DIREX);
      await quem(U.juliana);
      await recusa("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS], "sem_quem_responda");
      expect((await linha(P.METAS, A.HEAL_GEMOD)).aberta).toBe(true);
    });
  });
});

describe("caixa máxima (seção 9)", () => {
  it("padrão Diretoria Executiva; só quem configura escolhe: Corporativo ou a própria unidade, ativa, diferente da diretoria", async () => {
    await cenario(async (quem) => {
      const jur = await novaArea("JUR", null, A.DIREX);
      const inativa = await novaArea("INA", HEAL);
      await dono("update area set ativa = false where id = $1", [inativa]);
      await quem(U.juliana);
      expect((await c.query("select public.definir_caixa_maxima($1, $2, $3) as r", [HMTJ, HEAL, jur])).rows[0].r)
        .toEqual({ ok: false, erro: "sem_permissao" });
      await quem(U.marta);
      const def = (area: string) => c.query("select public.definir_caixa_maxima($1, $2, $3) as r", [HMTJ, HEAL, area]);
      await recusa("select public.definir_caixa_maxima($1, $2, $3)", [HMTJ, HEAL, A.HCRI_GEMOD], "caixa_maxima_outra_unidade");
      await recusa("select public.definir_caixa_maxima($1, $2, $3)", [HMTJ, HEAL, A.HEAL_DIR], "caixa_maxima_diretoria");
      await recusa("select public.definir_caixa_maxima($1, $2, $3)", [HMTJ, HEAL, inativa], "caixa_maxima_inativa");
      await recusa("select public.definir_caixa_maxima($1, $2, $3)", [HMTJ, HEAL, A.UPAN_GEFIN], "destino_invalido");
      expect((await def(A.HEAL_GEFIN)).rows[0].r).toEqual({ ok: true });
      expect((await def(jur)).rows[0].r).toEqual({ ok: true });
      expect(await dono("select caixa_maxima_id from unidade where id = $1", [HEAL])).toEqual([{ caixa_maxima_id: jur }]);
      // Escolher a Diretoria Executiva = voltar ao padrão.
      await def(A.DIREX);
      expect(await dono("select caixa_maxima_id from unidade where id = $1", [HEAL])).toEqual([{ caixa_maxima_id: null }]);
      const reg = await dono(
        "select depois->>'caixa_maxima_id' as cm from registro_administrativo where operacao = 'unidade.alterar' and alvo_id = $1 order by id", [HEAL]);
      expect(reg.map((x) => x.cm)).toEqual([A.HEAL_GEFIN, jur, null]);
      const antes = await dono(
        "select antes->>'caixa_maxima_id' as cm from registro_administrativo where operacao = 'unidade.alterar' and alvo_id = $1 order by id", [HEAL]);
      expect(antes.map((x) => x.cm)).toEqual([null, A.HEAL_GEFIN, jur]);
    });
  });

  it("quem escolhe depende da situação (B2): implantação, equipe; ativa, administração; suspensa, ninguém", async () => {
    await cenario(async (quem) => {
      const def = (area: string) => c.query("select public.definir_caixa_maxima($1, $2, $3) as r", [HMTJ, HEAL, area]);
      // Ativa: a equipe Liame não troca quem responde ao órgão; a administração troca.
      await quem(EQUIPE, null, "aal2");
      expect((await def(A.HEAL_GEFIN)).rows[0].r).toEqual({ ok: false, erro: "sem_permissao" });
      await quem(U.marta);
      expect((await def(A.HEAL_GEFIN)).rows[0].r).toEqual({ ok: true });
      // Alteração direta (as políticas de estrutura permitem editar a unidade): recusada.
      await recusa("update unidade set caixa_maxima_id = null where id = $1", [HEAL], "sem_permissao");
      await recusa("update entidade set caixa_maxima_id = $2 where id = $1", [HMTJ, A.HEAL_GEFIN], "sem_permissao");
      await dono("select set_config('liame.mudando_situacao', $1, true)", [HMTJ]);
      await dono("update entidade set situacao = 'implantacao' where id = $1", [HMTJ]);
      await quem(U.marta);
      expect((await def(A.DIREX)).rows[0].r).toEqual({ ok: false, erro: "sem_permissao" });
      await quem(EQUIPE, null, "aal1");
      expect((await def(A.DIREX)).rows[0].r).toEqual({ ok: false, erro: "sem_permissao" });
      await quem(EQUIPE, null, "aal2");
      expect((await def(A.DIREX)).rows[0].r).toEqual({ ok: true });
      await dono("update entidade set situacao = 'suspensa' where id = $1", [HMTJ]);
      await quem(EQUIPE, null, "aal2");
      expect((await def(A.HEAL_GEFIN)).rows[0].r).toEqual({ ok: false, erro: "entidade_suspensa" });
      await quem(U.marta);
      expect((await def(A.HEAL_GEFIN)).rows[0].r).toMatchObject({ ok: false });
      expect(await dono("select caixa_maxima_id from unidade where id = $1", [HEAL])).toEqual([{ caixa_maxima_id: null }]);
    });
  });

  it("competência: a caixa máxima responde só enquanto a diretoria está vazia, com providências abertas e registro", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR);
      await quem(U.juliana);
      await c.query("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      await quem(U.marta, PF.marta_direx);
      const minuta = (await c.query("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Minuta fictícia da resposta.') as r",
        [PF.marta_direx, P.METAS])).rows[0].r;
      expect(minuta).toMatchObject({ versao: 1 });
      // A diretoria recebe alguém durante a elaboração: a caixa máxima perde a competência na hora.
      await dono("update perfil set ativo = true where id = $1", [PF.carlos]);
      await recusa("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Nova versão.', $3, 1)", [PF.marta_direx, P.METAS, minuta.id], "so_diretoria_responde");
      await recusa("select public.responder($1, $2, 'Ofício fictício de resposta.', $3, 1)", [PF.marta_direx, P.METAS, minuta.id], "so_diretoria_responde");
      // A minuta anterior fica preservada, com a autoria.
      expect(await dono("select area_id, versao from rascunho where id = $1", [minuta.id])).toEqual([{ area_id: A.DIREX, versao: 1 }]);
      // O processo continua na caixa máxima e o painel aponta para onde iria agora.
      await quem(U.marta);
      const painel = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      expect(painel.substituicoes.itens).toEqual([expect.objectContaining({
        processo_id: P.METAS, caixa: expect.objectContaining({ id: A.DIREX }),
        no_lugar_de: expect.objectContaining({ id: A.HEAL_DIR }), iria_agora: expect.objectContaining({ id: A.HEAL_DIR }),
      })]);
    });
  });

  it("resposta pela caixa máxima: histórico da substituição; com pendências exige a justificativa atual", async () => {
    await cenario(async (quem) => {
      // MANUTENCAO: DIR e GEFIN com providências; a GEFIN deve retorno à DIR. A diretoria esvazia.
      await esvaziar(A.HEAL_DIR);
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.MANUTENCAO, [A.HEAL_DIR], true, null]);
      await quem(U.marta, PF.marta_direx);
      await recusa("select public.responder($1, $2, 'Ofício fictício de resposta.')", [PF.marta_direx, P.MANUTENCAO], "pendencias_abertas");
      await c.query("select public.responder($1, $2, 'Ofício fictício de resposta.', null, null, 'Justificativa fictícia da conclusão.')",
        [PF.marta_direx, P.MANUTENCAO]);
      expect((await ultimo(P.MANUTENCAO, "respondido")).substituicao).toMatchObject({
        unidade: { id: HEAL, sigla: "HEAL" }, diretoria: { id: A.HEAL_DIR }, caixa_maxima: { id: A.DIREX }, motivo: "diretoria_sem_pessoas",
      });
    });
    await cenario(async (quem) => {
      // Sem pendências, a caixa máxima responde sem justificativa.
      await esvaziar(A.HEAL_DIR);
      await quem(U.juliana);
      await c.query("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      await quem(U.marta, PF.marta_direx);
      await c.query("select public.responder($1, $2, 'Ofício fictício de resposta.')", [PF.marta_direx, P.METAS]);
      expect(await dono("select concluido_em is not null as ok from processo where id = $1", [P.METAS])).toEqual([{ ok: true }]);
    });
  });

  it("caixa máxima só com ciência ou sem participação: recusada", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR);
      await quem(U.juliana);
      // A ciência da diretoria vazia vai para a caixa máxima.
      const id = (await c.query(AUTUAR, [PF.juliana, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]])).rows[0].id;
      expect(await abertas(id)).toContain("HMTJ/DIREX:conhecimento");
      await quem(U.marta, PF.marta_direx);
      await recusa("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Minuta fictícia.')", [PF.marta_direx, id], "nao_aberto_na_area");
      await recusa("select public.responder($1, $2, 'Ofício fictício de resposta.')", [PF.marta_direx, id], "nao_aberto_na_area");
      // MANUTENCAO, sem participação da DIREX.
      await expect(tenta("select public.responder($1, $2, 'Ofício fictício de resposta.')", [PF.marta_direx, P.MANUTENCAO])).rejects.toBeTruthy();
    });
  });

  it("a competência volta para uma unidade sem afetar a outra; tema corporativo não muda quem responde", async () => {
    await cenario(async () => {
      await esvaziar(A.HEAL_DIR);
      await esvaziar(A.HCRI_DIR);
      const resp = async (u: string) => (await dono("select area_id, motivo from privado.resolver_resposta($1)", [u]))[0];
      expect(await resp(HEAL)).toEqual({ area_id: A.DIREX, motivo: "caixa_maxima" });
      expect(await resp(HCRI)).toEqual({ area_id: A.DIREX, motivo: "caixa_maxima" });
      await dono("update perfil set ativo = true where id = $1", [PF.carlos]);
      expect(await resp(HEAL)).toEqual({ area_id: A.HEAL_DIR, motivo: "diretoria" });
      expect(await resp(HCRI)).toEqual({ area_id: A.DIREX, motivo: "caixa_maxima" });
    });
  });
});

describe("painel das caixas sem ninguém (seção 6)", () => {
  it("administração e monitora veem as caixas vazias com abertos, retornos e vencidos; quem não administra, não", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_GEFIN); // MANUTENCAO aberta e devendo retorno à DIR
      await quem(U.marta);
      const p = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      // Os Protocolos que nasceram sozinhos (I7 do PR #35) também aparecem, sem nada parado neles.
      type Caixa = { area: { nome: string }; providencias: number; ciencia: number; para_devolver: number; aguardando_retorno: number };
      const semProtocolo = (lista: Caixa[]) => {
        const protocolos = lista.filter((x) => x.area.nome === "Protocolo");
        expect(protocolos.every((x) => x.providencias + x.ciencia + x.para_devolver + x.aguardando_retorno === 0)).toBe(true);
        return lista.filter((x) => x.area.nome !== "Protocolo");
      };
      expect(semProtocolo(p.caixas)).toEqual([expect.objectContaining({
        area: expect.objectContaining({ id: A.HEAL_GEFIN }), providencias: 1, ciencia: 0, para_devolver: 1, aguardando_retorno: 0,
      })]);
      await quem(U.bianca);
      expect(semProtocolo((await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p.caixas)).toHaveLength(1);
      await quem(U.juliana);
      expect((await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p).toBeNull();
      // A equipe Liame não vê processos dos clientes (B1), nem com o segundo fator.
      await quem(EQUIPE, null, "aal2");
      expect((await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p).toBeNull();
    });
  });

  it("caixa vazia com retornos aguardados e sem processo aberto aparece no painel", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR); // espera retorno da GEFIN na MANUTENCAO
      await dono("update processo_area set aberta = false, fechada_em = now(), atribuida_a = null, atribuida_nome = null, atribuida_em = null where area_id = $1 and aberta", [A.HEAL_DIR]);
      await quem(U.marta);
      const p = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      expect(p.caixas.find((x: { area: { id: string } }) => x.area.id === A.HEAL_DIR)).toMatchObject({ providencias: 0, ciencia: 0, aguardando_retorno: 1 });
    });
  });
});

describe("painel: paginação no banco (I3)", () => {
  it("1.105 registros: 50 por página, primeira e última página, filtro por unidade antes da página e totais do conjunto", async () => {
    await cenario(async (quem) => {
      const ids = (await dono(
        `insert into processo (entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo, prazo_dias, criado_por)
         select m.entidade_id, 'LIA-1999.' || lpad(i::text, 6, '0'), m.tipo, 'Processo fictício de volume', m.orgao_id, m.unidade_id,
                m.recebido_em, m.prazo, m.prazo_tipo, m.prazo_dias, m.criado_por
         from processo m, generate_series(1, 1105) i where m.id = $1 returning id`, [P.METAS])).map((r) => r.id as string);
      // Recebidos na GEFIN no lugar da GEPES, e um envio à GEPES que não pôde ser entregue.
      await dono(`insert into processo_area (processo_id, entidade_id, area_id, papel, substitui_area_id)
                  select x, $2, $3, 'providencias', $4 from unnest($1::uuid[]) x`, [ids, HMTJ, A.HEAL_GEFIN, A.HEAL_GEPES]);
      await dono(`insert into andamento (entidade_id, processo_id, ator, user_id, area_id, ator_rotulo, acao, detalhe, criado_em)
                  select $2, x, 'usuario', $3, $4, 'HMTJ/HEAL/GEFIN', 'tramitado',
                         jsonb_build_object('redirecionamentos', jsonb_build_array(jsonb_build_object(
                           'pretendida', privado.retrato_area($5), 'efetiva', null, 'motivo', 'sem_destino', 'participacao', 'providencias'))),
                         now() - interval '1 day'
                  from unnest($1::uuid[]) x`, [ids, HMTJ, U.roberto, A.HEAL_GEFIN, A.HEAL_GEPES]);
      await quem(U.marta);
      const painel = async (unidade: string | null, sub: number, nao: number) =>
        (await c.query("select public.painel_caixas($1, $2, $3, $4) as p", [HMTJ, unidade, sub, nao])).rows[0].p;
      const p1 = await painel(null, 1, 1);
      expect(p1.substituicoes).toMatchObject({ total: 1105, pagina: 1, por_pagina: 50 });
      expect(p1.substituicoes.itens).toHaveLength(50);
      expect(p1.substituicoes.itens[0].nup).toBe("LIA-1999.000001");
      expect(p1.nao_entregues).toMatchObject({ total: 1105, pagina: 1 });
      expect(p1.nao_entregues.itens).toHaveLength(50);
      expect(p1.nao_entregues.itens[0].nup).toBe("LIA-1999.000001");
      expect(p1.resumo_unidades).toEqual([{ id: HEAL, sigla: "HEAL", total: 1105, prontos: 1105 }]);
      const ultima = await painel(HEAL, 23, 23);
      expect(ultima.substituicoes.itens.map((x: { nup: string }) => x.nup))
        .toEqual(["LIA-1999.001101", "LIA-1999.001102", "LIA-1999.001103", "LIA-1999.001104", "LIA-1999.001105"]);
      expect(ultima.nao_entregues.itens).toHaveLength(5);
      expect((await painel(HEAL, 24, 24)).substituicoes.itens).toEqual([]);
      // Filtro por unidade antes da paginação: a HCRI não tem nenhum; o resumo continua de todas.
      const hcri = await painel(HCRI, 1, 1);
      expect(hcri.substituicoes).toMatchObject({ itens: [], total: 0 });
      expect(hcri.nao_entregues).toMatchObject({ itens: [], total: 0 });
      expect(hcri.resumo_unidades).toHaveLength(1);
    });
  });
});

describe("telas: busca de destino e sugestão por tema", () => {
  it("a caixa vazia aparece com o destino efetivo; a sugestão por tema devolve o original e o efetivo", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_GEPES);
      await quem(U.juliana);
      const r = await c.query("select area_id, habilitadas, efetiva_id, motivo from public.recebimento_das_caixas($1) where area_id = any($2::uuid[]) order by area_id",
        [HMTJ, [A.HEAL_GEPES, A.HEAL_GEMOD]]);
      expect(r.rows).toEqual([
        { area_id: A.HEAL_GEMOD, habilitadas: 1, efetiva_id: A.HEAL_GEMOD, motivo: "propria" },
        { area_id: A.HEAL_GEPES, habilitadas: 0, efetiva_id: A.HEAL_DIR, motivo: "diretoria" },
      ]);
      await quem(U.helena);
      expect((await c.query("select * from public.recebimento_das_caixas($1)", [HMTJ])).rows).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------- concorrência (seção 4)

describe("concorrência com duas sessões", () => {
  let adm: Client;
  let a: Client;
  let b: Client;
  let area: string | undefined;
  beforeAll(async () => {
    [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
  });
  afterAll(async () => {
    await Promise.all([adm?.end(), a?.end(), b?.end()]);
  });
  afterEach(async () => {
    await a.query("rollback").catch(() => undefined);
    await b.query("rollback").catch(() => undefined);
    if (!area) return;
    await adm.query("begin");
    await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste criou
    await adm.query("delete from perfil where area_id = $1", [area]);
    await adm.query("delete from privado.desligamento where area_id = $1", [area]);
    await adm.query("delete from registro_administrativo where alvo_id = $1 or depois->>'area_id' = $1::text or antes->>'area_id' = $1::text", [area]);
    await adm.query("delete from area where id = $1", [area]);
    await adm.query("commit");
    area = undefined;
  });

  async function comoCarlos(s: Client) {
    await s.query("begin");
    await s.query("set local role authenticated");
    await s.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.carlos, role: "authenticated" })]);
    await emUso(s, PF.carlos);
  }
  /** Espera a sessão (pelo pid, lido antes do envio: a conexão enfileira as consultas) ficar presa numa trava. */
  async function esperaTrava(pid: number) {
    for (let i = 0; i < 50; i++) {
      const r = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
      if (r.rows[0]?.wait_event_type === "Lock") return true;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    return false;
  }

  it("a primeira pessoa lotada durante um envio: o envio espera e entrega na caixa que passou a ter alguém", async () => {
    area = (await adm.query("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'CONC', 'Caixa de concorrência') returning id",
      [HMTJ, HEAL])).rows[0].id as string;
    await a.query("begin");
    await a.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto Lima')",
      [U.roberto, HMTJ, HEAL, area]);
    await comoCarlos(b);
    const pid = (await b.query("select pg_backend_pid() as p")).rows[0].p as number;
    const envio = b.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [area], true, null]);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    const r = (await envio).rows[0].r;
    expect(r).toMatchObject({ entregues: ["HMTJ/HEAL/CONC"], nao_entregues: [] });
  });

  it("o último servidor sai durante um envio: o envio espera e vai para a diretoria", async () => {
    area = (await adm.query("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'CONC', 'Caixa de concorrência') returning id",
      [HMTJ, HEAL])).rows[0].id as string;
    await adm.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto Lima')",
      [U.roberto, HMTJ, HEAL, area]);
    await a.query("begin");
    await a.query("update perfil set ativo = false where area_id = $1", [area]);
    await comoCarlos(b);
    const pid = (await b.query("select pg_backend_pid() as p")).rows[0].p as number;
    const envio = b.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [area], true, null]);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    const r = (await envio).rows[0].r;
    // A caixa ficou vazia: o envio sobe para a diretoria, que é a própria origem (fica aberta).
    expect(r).toMatchObject({ entregues: [], origem_aberta: true });
    expect(r.redirecionados).toEqual([{ de: "HMTJ/HEAL/CONC", para: "HMTJ/HEAL/DIR", motivo: "diretoria" }]);
  });
});

// ---------------------------------------------------------------- concorrência na resposta (I8)

describe("concorrência com duas sessões: competência de resposta e organograma", () => {
  let adm: Client;
  let a: Client;
  let b: Client;
  const criado = { unidade: "", areas: [] as string[], processo: "" };
  let DIR = "";
  let GX = "";
  let GY = "";
  let CM = "";
  beforeAll(async () => {
    [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
  });
  afterAll(async () => {
    await Promise.all([adm?.end(), a?.end(), b?.end()]);
  });

  // Uma unidade só do teste (gravada: as duas sessões precisam vê-la), com diretoria vazia e um
  // processo aberto na caixa máxima (DIREX) em substituição à diretoria. Tudo é apagado no fim.
  beforeEach(async () => {
    const u = (await adm.query("insert into unidade (entidade_id, sigla, nome) values ($1, 'TCONC', 'Unidade de concorrência (fictícia)') returning id",
      [HMTJ])).rows[0].id as string;
    const nova = async (sigla: string, unidade: string | null, extra = "") => (await adm.query(
      `insert into area (entidade_id, unidade_id, sigla, nome${extra ? ", e_diretoria" : ""}) values ($1, $2, $3, $4${extra ? ", true" : ""}) returning id`,
      [HMTJ, unidade, sigla, `Caixa ${sigla}`])).rows[0].id as string;
    DIR = await nova("TCDIR", u, "dir");
    GX = await nova("TCGX", u);
    GY = await nova("TCGY", u);
    CM = await nova("TCCM", null);
    criado.unidade = u;
    criado.areas = [DIR, GX, GY, CM];
    for (const [area, unidade] of [[GX, u], [GY, u], [CM, null]] as const) {
      await adm.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto Lima')",
        [U.roberto, HMTJ, unidade, area]);
    }
    criado.processo = (await adm.query(
      `insert into processo (entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo, prazo_dias, criado_por)
       select m.entidade_id, 'LIA-1998.000001', m.tipo, 'Processo fictício de concorrência', m.orgao_id, $2, m.recebido_em, m.prazo, m.prazo_tipo, m.prazo_dias, m.criado_por
       from processo m where m.id = $1 returning id`, [P.METAS, u])).rows[0].id as string;
    await adm.query("insert into processo_area (processo_id, entidade_id, area_id, papel, substitui_area_id) values ($1, $2, $3, 'providencias', $4)",
      [criado.processo, HMTJ, A.DIREX, DIR]);
  });
  afterEach(async () => {
    await a.query("rollback").catch(() => undefined);
    await b.query("rollback").catch(() => undefined);
    await adm.query("begin");
    await adm.query("set local session_replication_role = replica"); // só para apagar o que o teste criou
    const dependentes = (await adm.query(
      `select c.conrelid::regclass::text as t from pg_constraint c join pg_attribute at on at.attrelid = c.conrelid and at.attnum = any (c.conkey)
       where c.confrelid = 'public.processo'::regclass and c.contype = 'f' and at.attname = 'processo_id'`)).rows.map((r) => r.t as string);
    for (const t of [...new Set(dependentes)]) await adm.query(`delete from ${t} where processo_id = $1`, [criado.processo]);
    await adm.query("delete from processo where id = $1", [criado.processo]);
    await adm.query("delete from perfil where area_id = any ($1::uuid[])", [criado.areas]);
    await adm.query("delete from privado.desligamento where area_id = any ($1::uuid[])", [criado.areas]);
    await adm.query(`delete from registro_administrativo where alvo_id = any ($1::uuid[]) or alvo_id = $2
                     or depois->>'area_id' = any ($1::text[]) or antes->>'area_id' = any ($1::text[])`, [criado.areas, criado.unidade]);
    await adm.query("update unidade set caixa_maxima_id = null where id = $1", [criado.unidade]);
    await adm.query("update area set ligada_a_id = null where id = any ($1::uuid[])", [criado.areas]);
    // Inclui o Protocolo que nasce com a Unidade (I7 do PR #35).
    await adm.query("delete from area where id = any ($1::uuid[]) or unidade_id = $2", [criado.areas, criado.unidade]);
    await adm.query("delete from unidade where id = $1", [criado.unidade]);
    await adm.query("commit");
  });

  async function como(s: Client, usuario: string, perfil: string | null) {
    await s.query("begin");
    await s.query("set local role authenticated");
    await s.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated", aal: "aal1" })]);
    await emUso(s, perfil);
  }
  const pidDe = async (s: Client) => (await s.query("select pg_backend_pid() as p")).rows[0].p as number;
  async function esperaTrava(pid: number) {
    for (let i = 0; i < 100; i++) {
      const r = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
      if (r.rows[0]?.wait_event_type === "Lock") return true;
      await new Promise((ok) => setTimeout(ok, 30));
    }
    return false;
  }
  const minuta = async () => {
    await como(adm, U.marta, PF.marta_direx);
    const r = (await adm.query("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Minuta fictícia da resposta.') as r",
      [PF.marta_direx, criado.processo])).rows[0].r;
    await adm.query("commit");
    return r as { id: string; versao: number };
  };

  it("a diretoria recebe a primeira pessoa enquanto a caixa máxima responde: a resposta espera e é recusada", async () => {
    const m = await minuta();
    await a.query("begin");
    await a.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'diretor', $3, $4, 'Carlos Souza')",
      [U.carlos, HMTJ, criado.unidade, DIR]);
    await como(b, U.marta, PF.marta_direx);
    const pid = await pidDe(b);
    // O erro é capturado já na criação: a recusa pode chegar antes do expect (rejeição não tratada).
    const resposta = b.query("select public.responder($1, $2, 'Ofício fictício de resposta.', $3, 1)", [PF.marta_direx, criado.processo, m.id])
      .then(() => null, (e: unknown) => e);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    expect(await resposta).toMatchObject({ hint: "so_diretoria_responde" });
  });

  it("a administração troca a caixa máxima enquanto a antiga finaliza a resposta: a resposta espera e é recusada", async () => {
    const m = await minuta();
    await como(a, U.marta, PF.marta);
    expect((await a.query("select public.definir_caixa_maxima($1, $2, $3) as r", [HMTJ, criado.unidade, CM])).rows[0].r).toEqual({ ok: true });
    await como(b, U.marta, PF.marta_direx);
    const pid = await pidDe(b);
    // O erro é capturado já na criação: a recusa pode chegar antes do expect (rejeição não tratada).
    const resposta = b.query("select public.responder($1, $2, 'Ofício fictício de resposta.', $3, 1)", [PF.marta_direx, criado.processo, m.id])
      .then(() => null, (e: unknown) => e);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    expect(await resposta).toMatchObject({ hint: "so_diretoria_responde" });
  });

  it("troca da caixa máxima durante o salvamento da minuta: o salvamento espera e é recusado", async () => {
    const m = await minuta();
    await como(a, U.marta, PF.marta);
    await a.query("select public.definir_caixa_maxima($1, $2, $3)", [HMTJ, criado.unidade, CM]);
    await como(b, U.marta, PF.marta_direx);
    const pid = await pidDe(b);
    const salvar = b.query("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Nova versão fictícia.', $3, 1)", [PF.marta_direx, criado.processo, m.id])
      .then(() => null, (e: unknown) => e);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    expect(await salvar).toMatchObject({ hint: "so_diretoria_responde" });
  });

  it("o superior de uma caixa vazia muda durante um envio: a nova cadeia é travada e o envio vai para o novo superior", async () => {
    const vazia = (await adm.query("insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, 'TCVZ', 'Caixa vazia', $3) returning id",
      [HMTJ, criado.unidade, GX])).rows[0].id as string;
    criado.areas.unshift(vazia);
    const roberto = (await adm.query("select id from perfil where user_id = $1 and area_id = $2", [U.roberto, GX])).rows[0].id as string;
    await adm.query("insert into processo_area (processo_id, entidade_id, area_id, papel) values ($1, $2, $3, 'providencias')", [criado.processo, HMTJ, GX]);
    await a.query("begin");
    await a.query("update area set ligada_a_id = $1 where id = $2", [GY, vazia]);
    await como(b, U.roberto, roberto);
    const pid = await pidDe(b);
    const envio = b.query(TRAMITAR, [roberto, criado.processo, [vazia], true, null]);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    const r = (await envio).rows[0].r;
    expect(r).toMatchObject({ entregues: ["HMTJ/TCONC/TCGY"] });
    expect(r.redirecionados).toEqual([{ de: "HMTJ/TCONC/TCVZ", para: "HMTJ/TCONC/TCGY", motivo: "superior" }]);
  });
});
