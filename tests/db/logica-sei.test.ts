import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Fase 2.1 · lógica do SEI: recebimento, atribuição, enviar, retorno programado, reabrir,
// resposta só pela diretoria, rascunho e conteúdo só para áreas participantes.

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

/** Transação desfeita no fim; `quem` troca o usuário da sessão no meio do teste. */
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
async function recusa(sql: string, params: unknown[], hint: string) {
  await expect(tenta(sql, params)).rejects.toMatchObject({ hint });
}

/** Data relativa a hoje (calculada antes de trocar de papel). */
let hoje: string;
const dia = (n: number) => new Date(Date.parse(`${hoje}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
beforeAll(async () => {
  hoje = (await c.query("select privado.hoje()::text as d")).rows[0].d;
});

const linha = async (processo: string, area: string) =>
  (
    await c.query(
      "select aberta, papel, origem, recebida_em is not null as recebida, recebida_por, atribuida_a, atribuida_nome from processo_area where processo_id = $1 and area_id = $2",
      [processo, area],
    )
  ).rows[0];
const ultimas = async (processo: string, n = 1) =>
  (
    await c.query("select acao, usuario_nome, detalhe from andamento where processo_id = $1 order by criado_em desc, ordem desc limit $2", [
      processo,
      n,
    ])
  ).rows;
const retornos = async (processo: string) =>
  (
    await c.query(
      `select vo.caminho as origem, vd.caminho as destino, r.data::text as data, r.situacao
       from retorno_programado r join vw_area vo on vo.id = r.area_origem_id join vw_area vd on vd.id = r.area_destino_id
       where r.processo_id = $1 order by vd.caminho, vo.caminho`,
      [processo],
    )
  ).rows;

const TRAMITAR = "select public.tramitar($1, $2, $3, null, $4, $5)";
const SALVAR = "select public.salvar_rascunho($1, $2, $3, $4, $5, $6) as r";
/** Salva a minuta como quem a abriu em (rascunho, versao); ambos nulos = minuta nova. */
const salvar = async (perfil: string, processo: string, tipo: string, texto: string, rascunho: string | null = null, versao: number | null = null) =>
  (await c.query(SALVAR, [perfil, processo, tipo, texto, rascunho, versao])).rows[0].r as { id: string; versao: number };
const FINALIZAR = "select public.finalizar_despacho($1, $2, $3, $4, $5) as id";

describe("recebimento (vermelho até alguém da área abrir)", () => {
  it("chega em vermelho; o primeiro que abre recebe e fica no histórico; abrir de novo não repete", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], true, null]);
      expect(await linha(P.INVENTARIO, A.HEAL_GEMOD)).toMatchObject({ aberta: true, origem: "recebido", recebida: false });

      await quem(U.juliana);
      await recusa("select public.atribuir($1, $2, $3)", [PF.juliana, P.INVENTARIO, U.juliana], "nao_recebido");
      expect((await c.query("select public.receber($1, $2) as r", [PF.juliana, P.INVENTARIO])).rows[0].r).toBe(true);
      expect(await linha(P.INVENTARIO, A.HEAL_GEMOD)).toMatchObject({ recebida: true, recebida_por: U.juliana });
      expect(await ultimas(P.INVENTARIO)).toMatchObject([{ acao: "recebido", usuario_nome: "Juliana Costa" }]);
      expect((await c.query("select public.receber($1, $2) as r", [PF.juliana, P.INVENTARIO])).rows[0].r).toBe(false);
      expect((await c.query("select count(*)::int as n from andamento where processo_id = $1 and acao = 'recebido'", [P.INVENTARIO])).rows[0].n).toBe(1);
    });
  });

  it("quem não está numa área aberta no processo não recebe nada", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      expect((await c.query("select public.receber($1, $2) as r", [PF.marta, P.ESCALA])).rows[0].r).toBe(false);
      await quem(U.marta, PF.marta_direx);
      expect((await c.query("select public.receber($1, $2) as r", [PF.marta_direx, P.ESCALA])).rows[0].r).toBe(false);
    });
  });

  it("autuar: a área que autua é 'gerado', recebida e atribuída a quem autuou; as outras chegam em vermelho", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const { rows } = await c.query(
        `select public.autuar($1, $2, $3, 'Solicitação de informações', 'Assunto de teste', null, null,
          'Texto fictício do documento recebido.', null, 'corridos', 10, null, '{}', null) as id`,
        [PF.juliana, ID.unidade.HEAL, ID.orgao.GEMOD],
      );
      expect(await linha(rows[0].id, A.HEAL_GEMOD)).toMatchObject({
        aberta: true, papel: "providencias", origem: "gerado", recebida: true, atribuida_a: U.juliana, atribuida_nome: "Juliana Costa",
      });
      expect(await linha(rows[0].id, A.HEAL_DIR)).toMatchObject({ aberta: true, papel: "conhecimento", origem: "recebido", recebida: false, atribuida_a: null });
    });
  });
});

describe("atribuição", () => {
  it("uma pessoa da área por vez; tirar a atribuição; fica no histórico", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const pessoas = await c.query("select user_id, nome from public.pessoas_da_area($1)", [PF.carlos]);
      expect(pessoas.rows).toEqual([{ user_id: U.carlos, nome: "Carlos Mendes" }]);
      await recusa("select public.atribuir($1, $2, $3)", [PF.carlos, P.INVENTARIO, U.juliana], "usuario_fora_da_area");
      await c.query("select public.atribuir($1, $2, null)", [PF.carlos, P.INVENTARIO]);
      expect(await linha(P.INVENTARIO, A.HEAL_DIR)).toMatchObject({ atribuida_a: null, atribuida_nome: null });
      expect(await ultimas(P.INVENTARIO)).toMatchObject([{ acao: "atribuido", detalhe: { para: null } }]);
      await c.query("select public.atribuir($1, $2, $3)", [PF.carlos, P.INVENTARIO, U.carlos]);
      expect(await ultimas(P.INVENTARIO)).toMatchObject([{ acao: "atribuido", detalhe: { para: "Carlos Mendes" } }]);
    });
  });

  it("a atribuição cai quando o processo sai da área; ao voltar, chega em vermelho", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], false, null]);
      expect(await linha(P.INVENTARIO, A.HEAL_DIR)).toMatchObject({ aberta: false, atribuida_a: null });
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_DIR], false, null]);
      expect(await linha(P.INVENTARIO, A.HEAL_DIR)).toMatchObject({ aberta: true, recebida: false, atribuida_a: null });
      expect(await linha(P.INVENTARIO, A.HEAL_GEMOD)).toMatchObject({ aberta: false });
    });
  });

  it("ninguém altera recebimento ou atribuição direto pela API", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      await expect(tenta("update processo_area set atribuida_a = null")).rejects.toThrow(/permission denied/);
      await expect(tenta("insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data) values ($1, $2, $3, $4, $5)", [
        ID.entidade.HMTJ, P.INVENTARIO, A.HEAL_DIR, A.HEAL_GEFIN, dia(5),
      ])).rejects.toThrow(/permission denied/);
      await expect(tenta("update rascunho set texto = 'x'")).rejects.toThrow(/permission denied/);
    });
  });
});

describe("retorno programado", () => {
  it("destino com retorno não conclui nem repassa sem devolver; em cascata mantendo aberto; devolver cumpre o retorno", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      await recusa(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], true, hoje], "retorno_invalido");
      await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], true, dia(5)]);
      expect(await retornos(P.INVENTARIO)).toEqual([{ origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEMOD", data: dia(5), situacao: "pendente" }]);
      expect((await ultimas(P.INVENTARIO))[0].detalhe).toMatchObject({ retorno: dia(5), devolvido_para: [] });

      await quem(U.juliana);
      await c.query("select public.receber($1, $2)", [PF.juliana, P.INVENTARIO]);
      await recusa("select public.concluir_na_area($1, $2)", [PF.juliana, P.INVENTARIO], "retorno_pendente");
      await recusa(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_GEFIN], false, null], "retorno_pendente");
      // Cascata: repassa à GEFIN mantendo aberto e com o seu próprio retorno.
      await c.query(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_GEFIN], true, dia(3)]);
      // Devolve à diretoria (que manteve aberto): retorno cumprido, GEMOD sai, DIR recebe de novo em vermelho.
      await c.query(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_DIR], false, null]);
      expect(await retornos(P.INVENTARIO)).toEqual([
        { origem: "HMTJ/HEAL/GEMOD", destino: "HMTJ/HEAL/GEFIN", data: dia(3), situacao: "pendente" },
        { origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEMOD", data: dia(5), situacao: "devolvido" },
      ]);
      expect(await linha(P.INVENTARIO, A.HEAL_GEMOD)).toMatchObject({ aberta: false });
      expect(await linha(P.INVENTARIO, A.HEAL_DIR)).toMatchObject({ aberta: true, papel: "providencias", recebida: false });
      expect((await ultimas(P.INVENTARIO))[0].detalhe).toMatchObject({ destinos: ["HMTJ/HEAL/DIR"], devolvido_para: ["HMTJ/HEAL/DIR"] });
    });
  });

  it("quem deu o prazo prorroga ou cancela, com histórico; o destino não", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const id = (await c.query("select id from retorno_programado where processo_id = $1", [P.MANUTENCAO])).rows[0].id;
      await recusa("select public.prorrogar_retorno($1, $2, $3)", [PF.roberto, id, dia(10)], "sem_permissao");
      await recusa("select public.concluir_na_area($1, $2)", [PF.roberto, P.MANUTENCAO], "retorno_pendente");
      await quem(U.carlos);
      await recusa("select public.prorrogar_retorno($1, $2, $3)", [PF.carlos, id, dia(-1)], "retorno_invalido");
      await c.query("select public.prorrogar_retorno($1, $2, $3)", [PF.carlos, id, dia(10)]);
      expect(await ultimas(P.MANUTENCAO)).toMatchObject([
        { acao: "retorno_prorrogado", detalhe: { destino: "HMTJ/HEAL/GEFIN", de: dia(1), para: dia(10) } },
      ]);
      await c.query("select public.cancelar_retorno($1, $2)", [PF.carlos, id]);
      expect((await retornos(P.MANUTENCAO))[0].situacao).toBe("cancelado");
      await recusa("select public.cancelar_retorno($1, $2)", [PF.carlos, id], "retorno_encerrado");
      await quem(U.roberto);
      await c.query("select public.concluir_na_area($1, $2)", [PF.roberto, P.MANUTENCAO]);
      expect(await linha(P.MANUTENCAO, A.HEAL_GEFIN)).toMatchObject({ aberta: false });
    });
  });

  it("quadros 'para devolver' e 'aguardando retorno' respeitam o RLS", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const ctrl = await c.query("select nup, retorno_data::text as d, retorno_origem from vw_controle where area_id = $1", [A.HEAL_GEFIN]);
      expect(ctrl.rows).toEqual([{ nup: expect.stringMatching(/000431$/), d: dia(1), retorno_origem: "HMTJ/HEAL/DIR" }]);
      await quem(U.carlos);
      const aguardando = await c.query("select destino_caminho, data::text as d from vw_retorno where area_origem_id = $1", [A.HEAL_DIR]);
      expect(aguardando.rows).toEqual([{ destino_caminho: "HMTJ/HEAL/GEFIN", d: dia(1) }]);
      await quem(U.helena);
      expect((await c.query("select count(*)::int as n from vw_retorno")).rows[0].n).toBe(0);
      expect((await c.query("select count(*)::int as n from vw_controle")).rows[0].n).toBe(1); // só o da FAUR
    });
  });

  it("redistribuir leva junto o retorno devido pela área", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_GEFIN, A.HEAL_GEPES]);
      expect(await retornos(P.MANUTENCAO)).toMatchObject([{ origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEPES", situacao: "pendente" }]);
    });
  });
});

describe("reabrir na área", () => {
  it("área por onde passou reabre; fica recebida e atribuída a quem reabriu", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      await c.query("select public.reabrir($1, $2)", [PF.juliana, P.METAS]);
      expect(await linha(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: true, papel: "providencias", recebida: true, atribuida_a: U.juliana });
      expect(await ultimas(P.METAS)).toMatchObject([{ acao: "reaberto", usuario_nome: "Juliana Costa" }]);
      await recusa("select public.reabrir($1, $2)", [PF.juliana, P.METAS], "ja_aberto");
    });
  });

  it("recusas: não passou pela área, processo respondido, processo que não vê, sem área", async () => {
    await c.query("begin");
    try {
      // Processo da HEAL em que a diretoria nunca esteve (o diretor vê pela unidade).
      await c.query("delete from processo_area where processo_id = $1 and area_id = $2", [P.METAS, A.HEAL_DIR]);
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.carlos, role: "authenticated" })]);
      await recusa("select public.reabrir($1, $2)", [PF.carlos, P.METAS], "nao_participou");
    } finally {
      await c.query("rollback");
    }
    await cenario(async (quem) => {
      await quem(U.marta, PF.marta_direx);
      await recusa("select public.reabrir($1, $2)", [PF.marta_direx, P.METAS], "sem_permissao"); // como DIREX, não vê
      await quem(U.marta);
      await recusa("select public.reabrir($1, $2)", [PF.marta, P.METAS], "sem_area");
      await quem(U.roberto);
      await recusa("select public.reabrir($1, $2)", [PF.roberto, P.CUSTEIO], "processo_concluido");
      await recusa("select public.reabrir($1, $2)", [PF.roberto, P.METAS], "sem_permissao");
    });
  });
});

describe("agir exige estar numa área com o processo aberto", () => {
  it("admin sem área consulta mas não age; despacho só na área em que o processo está aberto", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      await recusa("select public.despachar($1, $2, 'Texto')", [PF.marta, P.METAS], "sem_area");
      await recusa(TRAMITAR, [PF.marta, P.METAS, [A.HEAL_GEFIN], false, null], "sem_area");
      await quem(U.carlos);
      // METAS: a diretoria já registrou ciência (linha fechada).
      await recusa("select public.despachar($1, $2, 'Texto')", [PF.carlos, P.METAS], "nao_aberto_na_area");
      await recusa(TRAMITAR, [PF.carlos, P.METAS, [A.HEAL_GEFIN], false, null], "nao_aberto_na_area");
    });
  });

  it("só a diretoria da unidade responde; a resposta encerra os retornos pendentes", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      await recusa("select public.responder($1, $2, 'Resposta qualquer longa')", [PF.roberto, P.MANUTENCAO], "so_diretoria_responde");
      await quem(U.juliana);
      await recusa("select public.responder($1, $2, 'Resposta qualquer longa')", [PF.juliana, P.METAS], "so_diretoria_responde");
      await quem(U.carlos);
      // A GEFIN ainda tem providências e deve o retorno: sem justificativa, a resposta é recusada.
      await recusa("select public.responder($1, $2, 'Encaminhamos as notas fiscais solicitadas.')", [PF.carlos, P.MANUTENCAO], "pendencias_abertas");
      await recusa("select public.responder($1, $2, 'Encaminhamos as notas fiscais solicitadas.', null, null, 'curta')", [PF.carlos, P.MANUTENCAO], "pendencias_abertas");
      await c.query("select public.responder($1, $2, 'Encaminhamos as notas fiscais solicitadas.', null, null, $3)", [
        PF.carlos, P.MANUTENCAO, "Órgão concedeu dispensa da manifestação da GEFIN (fictício).",
      ]);
      expect((await retornos(P.MANUTENCAO))[0].situacao).toBe("cancelado");
      // Conclusão excepcional auditável: justificativa nos autos, pendências encerradas no andamento.
      const exc = (await c.query("select detalhe from andamento where processo_id = $1 and acao = 'conclusao_excepcional'", [P.MANUTENCAO])).rows[0].detalhe;
      expect(exc).toMatchObject({
        providencias: ["HMTJ/HEAL/GEFIN"],
        retornos: [{ origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEFIN" }],
      });
      expect(JSON.stringify(exc)).not.toContain("dispensa");
      const just = (await c.query("select titulo, tipo from documento where id = $1", [exc.documento_id])).rows[0];
      expect(just).toEqual({ titulo: "Justificativa de conclusão com pendências", tipo: "despacho" });
    });
  });
});

describe("rascunho (minuta da área)", () => {
  it("salvar cria ou atualiza; só a área autora lê; não entra no histórico", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const antes = (await c.query("select count(*)::int as n from andamento where processo_id = $1", [P.MANUTENCAO])).rows[0].n;
      const v1 = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Primeira versão");
      const v2 = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Segunda versão", v1.id, 1);
      expect(v2).toEqual({ id: v1.id, versao: 2 });
      const id1 = v1.id;
      expect((await c.query("select texto, autor_nome, versao from public.minutas($1, $2)", [PF.roberto, P.MANUTENCAO])).rows).toEqual([
        { texto: "Segunda versão", autor_nome: "Roberto Lima", versao: 2 },
      ]);
      // Sem leitura direta da tabela: as minutas saem só pela área em que se está.
      await expect(tenta("select * from rascunho")).rejects.toThrow(/permission denied/);
      expect((await c.query("select count(*)::int as n from andamento where processo_id = $1", [P.MANUTENCAO])).rows[0].n).toBe(antes);
      await recusa(SALVAR, [PF.roberto, P.MANUTENCAO, "oficio_resposta", "Minuta", null, null], "so_diretoria_responde");
      await recusa(SALVAR, [PF.roberto, P.CUSTEIO, "despacho", "Minuta", null, null], "processo_concluido");
      await quem(U.carlos); // diretoria vê o processo, mas não a minuta da GEFIN
      expect((await c.query("select count(*)::int as n from public.minutas($1, $2)", [PF.carlos, P.MANUTENCAO])).rows[0].n).toBe(0);
      await recusa("select public.excluir_rascunho($1, $2, 2)", [PF.carlos, id1], "sem_permissao");
      // A diretoria não finaliza a minuta da GEFIN: para ela, essa minuta não existe.
      await recusa(FINALIZAR, [PF.carlos, P.MANUTENCAO, "Texto qualquer", id1, 2], "minuta_alterada");
    });
  });

  it("finalizar vira documento imutável; excluir fica no histórico sem o texto", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Notas fiscais anexadas.");
      const doc = (await c.query(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Notas fiscais anexadas.", r.id, r.versao])).rows[0].id;
      expect((await c.query("select tipo, autor_caminho from documento where id = $1", [doc])).rows).toEqual([{ tipo: "despacho", autor_caminho: "HMTJ/HEAL/GEFIN" }]);
      expect((await c.query("select public.ler_documento($1, $2, $3) as t", [P.MANUTENCAO, doc, PF.roberto])).rows[0].t).toBe("Notas fiscais anexadas.");
      expect((await c.query("select count(*)::int as n from public.minutas($1, $2)", [PF.roberto, P.MANUTENCAO])).rows[0].n).toBe(0);

      const r2 = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Rascunho descartado com dado sensível");
      await c.query("select public.excluir_rascunho($1, $2, $3)", [PF.roberto, r2.id, r2.versao]);
      const [ultimo] = await ultimas(P.MANUTENCAO);
      expect(ultimo).toMatchObject({ acao: "rascunho_excluido", detalhe: { tipo: "despacho" } });
      expect(JSON.stringify(ultimo.detalhe)).not.toContain("sensível");
    });
  });

  it("minuta de resposta da diretoria vira o ofício ao responder", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const r = (await salvar(PF.carlos, P.INVENTARIO, "oficio_resposta", "Senhores, segue o inventário solicitado.")).id;
      // A minuta de resposta não vira despacho: finalizar_despacho só olha a minuta de despacho.
      await recusa(FINALIZAR, [PF.carlos, P.INVENTARIO, "Despacho qualquer", r, 1], "minuta_alterada");
      await c.query("select public.responder($1, $2, 'Senhores, segue o inventário solicitado.', $3, 1)", [PF.carlos, P.INVENTARIO, r]);
      expect((await c.query("select count(*)::int as n from public.minutas($1, $2)", [PF.carlos, P.INVENTARIO])).rows[0].n).toBe(0);
    });
  });
});

describe("conteúdo só para áreas por onde o processo passou (decisão a)", () => {
  it("admin sem área e monitora veem os metadados, não o texto; nada é registrado", async () => {
    await cenario(async (quem) => {
      for (const [usuario, perfil] of [[U.marta, PF.marta], [U.bianca, PF.bianca]] as const) {
        await quem(usuario, perfil);
        expect((await c.query("select count(*)::int as n from documento where id = $1", [ID.documento.OFICIO_METAS])).rows[0].n).toBe(1);
        await recusa("select public.ler_documento($1, $2, $3)", [P.METAS, ID.documento.OFICIO_METAS, perfil], "conteudo_restrito");
      }
      // Na DIREX (perfil em uso), a Marta não vê o processo: nem os metadados (Fase 2.2).
      await quem(U.marta, PF.marta_direx);
      expect((await c.query("select count(*)::int as n from documento where id = $1", [ID.documento.OFICIO_METAS])).rows[0].n).toBe(0);
      await recusa("select public.ler_documento($1, $2, $3)", [P.METAS, ID.documento.OFICIO_METAS, PF.marta_direx], "sem_permissao");
      // Perfil de outra pessoa não serve.
      await recusa("select public.ler_documento($1, $2, $3)", [P.METAS, ID.documento.OFICIO_METAS, PF.carlos], "sem_permissao");
      await quem(U.carlos); // a diretoria participou (ciência)
      expect((await c.query("select public.ler_documento($1, $2, $3) as t", [P.METAS, ID.documento.OFICIO_METAS, PF.carlos])).rows[0].t.length).toBeGreaterThan(10);
      await quem(U.marta);
      const acessos = await c.query("select user_id from acesso_documento");
      expect(acessos.rows).toEqual([{ user_id: U.carlos }]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Revisão do PR #3 (Codex) e ajustes do plano aprovado: um teste de regressão por apontamento.

const eventos = async (processo: string, area: string) =>
  (
    await c.query(
      `select ciclo, evento, papel, usuario_nome from evento_area
       where processo_id = $1 and area_id = $2 order by ordem`,
      [processo, area],
    )
  ).rows;

describe("revisão: nenhum prazo fica sem quem o cumpra ou cobre", () => {
  it("área que espera retorno não é desativada antes da redistribuição (IMPORTANTE 1)", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      // A GEMOD envia à GEFIN com retorno e sai do processo: fica só esperando.
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, dia(5)]);
      await quem(U.marta);
      await c.query("update perfil set ativo = false where id = $1", [PF.juliana]);
      await recusa("update area set ativa = false where id = $1", [A.HEAL_GEMOD], "area_com_retornos");
      // Redistribuída, quem espera passa a ser a GEPES; aí a GEMOD pode ser desativada.
      const r = (await c.query("select public.redistribuir_processos($1, $2, $3) as r", [PF.marta, A.HEAL_GEMOD, A.HEAL_GEPES])).rows[0].r;
      expect(r).toEqual({ processos: 0, retornos_transferidos: 1, retornos_cancelados: 0 });
      expect(await retornos(P.METAS)).toEqual([
        { origem: "HMTJ/HEAL/GEPES", destino: "HMTJ/HEAL/GEFIN", data: dia(5), situacao: "pendente" },
      ]);
      await c.query("update area set ativa = false where id = $1", [A.HEAL_GEMOD]);
      // A GEFIN consegue devolver.
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.METAS, [A.HEAL_GEPES], false, null]);
      expect((await retornos(P.METAS))[0].situacao).toBe("devolvido");
    });
  });

  it("unidade com retorno pendente nas suas áreas não é desativada", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.UPAS_DIR], true, dia(5)]);
      // Isola a regra: a UPAS fica sem processo aberto, mas a UPAS/DIR ainda deve o retorno.
      await c.query("reset role");
      await c.query("update processo_area set aberta = false, fechada_em = now() where processo_id = $1 and area_id = $2", [P.METAS, A.UPAS_DIR]);
      // A pessoa fictícia da UPAS sai (sem perfis, só o retorno segura a unidade).
      await c.query("update perfil set ativo = false where unidade_id = $1", [ID.unidade.UPAS]);
      await c.query("set local role authenticated");
      await quem(U.marta);
      await recusa("update unidade set ativa = false where id = $1", [ID.unidade.UPAS], "unidade_com_retornos");
    });
  });

  it("redistribuição registra cada retorno cancelado ou transferido (IMPORTANTE 2)", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      // REGULACAO: a HCRI/DIR espera retorno da HCRI/GEMOD; redistribuir a GEMOD para a própria DIR cancela.
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HCRI_GEMOD, A.HCRI_DIR]);
      const cancelado = (await c.query("select usuario_nome, detalhe from andamento where processo_id = $1 and acao = 'retorno_cancelado'", [P.REGULACAO])).rows;
      expect(cancelado).toEqual([{
        usuario_nome: "Marta Ribeiro",
        detalhe: {
          destino: "HMTJ/HCRI/GEMOD", origem: "HMTJ/HCRI/DIR", data: dia(-1), motivo: "redistribuicao",
          de: "HMTJ/HCRI/GEMOD", para: "HMTJ/HCRI/DIR",
        },
      }]);
      // MANUTENCAO: a GEFIN deve à DIR; redistribuir a GEFIN para a GEPES transfere, com registro.
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_GEFIN, A.HEAL_GEPES]);
      const transf = (await c.query("select detalhe from andamento where processo_id = $1 and acao = 'retorno_redistribuido'", [P.MANUTENCAO])).rows;
      expect(transf).toEqual([{ detalhe: { papel: "destino", de: "HMTJ/HEAL/GEFIN", para: "HMTJ/HEAL/GEPES", outra: "HMTJ/HEAL/DIR", data: dia(1) } }]);
    });
  });

  it("nova responsabilidade chega em vermelho: conhecimento que vira providências (IMPORTANTE 3)", async () => {
    await cenario(async (quem) => {
      // Pela tramitação: a GAS tinha conhecimento (já visualizado) no INVENTARIO.
      await quem(U.carlos);
      expect((await linha(P.INVENTARIO, A.HEAL_GAS)).recebida).toBe(true);
      await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GAS], true, null]);
      expect(await linha(P.INVENTARIO, A.HEAL_GAS)).toMatchObject({ aberta: true, papel: "providencias", recebida: false, atribuida_a: null });
      expect((await eventos(P.INVENTARIO, A.HEAL_GAS)).slice(-2)).toEqual([
        { ciclo: 1, evento: "saida", papel: "conhecimento", usuario_nome: null },
        { ciclo: 2, evento: "entrada", papel: "providencias", usuario_nome: null },
      ]);
      // Pela redistribuição: a HCRI/DIR tinha conhecimento (visualizado) na REGULACAO.
      await quem(U.marta);
      expect((await linha(P.REGULACAO, A.HCRI_DIR)).recebida).toBe(true);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HCRI_GEMOD, A.HCRI_DIR]);
      expect(await linha(P.REGULACAO, A.HCRI_DIR)).toMatchObject({ papel: "providencias", recebida: false });
    });
  });

  it("perfil desativado ou transferido solta as atribuições dele, com registro (IMPORTANTE 4)", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      expect((await linha(P.METAS, A.HEAL_GEMOD)).atribuida_nome).toBe("Juliana Costa");
      await c.query("update perfil set ativo = false where id = $1", [PF.juliana]);
      expect(await linha(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: true, atribuida_a: null, atribuida_nome: null });
      const [ult] = await ultimas(P.METAS);
      expect(ult).toEqual({
        acao: "atribuido", usuario_nome: "Marta Ribeiro",
        detalhe: { para: null, de: "Juliana Costa", area: "HMTJ/HEAL/GEMOD", motivo: "perfil_inativo" },
      });
      expect((await eventos(P.METAS, A.HEAL_GEMOD)).at(-1)).toMatchObject({ evento: "atribuicao", usuario_nome: null });
      // Transferência para outra área: o mesmo.
      expect((await linha(P.MANUTENCAO, A.HEAL_GEFIN)).atribuida_nome).toBe("Roberto Lima");
      await c.query("update perfil set area_id = $1 where id = $2", [A.HEAL_GEPES, PF.roberto]);
      expect((await linha(P.MANUTENCAO, A.HEAL_GEFIN)).atribuida_a).toBeNull();
      // Outro perfil que não mexe em lotação não solta nada.
      const antes = (await linha(P.INVENTARIO, A.HEAL_DIR)).atribuida_nome;
      await c.query("update perfil set nome_exibicao = nome_exibicao where id = $1", [PF.carlos]);
      expect((await linha(P.INVENTARIO, A.HEAL_DIR)).atribuida_nome).toBe(antes);
    });
  });

  it("minuta com versão: quem abriu uma versão antiga ou excluída é avisado (SUGESTÃO 5)", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const { id } = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Versão 1");
      await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Versão 2", id, 1);
      // Alguém com a tela aberta na versão 1 (ou sem saber que já existe) não sobrescreve.
      await recusa(SALVAR, [PF.roberto, P.MANUTENCAO, "despacho", "Antiga", id, 1], "minuta_alterada");
      await recusa(SALVAR, [PF.roberto, P.MANUTENCAO, "despacho", "Nova", null, null], "minuta_alterada");
      await recusa("select public.excluir_rascunho($1, $2, 1)", [PF.roberto, id], "minuta_alterada");
      await recusa(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Antiga", id, 1], "minuta_alterada");
      await c.query("select public.excluir_rascunho($1, $2, 2)", [PF.roberto, id]);
      await recusa(SALVAR, [PF.roberto, P.MANUTENCAO, "despacho", "Depois de excluída", id, 2], "minuta_alterada");
      await recusa("select public.excluir_rascunho($1, $2, 2)", [PF.roberto, id], "minuta_alterada");

      // Resposta citando uma minuta que outra pessoa da diretoria já excluiu ou alterou.
      await quem(U.carlos);
      const r = (await salvar(PF.carlos, P.INVENTARIO, "oficio_resposta", "Senhores, segue o inventário.")).id;
      await salvar(PF.carlos, P.INVENTARIO, "oficio_resposta", "Senhores, segue o inventário revisto.", r, 1);
      await recusa("select public.responder($1, $2, 'Senhores, segue o inventário.', $3, 1)", [PF.carlos, P.INVENTARIO, r], "minuta_alterada");
      await c.query("select public.excluir_rascunho($1, $2, 2)", [PF.carlos, r]);
      await recusa("select public.responder($1, $2, 'Senhores, segue o inventário.', $3, 2)", [PF.carlos, P.INVENTARIO, r], "minuta_alterada");
    });
  });
});

describe("ajustes do plano", () => {
  it("cada passagem pela mesma área fica registrada, sem sobrescrever a anterior; o registro é imutável", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, null]);
      await quem(U.roberto);
      await c.query("select public.receber($1, $2)", [PF.roberto, P.METAS]);
      await c.query(TRAMITAR, [PF.roberto, P.METAS, [A.HEAL_GEMOD], false, null]);
      await quem(U.juliana);
      await c.query("select public.receber($1, $2)", [PF.juliana, P.METAS]);
      expect(await eventos(P.METAS, A.HEAL_GEMOD)).toEqual([
        { ciclo: 1, evento: "entrada", papel: "providencias", usuario_nome: null },
        { ciclo: 1, evento: "recebimento", papel: "providencias", usuario_nome: "Juliana Costa" },
        { ciclo: 1, evento: "atribuicao", papel: "providencias", usuario_nome: "Juliana Costa" },
        { ciclo: 1, evento: "saida", papel: "providencias", usuario_nome: null },
        { ciclo: 2, evento: "entrada", papel: "providencias", usuario_nome: null },
        { ciclo: 2, evento: "recebimento", papel: "providencias", usuario_nome: "Juliana Costa" },
      ]);
      expect((await eventos(P.METAS, A.HEAL_GEFIN)).map((e) => `${e.ciclo}:${e.evento}`)).toEqual([
        "1:entrada", "1:recebimento", "1:saida",
      ]);
      await expect(tenta("update evento_area set em = now()")).rejects.toThrow(/permission denied/);
      await c.query("reset role");
      await recusa("update evento_area set em = now() where processo_id = $1", [P.METAS], "historico_imutavel");
      await recusa("delete from evento_area where processo_id = $1", [P.METAS], "historico_imutavel");
      await c.query("set local role authenticated");
    });
  });

  it("abrir o processo (recebimento) não registra ciência", async () => {
    await cenario(async (quem) => {
      await c.query("reset role");
      await c.query("update processo_area set recebida_em = null, recebida_por = null where processo_id = $1 and area_id = $2", [P.ESCALA, A.HEAL_DIR]);
      await c.query("set local role authenticated");
      await quem(U.carlos);
      expect((await c.query("select public.receber($1, $2) as r", [PF.carlos, P.ESCALA])).rows[0].r).toBe(true);
      expect(await linha(P.ESCALA, A.HEAL_DIR)).toMatchObject({ aberta: true, papel: "conhecimento", recebida: true });
      expect((await ultimas(P.ESCALA))[0].acao).toBe("recebido");
      expect((await c.query("select count(*)::int as n from andamento where processo_id = $1 and acao = 'ciencia'", [P.ESCALA])).rows[0].n).toBe(0);
    });
  });

  it("retornos em cascata são independentes e não formam ciclo", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const prazoOrgao = (await c.query("select prazo::text as p from processo where id = $1", [P.INVENTARIO])).rows[0].p;
      await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], false, dia(5)]);
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_GEFIN], true, dia(3)]);
      // A GEFIN não pode dar retorno à DIR, que espera (pela GEMOD) por ela.
      await quem(U.roberto);
      await recusa(TRAMITAR, [PF.roberto, P.INVENTARIO, [A.HEAL_DIR], true, dia(2)], "retorno_circular");
      // Devolver à GEMOD cumpre só o retorno da GEFIN; o da GEMOD com a DIR continua.
      await c.query(TRAMITAR, [PF.roberto, P.INVENTARIO, [A.HEAL_GEMOD], false, null]);
      expect(await retornos(P.INVENTARIO)).toEqual([
        { origem: "HMTJ/HEAL/GEMOD", destino: "HMTJ/HEAL/GEFIN", data: dia(3), situacao: "devolvido" },
        { origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEMOD", data: dia(5), situacao: "pendente" },
      ]);
      // O prazo do órgão não muda com os prazos internos.
      expect((await c.query("select prazo::text as p from processo where id = $1", [P.INVENTARIO])).rows[0].p).toBe(prazoOrgao);
    });
  });

  it("monitora acompanha responsáveis, prazos, passagens e retornos das suas unidades, sem agir", async () => {
    await cenario(async (quem) => {
      await quem(U.bianca);
      const pa = (await c.query("select recebida_em is not null as r, atribuida_nome from processo_area where processo_id = $1 and area_id = $2", [P.METAS, A.HEAL_GEMOD])).rows;
      expect(pa).toEqual([{ r: true, atribuida_nome: "Juliana Costa" }]);
      expect((await c.query("select count(*)::int as n from vw_controle where area_id = $1", [A.HEAL_GEMOD])).rows[0].n).toBeGreaterThan(0);
      expect((await c.query("select count(*)::int as n from vw_retorno")).rows[0].n).toBe(2);
      expect((await c.query("select count(*)::int as n from evento_area where processo_id = $1", [P.METAS])).rows[0].n).toBeGreaterThan(0);
      // UPAS não é acompanhada por ela: nada.
      expect((await c.query("select count(*)::int as n from evento_area e join processo p on p.id = e.processo_id where p.unidade_id = $1", [ID.unidade.UPAS])).rows[0].n).toBe(0);
      await recusa(TRAMITAR, [PF.bianca, P.METAS, [A.HEAL_GEFIN], false, null], "sem_permissao");
      await recusa("select public.concluir_na_area($1, $2)", [PF.bianca, P.METAS], "sem_permissao");
      await recusa("select public.responder($1, $2, 'Resposta qualquer longa')", [PF.bianca, P.METAS], "sem_permissao");
      expect((await c.query("select public.receber($1, $2) as r", [PF.bianca, P.METAS])).rows[0].r).toBe(false);
    });
  });
});

describe("terceira revisão do PR #3", () => {
  /** Põe o perfil numa outra área (como a administração faria), fora do papel authenticated. */
  const moverPerfil = async (perfil: string, area: string) => {
    await c.query("reset role");
    await c.query("update perfil set area_id = $2 where id = $1", [perfil, area]);
    await c.query("set local role authenticated");
  };

  it("despacho nunca é finalizado com o texto de outra pessoa (BLOQUEANTE)", async () => {
    await cenario(async (quem) => {
      await moverPerfil(PF.juliana, A.HEAL_GEFIN); // Juliana e Roberto na GEFIN
      await quem(U.juliana);
      const aberta = await salvar(PF.juliana, P.MANUTENCAO, "despacho", "Texto da Juliana, versão 1");
      // Roberto altera a minuta enquanto a tela da Juliana continua na versão 1.
      await quem(U.roberto);
      await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Texto do Roberto", aberta.id, 1);
      await quem(U.juliana);
      const docsAntes = (await c.query("select count(*)::int as n from documento where processo_id = $1", [P.MANUTENCAO])).rows[0].n;
      await recusa(FINALIZAR, [PF.juliana, P.MANUTENCAO, "Texto da Juliana, versão final", aberta.id, 1], "minuta_alterada");
      // Versão obrigatória para a minuta existente; e sem minuta aberta não se ignora a que existe.
      await recusa(FINALIZAR, [PF.juliana, P.MANUTENCAO, "Texto da Juliana, versão final", aberta.id, null], "minuta_alterada");
      await recusa(FINALIZAR, [PF.juliana, P.MANUTENCAO, "Texto da Juliana, versão final", null, null], "minuta_alterada");
      await recusa("select public.excluir_rascunho($1, $2, null)", [PF.juliana, aberta.id], "minuta_alterada");
      expect((await c.query("select count(*)::int as n from documento where processo_id = $1", [P.MANUTENCAO])).rows[0].n).toBe(docsAntes);
      expect((await c.query("select texto, versao from public.minutas($1, $2)", [PF.juliana, P.MANUTENCAO])).rows).toEqual([
        { texto: "Texto do Roberto", versao: 2 },
      ]);
      // Depois de reabrir a versão atual, o que se finaliza é o texto enviado, em nome de quem enviou.
      const doc = (await c.query(FINALIZAR, [PF.juliana, P.MANUTENCAO, "Texto revisto pela Juliana", aberta.id, 2])).rows[0].id;
      expect((await c.query("select autor_nome from documento where id = $1", [doc])).rows).toEqual([{ autor_nome: "Juliana Costa" }]);
      expect((await c.query("select public.ler_documento($1, $2, $3) as t", [P.MANUTENCAO, doc, PF.juliana])).rows[0].t).toBe("Texto revisto pela Juliana");
      expect((await c.query("select count(*)::int as n from public.minutas($1, $2)", [PF.juliana, P.MANUTENCAO])).rows[0].n).toBe(0);
      // Sem minuta, o despacho direto continua possível.
      await c.query(FINALIZAR, [PF.juliana, P.MANUTENCAO, "Despacho direto", null, null]);
    });
  });

  it("resposta exige a versão da minuta que cita", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const r = await salvar(PF.carlos, P.INVENTARIO, "oficio_resposta", "Senhores, segue o inventário.");
      await recusa("select public.responder($1, $2, 'Senhores, segue o inventário.', $3, null)", [PF.carlos, P.INVENTARIO, r.id], "minuta_alterada");
      // Responder sem citar a minuta existente deixaria o texto dela esquecido: recusa também.
      await recusa("select public.responder($1, $2, 'Senhores, segue o inventário.')", [PF.carlos, P.INVENTARIO], "minuta_alterada");
      await c.query("select public.responder($1, $2, 'Senhores, segue o inventário.', $3, 1)", [PF.carlos, P.INVENTARIO, r.id]);
    });
  });

  it("minuta excluída e recriada não é sobrescrita pela tela antiga (IMPORTANTE 4)", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const a = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Minuta A");
      await c.query("select public.excluir_rascunho($1, $2, 1)", [PF.roberto, a.id]);
      const b = await salvar(PF.roberto, P.MANUTENCAO, "despacho", "Minuta B");
      expect(b.versao).toBe(1); // mesma versão da A: só a identidade as distingue
      await recusa(SALVAR, [PF.roberto, P.MANUTENCAO, "despacho", "Edição da tela da A", a.id, 1], "minuta_alterada");
      await recusa(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Edição da tela da A", a.id, 1], "minuta_alterada");
      await recusa("select public.excluir_rascunho($1, $2, 1)", [PF.roberto, a.id], "minuta_alterada");
      expect((await c.query("select id, texto, versao from public.minutas($1, $2)", [PF.roberto, P.MANUTENCAO])).rows).toEqual([
        { id: b.id, texto: "Minuta B", versao: 1 },
      ]);
    });
  });

  it("redistribuição não cria retorno circular (IMPORTANTE 2)", async () => {
    await cenario(async (quem) => {
      // DIR → GEMOD com retorno; GEMOD → GEFIN com retorno (a GEMOD segue com o processo).
      await quem(U.carlos);
      await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], true, dia(5)]);
      await quem(U.juliana);
      await c.query("select public.receber($1, $2)", [PF.juliana, P.INVENTARIO]);
      await c.query(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_GEFIN], true, dia(3)]);
      // Redistribuir a DIR para a GEFIN faria a GEFIN esperar a GEMOD, que espera a GEFIN.
      await quem(U.marta);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_DIR, A.HEAL_GEFIN]);
      expect(await retornos(P.INVENTARIO)).toEqual([
        { origem: "HMTJ/HEAL/GEMOD", destino: "HMTJ/HEAL/GEFIN", data: dia(3), situacao: "pendente" },
        { origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEMOD", data: dia(5), situacao: "cancelado" },
      ]);
      const [cancelado] = (await c.query("select detalhe from andamento where processo_id = $1 and acao = 'retorno_cancelado'", [P.INVENTARIO])).rows;
      expect(cancelado.detalhe).toMatchObject({ motivo: "redistribuicao_ciclo", origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEMOD" });
      // Nenhum processo fica com retornos pendentes em ciclo.
      const ciclos = await c.query(`
        with recursive cadeia as (
          select processo_id, area_origem_id as inicio, area_destino_id as atual, 1 as passos
          from retorno_programado where situacao = 'pendente'
          union all
          select r.processo_id, c.inicio, r.area_destino_id, c.passos + 1
          from cadeia c join retorno_programado r
            on r.processo_id = c.processo_id and r.area_origem_id = c.atual and r.situacao = 'pendente'
          where c.passos < 20
        ) select count(*)::int as n from cadeia where atual = inicio`);
      expect(ciclos.rows[0].n).toBe(0);
    });
  });

  it("redistribuição cancela a autocobrança e preserva a cobrança válida, em qualquer ordem (quarta revisão)", async () => {
    for (const invertida of [false, true]) {
      await cenario(async (quem) => {
        // DIR → GEMOD com retorno em 5 dias; GEMOD → GEFIN com retorno em 3, mantendo aberto.
        await quem(U.carlos);
        await c.query(TRAMITAR, [PF.carlos, P.INVENTARIO, [A.HEAL_GEMOD], true, dia(5)]);
        await quem(U.juliana);
        await c.query("select public.receber($1, $2)", [PF.juliana, P.INVENTARIO]);
        await c.query(TRAMITAR, [PF.juliana, P.INVENTARIO, [A.HEAL_GEFIN], true, dia(3)]);
        // O resultado não pode depender da ordem de criação dos retornos. Na mesma transação,
        // now() é igual para os dois: os horários são fixados explicitamente nas duas ordens.
        await c.query("reset role");
        await c.query(
          `update retorno_programado
           set criado_em = now() - case when (area_destino_id = $2) = $3 then interval '2 hours' else interval '1 hour' end
           where processo_id = $1`,
          [P.INVENTARIO, A.HEAL_GEFIN, invertida],
        );
        const ordem = (await c.query(
          "select vd.caminho from retorno_programado r join vw_area vd on vd.id = r.area_destino_id where r.processo_id = $1 order by r.criado_em",
          [P.INVENTARIO],
        )).rows.map((x) => x.caminho);
        expect(ordem).toEqual(invertida ? ["HMTJ/HEAL/GEFIN", "HMTJ/HEAL/GEMOD"] : ["HMTJ/HEAL/GEMOD", "HMTJ/HEAL/GEFIN"]);
        await c.query("set local role authenticated");
        // A GEMOD é redistribuída para a GEFIN: a GEFIN não cobra a si mesma, mas a DIR
        // continua esperando, agora da GEFIN, no prazo original.
        await quem(U.marta);
        const r = (await c.query("select public.redistribuir_processos($1, $2, $3) as r", [PF.marta, A.HEAL_GEMOD, A.HEAL_GEFIN])).rows[0].r;
        expect(r).toMatchObject({ retornos_transferidos: 1, retornos_cancelados: 1 });
        expect(await retornos(P.INVENTARIO)).toEqual([
          { origem: "HMTJ/HEAL/DIR", destino: "HMTJ/HEAL/GEFIN", data: dia(5), situacao: "pendente" },
          { origem: "HMTJ/HEAL/GEMOD", destino: "HMTJ/HEAL/GEFIN", data: dia(3), situacao: "cancelado" },
        ]);
        const acoes = (await c.query(
          "select acao, detalhe->>'motivo' as motivo, detalhe->>'papel' as papel from andamento where processo_id = $1 and acao in ('retorno_cancelado', 'retorno_redistribuido') order by ordem",
          [P.INVENTARIO],
        )).rows;
        expect(acoes).toEqual([
          { acao: "retorno_cancelado", motivo: "redistribuicao", papel: null },
          { acao: "retorno_redistribuido", motivo: null, papel: "destino" },
        ]);
      });
    }
  });

  it("área que herda a cobrança do retorno vê o processo e o acompanha, sem ler o conteúdo (IMPORTANTE 3)", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, dia(5)]); // a GEMOD sai e espera
      await quem(U.marta);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_GEMOD, A.HEAL_GEPES]);
      await moverPerfil(PF.juliana, A.HEAL_GEPES); // alguém na GEPES, que nunca recebeu o processo
      await quem(U.juliana);
      expect((await linha(P.METAS, A.HEAL_GEPES))).toBeUndefined();
      const ret = (await c.query("select id, destino_caminho from vw_retorno where processo_id = $1 and area_origem_id = $2", [P.METAS, A.HEAL_GEPES])).rows;
      expect(ret).toMatchObject([{ destino_caminho: "HMTJ/HEAL/GEFIN" }]);
      expect((await c.query("select count(*)::int as n from processo where id = $1", [P.METAS])).rows[0].n).toBe(1);
      await c.query("select public.prorrogar_retorno($1, $2, $3)", [PF.juliana, ret[0].id, dia(9)]);
      await recusa("select public.ler_documento($1, $2, $3)", [P.METAS, ID.documento.OFICIO_METAS, PF.juliana], "conteudo_restrito");
      await recusa(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GAS], false, null], "nao_aberto_na_area");
      // A GEFIN devolve: a GEPES recebe o processo e passa a ler o conteúdo.
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.METAS, [A.HEAL_GEPES], false, null]);
      await quem(U.juliana);
      expect((await linha(P.METAS, A.HEAL_GEPES))).toMatchObject({ aberta: true });
      expect((await c.query("select public.ler_documento($1, $2, $3) as t", [P.METAS, ID.documento.OFICIO_METAS, PF.juliana])).rows[0].t).toBeTruthy();
    });
  });
});
