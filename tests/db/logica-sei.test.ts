import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar } from "./helpers";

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
async function cenario(fn: (quem: (usuario: string) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await fn(async (usuario) => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated" })]);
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
       where r.processo_id = $1 order by vd.caminho`,
      [processo],
    )
  ).rows;

const TRAMITAR = "select public.tramitar($1, $2, $3, null, $4, $5)";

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
      await quem(U.marta);
      await recusa("select public.reabrir($1, $2)", [PF.marta_direx, P.METAS], "sem_permissao"); // como DIREX, não vê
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
      await c.query("select public.responder($1, $2, 'Encaminhamos as notas fiscais solicitadas.')", [PF.carlos, P.MANUTENCAO]);
      expect((await retornos(P.MANUTENCAO))[0].situacao).toBe("cancelado");
    });
  });
});

describe("rascunho (minuta da área)", () => {
  it("salvar cria ou atualiza; só a área autora lê; não entra no histórico", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const antes = (await c.query("select count(*)::int as n from andamento where processo_id = $1", [P.MANUTENCAO])).rows[0].n;
      const id1 = (await c.query("select public.salvar_rascunho($1, $2, 'despacho', 'Primeira versão') as id", [PF.roberto, P.MANUTENCAO])).rows[0].id;
      const id2 = (await c.query("select public.salvar_rascunho($1, $2, 'despacho', 'Segunda versão') as id", [PF.roberto, P.MANUTENCAO])).rows[0].id;
      expect(id2).toBe(id1);
      expect((await c.query("select texto, autor_nome from rascunho")).rows).toEqual([{ texto: "Segunda versão", autor_nome: "Roberto Lima" }]);
      expect((await c.query("select count(*)::int as n from andamento where processo_id = $1", [P.MANUTENCAO])).rows[0].n).toBe(antes);
      await recusa("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Minuta')", [PF.roberto, P.MANUTENCAO], "so_diretoria_responde");
      await recusa("select public.salvar_rascunho($1, $2, 'despacho', 'Minuta')", [PF.roberto, P.CUSTEIO], "processo_concluido");
      await quem(U.carlos); // diretoria vê o processo, mas não a minuta da GEFIN
      expect((await c.query("select count(*)::int as n from rascunho")).rows[0].n).toBe(0);
      await recusa("select public.excluir_rascunho($1, $2)", [PF.carlos, id1], "sem_permissao");
      await recusa("select public.finalizar_rascunho($1, $2)", [PF.carlos, id1], "sem_permissao");
    });
  });

  it("finalizar vira documento imutável; excluir fica no histórico sem o texto", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query("select public.salvar_rascunho($1, $2, 'despacho', 'Notas fiscais anexadas.') as id", [PF.roberto, P.MANUTENCAO])).rows[0].id;
      const doc = (await c.query("select public.finalizar_rascunho($1, $2) as id", [PF.roberto, r])).rows[0].id;
      expect((await c.query("select tipo, autor_caminho from documento where id = $1", [doc])).rows).toEqual([{ tipo: "despacho", autor_caminho: "HMTJ/HEAL/GEFIN" }]);
      expect((await c.query("select public.ler_documento($1, $2) as t", [P.MANUTENCAO, doc])).rows[0].t).toBe("Notas fiscais anexadas.");
      expect((await c.query("select count(*)::int as n from rascunho")).rows[0].n).toBe(0);

      const r2 = (await c.query("select public.salvar_rascunho($1, $2, 'despacho', 'Rascunho descartado com dado sensível') as id", [PF.roberto, P.MANUTENCAO])).rows[0].id;
      await c.query("select public.excluir_rascunho($1, $2)", [PF.roberto, r2]);
      const [ultimo] = await ultimas(P.MANUTENCAO);
      expect(ultimo).toMatchObject({ acao: "rascunho_excluido", detalhe: { tipo: "despacho" } });
      expect(JSON.stringify(ultimo.detalhe)).not.toContain("sensível");
    });
  });

  it("minuta de resposta da diretoria vira o ofício ao responder", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const r = (await c.query("select public.salvar_rascunho($1, $2, 'oficio_resposta', 'Senhores, segue o inventário solicitado.') as id", [PF.carlos, P.INVENTARIO])).rows[0].id;
      await recusa("select public.finalizar_rascunho($1, $2)", [PF.carlos, r], "tipo_invalido");
      await c.query("select public.responder($1, $2, 'Senhores, segue o inventário solicitado.', $3)", [PF.carlos, P.INVENTARIO, r]);
      expect((await c.query("select count(*)::int as n from rascunho")).rows[0].n).toBe(0);
    });
  });
});

describe("conteúdo só para áreas por onde o processo passou (decisão a)", () => {
  it("admin sem área e monitora veem os metadados, não o texto; nada é registrado", async () => {
    await cenario(async (quem) => {
      for (const usuario of [U.marta, U.bianca]) {
        await quem(usuario);
        expect((await c.query("select count(*)::int as n from documento where id = $1", [ID.documento.OFICIO_METAS])).rows[0].n).toBe(1);
        await recusa("select public.ler_documento($1, $2)", [P.METAS, ID.documento.OFICIO_METAS], "conteudo_restrito");
      }
      await quem(U.carlos); // a diretoria participou (ciência)
      expect((await c.query("select public.ler_documento($1, $2) as t", [P.METAS, ID.documento.OFICIO_METAS])).rows[0].t.length).toBeGreaterThan(10);
      await quem(U.marta);
      const acessos = await c.query("select user_id from acesso_documento");
      expect(acessos.rows).toEqual([{ user_id: U.carlos }]);
    });
  });
});
