import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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

async function cenario(fn: (quem: (usuario: string, perfil?: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await fn(async (usuario, perfil) => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated" })]);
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
      const inicio = Date.now();
      const r = await resolver(ids);
      expect(Date.now() - inicio).toBeLessThan(3000);
      expect(r[ids[19]]).toEqual({ efetiva: A.HEAL_GEFIN, motivo: "superior" });
      expect(r[ids[299]]).toEqual({ efetiva: A.HEAL_DIR, motivo: "diretoria" });
    });
  });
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
      const painel = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      expect(painel.nao_entregues).toEqual([expect.objectContaining({
        processo_id: P.METAS, pretendidas: [expect.objectContaining({ id: e3 })],
      })]);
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
      expect(painel.substituicoes).toEqual([expect.objectContaining({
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
      expect(p.caixas).toEqual([expect.objectContaining({
        area: expect.objectContaining({ id: A.HEAL_GEFIN }), abertos: 1, para_devolver: 1, aguardando_retorno: 0,
      })]);
      await quem(U.bianca);
      expect((await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p.caixas).toHaveLength(1);
      await quem(U.juliana);
      expect((await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p).toBeNull();
    });
  });

  it("caixa vazia com retornos aguardados e sem processo aberto aparece no painel", async () => {
    await cenario(async (quem) => {
      await esvaziar(A.HEAL_DIR); // espera retorno da GEFIN na MANUTENCAO
      await dono("update processo_area set aberta = false, fechada_em = now(), atribuida_a = null, atribuida_nome = null, atribuida_em = null where area_id = $1 and aberta", [A.HEAL_DIR]);
      await quem(U.marta);
      const p = (await c.query("select public.painel_caixas($1) as p", [HMTJ])).rows[0].p;
      expect(p.caixas.find((x: { area: { id: string } }) => x.area.id === A.HEAL_DIR)).toMatchObject({ abertos: 0, aguardando_retorno: 1 });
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
