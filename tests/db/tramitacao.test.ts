import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, como, conectar, emUso } from "./helpers";

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

const U = ID.usuario;
const P = ID.processo;

const nups = async () =>
  (await c.query("select right(nup, 6) as n from processo order by nup")).rows.map((r) => r.n as string);

/** Roda um comando que deve falhar sem abortar a transação do teste (usa savepoint). */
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

/** Falha esperada de uma função: confere o hint (motivo) que a interface traduz. */
async function recusa(sql: string, params: unknown[], hint: string) {
  await expect(tenta(sql, params)).rejects.toMatchObject({ hint });
}

const abertas = async (processo: string) =>
  (
    await c.query(
      `select va.caminho || ':' || pa.papel as l from processo_area pa join vw_area va on va.id = pa.area_id
       where pa.processo_id = $1 and pa.aberta order by 1`,
      [processo],
    )
  ).rows.map((r) => r.l as string);

const AUTUAR = `select public.autuar($1, $2, $3, 'Solicitação de informações', 'Assunto de teste', null, 'Ofício nº 1/2026',
  'Texto fictício do documento recebido.', $4, $5, $6, $7, $8, null) as id`;

function autuar(o: {
  perfil: string;
  unidade?: string;
  orgao?: string;
  recebido?: string | null;
  tipo?: "corridos" | "uteis" | "data_fixa";
  dias?: number | null;
  data?: string | null;
  areas?: string[];
}): [string, unknown[]] {
  return [
    AUTUAR,
    [
      o.perfil,
      o.unidade ?? ID.unidade.HEAL,
      o.orgao ?? ID.orgao.GEMOD,
      o.recebido ?? null,
      o.tipo ?? "corridos",
      o.tipo === "data_fixa" ? null : (o.dias ?? 10),
      o.data ?? null,
      o.areas ?? [],
    ],
  ];
}

describe("quem vê qual processo", () => {
  it.each([
    ["admin da entidade vê todos da HMTJ", U.marta, ["000385", "000398", "000412", "000431", "000437", "000440", "000446", "000449", "000452"]],
    ["diretor vê os da sua unidade (HEAL)", U.carlos, ["000398", "000412", "000431", "000437", "000449"]],
    ["área vê só onde participa (GEMOD/HEAL)", U.juliana, ["000412"]],
    ["área vê também onde já participou (GEFIN: aberto e respondido)", U.roberto, ["000398", "000431"]],
    ["monitora vê só as unidades que acompanha (sem UPAS)", U.bianca, ["000385", "000398", "000412", "000431", "000437", "000440", "000446", "000449"]],
    ["admin de outra entidade vê só os seus", U.helena, ["000003"]],
    ["ente público não vê processos da entidade", U.cofin, []],
  ])("%s", async (_, usuario, esperado) => {
    await como(c, usuario, async () => {
      expect(await nups()).toEqual(esperado);
    });
  });

  it("documentos, andamento e áreas seguem a visibilidade do processo", async () => {
    await como(c, U.juliana, async () => {
      const docs = await c.query("select distinct processo_id from documento");
      const and = await c.query("select distinct processo_id from andamento");
      const pa = await c.query("select distinct processo_id from processo_area");
      for (const r of [docs, and, pa]) expect(r.rows.map((x) => x.processo_id)).toEqual([P.METAS]);
      const vw = await c.query("select providencias, conhecimento from vw_processo");
      expect(vw.rows).toEqual([{ providencias: ["HMTJ/HEAL/GEMOD"], conhecimento: ["HMTJ/HEAL/GAS"] }]);
    });
  });
});

describe("escrita só pelas funções de tramitação", () => {
  it("ninguém insere nem altera processo, documento, andamento ou áreas diretamente", async () => {
    await como(c, U.marta, async () => {
      for (const sql of [
        "update processo set prazo = prazo + 30",
        "update processo_area set aberta = false",
        "insert into andamento (entidade_id, processo_id, ator, ator_rotulo, acao) values ($1, $2, 'ia', 'Liame (IA)', 'despacho')",
        "insert into documento (entidade_id, processo_id, tipo, titulo, autor_caminho, texto) values ($1, $2, 'despacho', 'X', 'X', 'X')",
        "insert into acesso_documento (entidade_id, documento_id, user_id) values ($1, $2, $2)",
      ]) {
        const params = sql.includes("$1") ? [ID.entidade.HMTJ, P.METAS] : [];
        await expect(tenta(sql, params)).rejects.toThrow(/permission denied/);
      }
    });
  });

  it("documento e andamento são imutáveis até para a equipe Liame (superusuário)", async () => {
    await c.query("begin");
    try {
      for (const sql of [
        "update documento set texto = 'alterado'",
        "delete from documento",
        "update andamento set detalhe = '{}'",
        "delete from andamento",
        "truncate andamento cascade",
      ]) {
        await expect(tenta(sql)).rejects.toMatchObject({ hint: "historico_imutavel" });
      }
    } finally {
      await c.query("rollback");
    }
  });

  it("visitante anônimo não executa as funções de tramitação", async () => {
    await como(c, null, async () => {
      await expect(tenta("select public.despachar($1, $2, 'teste')", [ID.perfil.carlos, P.METAS])).rejects.toThrow(
        /permission denied/,
      );
    });
  });
});

describe("autuar", () => {
  it("área autua na própria unidade; sem área escolhida o processo fica nela (SEI), com conhecimento padrão", async () => {
    await como(c, U.juliana, async () => {
      const [sql, params] = autuar({ perfil: ID.perfil.juliana });
      const { rows } = await c.query(sql, params);
      const p = await c.query("select nup, prazo_tipo, prazo_dias, criado_por from processo where id = $1", [rows[0].id]);
      expect(p.rows[0].nup).toMatch(/^LIA-\d{4}\.000453$/);
      expect(p.rows[0]).toMatchObject({ prazo_tipo: "corridos", prazo_dias: 10, criado_por: U.juliana });
      expect(await abertas(rows[0].id)).toEqual([
        "HMTJ/HEAL/DIR:conhecimento",
        "HMTJ/HEAL/GAS:conhecimento",
        "HMTJ/HEAL/GEMOD:providencias",
      ]);
      // Mesma transação, mesmo criado_em: a coluna ordem desempata na sequência dos fatos.
      const and = await c.query("select acao, ator, ator_rotulo, usuario_nome from andamento where processo_id = $1 order by criado_em, ordem", [rows[0].id]);
      expect(and.rows).toEqual([
        { acao: "autuado", ator: "usuario", ator_rotulo: "HMTJ/HEAL/GEMOD", usuario_nome: "Juliana Costa" },
        { acao: "encaminhado", ator: "usuario", ator_rotulo: "HMTJ/HEAL/GEMOD", usuario_nome: "Juliana Costa" },
      ]);
      const doc = await c.query("select tipo, titulo, autor_caminho from documento where processo_id = $1", [rows[0].id]);
      expect(doc.rows).toEqual([{ tipo: "oficio_recebido", titulo: "Ofício nº 1/2026", autor_caminho: "SES/GEMOD" }]);
    });
  });

  it("áreas de providências escolhidas tiram a área do conhecimento padrão", async () => {
    await como(c, U.carlos, async () => {
      const [sql, params] = autuar({ perfil: ID.perfil.carlos, areas: [ID.area.HEAL_GEFIN, ID.area.HEAL_GAS] });
      const { rows } = await c.query(sql, params);
      expect(await abertas(rows[0].id)).toEqual([
        "HMTJ/HEAL/DIR:conhecimento",
        "HMTJ/HEAL/GAS:providencias",
        "HMTJ/HEAL/GEFIN:providencias",
      ]);
    });
  });

  it("a diretoria ativa sempre recebe para conhecimento, mesmo promovida sem a marca de ciência", async () => {
    await c.query("begin");
    try {
      // Simula diretoria promovida depois (sem recebe_ciencia) e a GAS sem a marca.
      await c.query("update area set recebe_ciencia = false where id in ($1, $2)", [ID.area.HEAL_DIR, ID.area.HEAL_GAS]);
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.juliana, role: "authenticated" })]);
      const [sql, params] = autuar({ perfil: ID.perfil.juliana, areas: [ID.area.HEAL_GEFIN] });
      const { rows } = await c.query(sql, params);
      expect(await abertas(rows[0].id)).toEqual(["HMTJ/HEAL/DIR:conhecimento", "HMTJ/HEAL/GEFIN:providencias"]);
      const and = await c.query("select detalhe from andamento where processo_id = $1 and acao = 'encaminhado'", [rows[0].id]);
      expect(and.rows[0].detalhe.conhecimento).toEqual(["HMTJ/HEAL/DIR"]);
    } finally {
      await c.query("rollback");
    }
  });

  it("andamentos da mesma transação têm ordem estável", async () => {
    await como(c, U.juliana, async () => {
      const [sql, params] = autuar({ perfil: ID.perfil.juliana });
      const { rows } = await c.query(sql, params);
      const and = await c.query(
        "select acao, criado_em from andamento where processo_id = $1 order by criado_em desc, ordem desc",
        [rows[0].id],
      );
      expect(and.rows.map((r) => r.acao)).toEqual(["encaminhado", "autuado"]);
      expect(and.rows[0].criado_em).toEqual(and.rows[1].criado_em);
    });
  });

  it("NUP é sequencial por entidade", async () => {
    await como(c, U.marta, async () => {
      const [sql, params] = autuar({ perfil: ID.perfil.marta_direx });
      await c.query(sql, params);
      await c.query(sql, params);
      expect((await nups()).slice(-2)).toEqual(["000453", "000454"]);
    }, ID.perfil.marta_direx);
    await c.query("begin");
    try {
      // Helena (admin da FAUR) também atua na FAUR/UPAN/GEFIN: para autuar é preciso estar numa área.
      const { rows } = await c.query(
        "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Helena Duarte') returning id",
        [U.helena, ID.entidade.FAUR, ID.unidade.UPAN, ID.area.UPAN_GEFIN],
      );
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.helena, role: "authenticated" })]);
      await emUso(c, rows[0].id); // com dois perfis, o perfil em uso vai no cabeçalho
      const [sql, params] = autuar({ perfil: rows[0].id, unidade: ID.unidade.UPAN, orgao: ID.orgao.SMS_CONT });
      await c.query(sql, params);
      expect(await nups()).toEqual(["000003", "000004"]);
      // Sem área, o admin não autua (só consulta pela Pesquisa).
      await emUso(c, ID.perfil.helena);
      const [sql2, params2] = autuar({ perfil: ID.perfil.helena, unidade: ID.unidade.UPAN, orgao: ID.orgao.SMS_CONT });
      await recusa(sql2, params2, "sem_area");
    } finally {
      await c.query("rollback");
    }
  });

  it.each([
    ["área não autua em outra unidade", U.juliana, { perfil: ID.perfil.juliana, unidade: ID.unidade.HCRI }, "sem_permissao"],
    ["monitora não autua", U.bianca, { perfil: ID.perfil.bianca }, "sem_permissao"],
    ["ente público não autua", U.cofin, { perfil: ID.perfil.cofin }, "sem_permissao"],
    ["não se usa perfil de outra pessoa", U.juliana, { perfil: ID.perfil.carlos }, "sem_permissao"],
    ["órgão de outra entidade", U.marta, { perfil: ID.perfil.marta_direx, orgao: ID.orgao.SMS_CONT }, "orgao_invalido"],
    ["unidade de outra entidade", U.marta, { perfil: ID.perfil.marta_direx, unidade: ID.unidade.UPAN }, "unidade_inativa"],
    ["área de outra entidade", U.marta, { perfil: ID.perfil.marta_direx, areas: [ID.area.UPAN_GEFIN] }, "destino_invalido"],
    ["recebimento no futuro", U.marta, { perfil: ID.perfil.marta_direx, recebido: "2999-01-01" }, "recebimento_futuro"],
    ["prazo em dias fora do limite", U.marta, { perfil: ID.perfil.marta_direx, dias: 0 }, "prazo_invalido"],
    ["data fixa antes do recebimento", U.marta, { perfil: ID.perfil.marta_direx, tipo: "data_fixa" as const, recebido: "2026-12-10", data: "2026-12-01" }, "prazo_invalido"],
  ])("recusa: %s", async (_, usuario, opcoes, hint) => {
    await como(c, usuario, async () => {
      const [sql, params] = autuar(opcoes);
      await recusa(sql, params, hint);
    }, "perfil" in opcoes ? opcoes.perfil : undefined);
  });

  it("área inativa não recebe processo", async () => {
    await como(c, U.marta, async () => {
      await c.query(
        "insert into area (id, entidade_id, unidade_id, sigla, nome, ativa) values ($1, $2, $3, 'INAT', 'Inativa', false)",
        [ID.area.NOVA, ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      const [sql, params] = autuar({ perfil: ID.perfil.marta_direx, areas: [ID.area.NOVA] });
      await recusa(sql, params, "destino_invalido");
    }, ID.perfil.marta_direx);
  });
});

describe("prazo corrido e em dias úteis", () => {
  const calc = async (inicio: string, dias: number, tipo: string) =>
    (
      await c.query("select public.calcular_prazo($1, $2, $3, $4)::text as d", [ID.entidade.HMTJ, inicio, dias, tipo])
    ).rows[0].d as string;

  it("corridos: soma os dias e, se cair em fim de semana ou feriado, vai para o próximo dia útil", async () => {
    await como(c, U.carlos, async () => {
      expect(await calc("2026-12-01", 10, "corridos")).toBe("2026-12-11"); // sexta
      expect(await calc("2026-12-15", 10, "corridos")).toBe("2026-12-28"); // 25 Natal, 26-27 fim de semana
    });
  });

  it("úteis: conta a partir do dia seguinte, sem fins de semana e feriados nacionais", async () => {
    await como(c, U.carlos, async () => {
      expect(await calc("2026-12-18", 5, "uteis")).toBe("2026-12-28"); // 21,22,23,24,(25 Natal),28
      expect(await calc("2026-11-19", 1, "uteis")).toBe("2026-11-23"); // 20/11 feriado, 21-22 fim de semana
    });
  });

  it("feriado da entidade conta só para ela; o admin cadastra e desativa", async () => {
    await como(c, U.marta, async () => {
      expect(await calc("2027-03-12", 1, "uteis")).toBe("2027-03-16"); // 15/03 feriado municipal (seed)
      await c.query("insert into feriado (entidade_id, data, descricao) values ($1, '2027-03-16', 'Ponto facultativo')", [ID.entidade.HMTJ]);
      expect(await calc("2027-03-12", 1, "uteis")).toBe("2027-03-17");
      await c.query("update feriado set ativo = false where entidade_id = $1 and data = '2027-03-16'", [ID.entidade.HMTJ]);
      expect(await calc("2027-03-12", 1, "uteis")).toBe("2027-03-16");
    });
    await como(c, U.helena, async () => {
      const r = await c.query("select public.calcular_prazo($1, '2027-03-12', 1, 'uteis')::text as d", [ID.entidade.FAUR]);
      expect(r.rows[0].d).toBe("2027-03-15");
      expect((await c.query("select count(*)::int as n from feriado where entidade_id is not null")).rows[0].n).toBe(0);
    });
  });

  it("feriado nacional e de outra entidade não são cadastráveis pelo admin", async () => {
    await como(c, U.marta, async () => {
      await expect(tenta("insert into feriado (data, descricao) values ('2027-06-01', 'Nacional')")).rejects.toThrow(/row-level security/);
      await expect(
        tenta("insert into feriado (entidade_id, data, descricao) values ($1, '2027-06-01', 'Outra')", [ID.entidade.FAUR]),
      ).rejects.toThrow(/row-level security/);
    });
    await como(c, U.carlos, async () => {
      await expect(
        tenta("insert into feriado (entidade_id, data, descricao) values ($1, '2027-06-01', 'Diretor')", [ID.entidade.HMTJ]),
      ).rejects.toThrow(/row-level security/);
    });
  });
});

describe("tramitar", () => {
  it("área com providências envia para outra área e sai do processo; a nova área passa a vê-lo", async () => {
    await como(c, U.juliana, async () => {
      await c.query("select public.tramitar($1, $2, $3, 'Levantar dados do faturamento', false)", [
        ID.perfil.juliana, P.METAS, [ID.area.HEAL_GEFIN],
      ]);
      expect(await abertas(P.METAS)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEFIN:providencias"]);
      const doc = await c.query("select id, titulo, autor_caminho from documento where processo_id = $1 and tipo = 'despacho' order by criado_em desc limit 1", [P.METAS]);
      expect(doc.rows[0]).toMatchObject({ titulo: "Despacho de encaminhamento", autor_caminho: "HMTJ/HEAL/GEMOD" });
      const texto = await c.query("select public.ler_documento($1, $2, $3) as t", [P.METAS, doc.rows[0].id, ID.perfil.juliana]);
      expect(texto.rows[0].t).toContain("Levantar dados do faturamento");
      const and = await c.query("select detalhe from andamento where processo_id = $1 and acao = 'tramitado'", [P.METAS]);
      expect(and.rows[0].detalhe).toMatchObject({ destinos: ["HMTJ/HEAL/GEFIN"], manteve_aberto: false });
    });
    await como(c, U.roberto, async () => {
      // Roberto só vê depois da tramitação: aqui a transação anterior foi desfeita.
      expect(await nups()).not.toContain("000412");
    });
  });

  it("tramitar simultâneo para várias áreas, inclusive de outra unidade, mantendo aberto", async () => {
    await como(c, U.carlos, async () => {
      await c.query("select public.tramitar($1, $2, $3, null, true)", [
        ID.perfil.carlos, P.INVENTARIO, [ID.area.HEAL_GEFIN, ID.area.HCRI_GEMOD],
      ]);
      expect(await abertas(P.INVENTARIO)).toEqual([
        "HMTJ/HCRI/GEMOD:providencias",
        "HMTJ/HEAL/DIR:providencias",
        "HMTJ/HEAL/GAS:conhecimento",
        "HMTJ/HEAL/GEFIN:providencias",
      ]);
      const docs = await c.query("select count(*)::int as n from documento where processo_id = $1 and tipo = 'despacho'", [P.INVENTARIO]);
      expect(docs.rows[0].n).toBe(0); // sem orientação, sem despacho
    });
  });

  it("recusas: sem processo aberto na área, destino já aberto, processo de outra unidade ou entidade", async () => {
    await como(c, U.roberto, async () => {
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.roberto, P.METAS, [ID.area.HEAL_GEPES]], "sem_permissao");
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.roberto, P.CUSTEIO, [ID.area.HEAL_GEPES]], "processo_concluido");
    });
    await como(c, U.carlos, async () => {
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.carlos, P.MANUTENCAO, [ID.area.HEAL_GEFIN]], "sem_destino");
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.carlos, P.REGULACAO, [ID.area.HEAL_GEFIN]], "sem_permissao");
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.carlos, P.FAUR, [ID.area.HEAL_GEFIN]], "sem_permissao");
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.carlos, P.INVENTARIO, [ID.area.UPAN_GEFIN]], "destino_invalido");
    });
    await como(c, U.bianca, async () => {
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.bianca, P.METAS, [ID.area.HEAL_GEFIN]], "sem_permissao");
    });
  });

  it("área só com conhecimento não tramita", async () => {
    await c.query("begin");
    try {
      // Juliana passa a ter só conhecimento no processo ESCALA.
      await c.query("insert into processo_area (processo_id, entidade_id, area_id, papel) values ($1, $2, $3, 'conhecimento')", [
        P.ESCALA, ID.entidade.HMTJ, ID.area.HEAL_GEMOD,
      ]);
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.juliana, role: "authenticated" })]);
      await recusa("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.juliana, P.ESCALA, [ID.area.HEAL_GEFIN]], "nao_aberto_na_area");
      await c.query("select public.concluir_na_area($1, $2)", [ID.perfil.juliana, P.ESCALA]);
      const and = await c.query("select acao from andamento where processo_id = $1 order by criado_em desc limit 1", [P.ESCALA]);
      expect(and.rows[0].acao).toBe("ciencia");
    } finally {
      await c.query("rollback");
    }
  });
});

describe("concluir na área", () => {
  it("última área com providências conclui e o processo volta para a diretoria da unidade", async () => {
    await como(c, U.juliana, async () => {
      await c.query("select public.concluir_na_area($1, $2)", [ID.perfil.juliana, P.METAS]);
      expect(await abertas(P.METAS)).toEqual(["HMTJ/HEAL/DIR:providencias", "HMTJ/HEAL/GAS:conhecimento"]);
      const and = await c.query("select acao, detalhe from andamento where processo_id = $1 order by criado_em desc, acao limit 2", [P.METAS]);
      expect(and.rows.map((r) => r.acao).sort()).toEqual(["concluido_area", "devolvido_diretoria"]);
      // Juliana continua vendo o processo (participou), mas não age mais nele.
      expect(await nups()).toEqual(["000412"]);
      await recusa("select public.concluir_na_area($1, $2)", [ID.perfil.juliana, P.METAS], "nao_aberto_na_area");
    });
  });

  it("com outra área ainda com providências, só fecha a própria", async () => {
    await como(c, U.juliana, async () => {
      // ESCALA: DITEC e GEPES com providências. Juliana não está nele; usa-se o METAS com GEFIN aberto.
      await c.query("select public.tramitar($1, $2, $3, null, true)", [ID.perfil.juliana, P.METAS, [ID.area.HEAL_GEFIN]]);
      await c.query("select public.concluir_na_area($1, $2)", [ID.perfil.juliana, P.METAS]);
      expect(await abertas(P.METAS)).toEqual(["HMTJ/HEAL/GAS:conhecimento", "HMTJ/HEAL/GEFIN:providencias"]);
    });
  });

  it("diretoria não conclui sozinha: responde ao órgão; com conhecimento, registra ciência", async () => {
    await como(c, U.carlos, async () => {
      await recusa("select public.concluir_na_area($1, $2)", [ID.perfil.carlos, P.INVENTARIO], "diretoria_responde");
      await c.query("select public.concluir_na_area($1, $2)", [ID.perfil.carlos, P.ESCALA]);
      expect(await abertas(P.ESCALA)).toEqual([
        "HMTJ/HEAL/DITEC:providencias",
        "HMTJ/HEAL/GAS:conhecimento",
        "HMTJ/HEAL/GEPES:providencias",
      ]);
    });
  });
});

describe("despacho e resposta", () => {
  it("despacho vira documento e andamento com o autor", async () => {
    await como(c, U.roberto, async () => {
      const { rows } = await c.query("select public.despachar($1, $2, 'Notas fiscais anexadas ao processo.') as id", [
        ID.perfil.roberto, P.MANUTENCAO,
      ]);
      const doc = await c.query("select tipo, autor_caminho, autor_nome from documento where id = $1", [rows[0].id]);
      expect(doc.rows).toEqual([{ tipo: "despacho", autor_caminho: "HMTJ/HEAL/GEFIN", autor_nome: "Roberto Lima" }]);
      // O andamento aponta para o documento, sem trecho do texto (que só sai com registro de acesso).
      const and = await c.query("select detalhe from andamento where processo_id = $1 and acao = 'despacho' order by criado_em desc limit 1", [P.MANUTENCAO]);
      expect(and.rows[0].detalhe).toEqual({ documento_id: rows[0].id });
      await recusa("select public.despachar($1, $2, ' ')", [ID.perfil.roberto, P.MANUTENCAO], "texto_vazio");
    });
  });

  it("diretor registra a resposta: numera o ofício, fecha todas as áreas e conclui o processo", async () => {
    await c.query("begin");
    try {
      await c.query("set local role authenticated");
      // A GEFIN devolve à diretoria (cumpre o retorno programado): sem pendências, a diretoria responde.
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.roberto, role: "authenticated" })]);
      await c.query("select public.tramitar($1, $2, $3, null, false)", [ID.perfil.roberto, P.MANUTENCAO, [ID.area.HEAL_DIR]]);
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.carlos, role: "authenticated" })]);
      const { rows } = await c.query("select public.responder($1, $2, $3) as id", [
        ID.perfil.carlos, P.MANUTENCAO, "Senhores, encaminhamos as notas fiscais solicitadas.",
      ]);
      const doc = await c.query("select tipo, titulo from documento where id = $1", [rows[0].id]);
      expect(doc.rows[0].tipo).toBe("oficio_resposta");
      expect(doc.rows[0].titulo).toMatch(/^Ofício nº 119\/\d{4} · HMTJ\/HEAL$/);
      expect(await abertas(P.MANUTENCAO)).toEqual([]);
      const p = await c.query("select concluido_em is not null as concluido from processo where id = $1", [P.MANUTENCAO]);
      expect(p.rows[0].concluido).toBe(true);
      const and = await c.query("select detalhe from andamento where processo_id = $1 and acao = 'respondido'", [P.MANUTENCAO]);
      expect(and.rows[0].detalhe).toMatchObject({ orgao: "SES/COFIN", no_prazo: true, atraso_dias: 0 });
      expect((await c.query("select count(*)::int as n from andamento where processo_id = $1 and acao = 'conclusao_excepcional'", [P.MANUTENCAO])).rows[0].n).toBe(0);
      // Concluído: nada mais se faz nele.
      await recusa("select public.despachar($1, $2, 'Depois')", [ID.perfil.carlos, P.MANUTENCAO], "processo_concluido");
    } finally {
      await c.query("rollback");
    }
  });

  it("numeração do ofício não trunca depois do 999", async () => {
    await c.query("begin");
    try {
      await c.query(
        "update privado.sequencia set ultimo = 999 where entidade_id = $1 and tipo = 'oficio_resposta'",
        [ID.entidade.HMTJ],
      );
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.carlos, role: "authenticated" })]);
      const { rows } = await c.query("select public.responder($1, $2, $3, null, null, $4) as id", [
        ID.perfil.carlos, P.MANUTENCAO, "Senhores, encaminhamos as notas fiscais solicitadas.",
        "Conclusão excepcional para o teste de numeração.",
      ]);
      const doc = await c.query("select titulo from documento where id = $1 and tipo = 'oficio_resposta'", [rows[0].id]);
      expect(doc.rows[0].titulo).toMatch(/^Ofício nº 1000\/\d{4} · HMTJ\/HEAL$/);
    } finally {
      await c.query("rollback");
    }
  });

  it("resposta fora do prazo registra o atraso", async () => {
    await c.query("begin");
    try {
      await c.query("set local role authenticated");
      // GEMOD conclui, o processo volta para a diretoria, que responde depois do prazo.
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.juliana, role: "authenticated" })]);
      await c.query("select public.concluir_na_area($1, $2)", [ID.perfil.juliana, P.METAS]);
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.carlos, role: "authenticated" })]);
      await c.query("select public.responder($1, $2, $3)", [ID.perfil.carlos, P.METAS, "Encaminhamos o relatório solicitado."]);
      const and = await c.query("select detalhe from andamento where processo_id = $1 and acao = 'respondido'", [P.METAS]);
      expect(and.rows[0].detalhe).toMatchObject({ no_prazo: false, atraso_dias: 2 });
    } finally {
      await c.query("rollback");
    }
  });

  it("recusas da resposta: área sem providências, outra entidade, texto curto", async () => {
    await como(c, U.roberto, async () => {
      await recusa("select public.responder($1, $2, 'Resposta qualquer longa')", [ID.perfil.roberto, P.METAS], "sem_permissao");
    });
    await como(c, U.helena, async () => {
      await recusa("select public.responder($1, $2, 'Resposta qualquer longa')", [ID.perfil.helena, P.METAS], "sem_permissao");
    });
    await como(c, U.carlos, async () => {
      await recusa("select public.responder($1, $2, 'curta')", [ID.perfil.carlos, P.INVENTARIO], "texto_vazio");
    });
  });
});

describe("reorganização da estrutura", () => {
  it("admin redistribui os processos abertos de uma área, com andamento; aí a área pode ser desativada", async () => {
    await como(c, U.marta, async () => {
      // A pessoa fictícia da HCRI/GEMOD sai: só os processos seguram a área.
      await c.query("update perfil set ativo = false where id = $1", [ID.perfil.hcri_gemod]);
      await recusa("update area set ativa = false where id = $1", [ID.area.HCRI_GEMOD], "area_com_processos");
      const { rows } = await c.query("select public.redistribuir_processos($1, $2, $3) as n", [
        ID.perfil.marta, ID.area.HCRI_GEMOD, ID.area.HCRI_DIR,
      ]);
      // O retorno que a GEMOD devia à própria diretoria perde o sentido: é cancelado, com registro.
      expect(rows[0].n).toEqual({ processos: 1, retornos_transferidos: 0, retornos_cancelados: 1 });
      // A diretoria tinha conhecimento; recebendo providências, providências prevalece.
      expect(await abertas(P.REGULACAO)).toEqual(["HMTJ/HCRI/DIR:providencias", "HMTJ/HCRI/GAS:conhecimento"]);
      const and = await c.query("select detalhe from andamento where processo_id = $1 and acao = 'redistribuido'", [P.REGULACAO]);
      expect(and.rows[0].detalhe).toEqual({ origem: "HMTJ/HCRI/GEMOD", destino: "HMTJ/HCRI/DIR", papel: "providencias" });
      await c.query("update area set ativa = false where id = $1", [ID.area.HCRI_GEMOD]);
    });
  });

  it("só o admin redistribui, e só para área disponível da mesma entidade", async () => {
    await como(c, U.carlos, async () => {
      await recusa("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.carlos, ID.area.HEAL_GEFIN, ID.area.HEAL_DIR], "sem_permissao");
    });
    await como(c, U.marta, async () => {
      await recusa("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.marta, ID.area.HEAL_GEFIN, ID.area.UPAN_GEFIN], "destino_invalido");
      await recusa("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.marta, ID.area.HEAL_GEFIN, ID.area.HEAL_GEFIN], "destino_invalido");
    });
  });

  it("unidade com processos em aberto não é desativada", async () => {
    await c.query("begin");
    try {
      // Sem perfis na HCRI, só os processos seguram a unidade.
      await c.query("update perfil set ativo = false where unidade_id = $1", [ID.unidade.HCRI]);
      await recusa("update unidade set ativa = false where id = $1", [ID.unidade.HCRI], "unidade_com_processos");
    } finally {
      await c.query("rollback");
    }
  });

  it("contagem de providências abertas por área respeita o RLS", async () => {
    const contagem = async () =>
      Object.fromEntries((await c.query("select area_id, abertos from vw_area_processos")).rows.map((r) => [r.area_id, r.abertos]));
    await como(c, U.marta, async () => {
      const n = await contagem();
      const direto = await c.query(
        "select count(*)::int as n from processo_area where area_id = $1 and aberta and papel = 'providencias'",
        [ID.area.HEAL_GEMOD],
      );
      expect(n[ID.area.HEAL_GEMOD]).toBe(direto.rows[0].n);
      expect(n[ID.area.HEAL_GEMOD]).toBeGreaterThan(0);
    });
    await como(c, U.helena, async () => {
      expect((await contagem())[ID.area.HEAL_GEMOD]).toBeUndefined();
    });
    await como(c, null, async () => {
      await expect(tenta("select * from vw_area_processos")).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("unidade com providências abertas de processo de outra unidade não é desativada", async () => {
    await c.query("begin");
    try {
      await c.query("set local role authenticated");
      // METAS é da HEAL; a GEMOD envia para a UPAS, que não tem perfis nem processos próprios abertos.
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.juliana, role: "authenticated" })]);
      await c.query("select public.tramitar($1, $2, $3, null, true)", [ID.perfil.juliana, P.METAS, [ID.area.UPAS_DIR]]);
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.marta, role: "authenticated" })]);
      await emUso(c, ID.perfil.marta); // dois perfis: a administração vai no cabeçalho, como no app
      // A pessoa fictícia da UPAS sai depois de receber: só o processo segura a unidade.
      await c.query("update perfil set ativo = false where id = $1", [ID.perfil.upas_dir]);
      await recusa("update unidade set ativa = false where id = $1", [ID.unidade.UPAS], "unidade_com_processos");
      await c.query("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.marta, ID.area.UPAS_DIR, ID.area.HEAL_DIR]);
      await c.query("update unidade set ativa = false where id = $1", [ID.unidade.UPAS]);
    } finally {
      await c.query("rollback");
    }
  });
});

describe("registro de acesso a documentos (LGPD)", () => {
  it("o texto só sai por ler_documento, que registra o acesso na mesma operação", async () => {
    await como(c, U.juliana, async () => {
      const { rows } = await c.query("select public.ler_documento($1, $2, $3) as t", [P.METAS, ID.documento.OFICIO_METAS, ID.perfil.juliana]);
      expect(rows[0].t.length).toBeGreaterThan(10);
      const r = await c.query("select documento_id, user_id from acesso_documento");
      expect(r.rows).toEqual([{ documento_id: ID.documento.OFICIO_METAS, user_id: U.juliana }]);
      // Processo que não vê, ou documento de outro processo: nada sai e nada se registra.
      await recusa("select public.ler_documento($1, $2, $3)", [P.MANUTENCAO, ID.documento.OFICIO_MANUTENCAO, ID.perfil.juliana], "sem_permissao");
      await recusa("select public.ler_documento($1, $2, $3)", [P.METAS, ID.documento.OFICIO_MANUTENCAO, ID.perfil.juliana], "sem_permissao");
    });
  });

  it("leitura direta do texto pela API é negada; metadados continuam legíveis", async () => {
    await como(c, U.juliana, async () => {
      const meta = await c.query("select id, titulo, autor_caminho from documento where id = $1", [ID.documento.OFICIO_METAS]);
      expect(meta.rows).toHaveLength(1);
      await expect(tenta("select texto from documento where id = $1", [ID.documento.OFICIO_METAS])).rejects.toMatchObject({ code: "42501" });
      await expect(tenta("select * from documento", [])).rejects.toMatchObject({ code: "42501" });
      expect((await c.query("select count(*)::int as n from acesso_documento")).rows[0].n).toBe(0);
    });
  });

  it("diretor não lê os acessos de outras pessoas; admin lê", async () => {
    await c.query("begin");
    try {
      await c.query("insert into acesso_documento (entidade_id, documento_id, user_id) values ($1, $2, $3)", [
        ID.entidade.HMTJ, ID.documento.OFICIO_METAS, U.juliana,
      ]);
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.carlos, role: "authenticated" })]);
      expect((await c.query("select count(*)::int as n from acesso_documento")).rows[0].n).toBe(0);
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.marta, role: "authenticated" })]);
      expect((await c.query("select count(*)::int as n from acesso_documento")).rows[0].n).toBe(1);
    } finally {
      await c.query("rollback");
    }
  });
});
