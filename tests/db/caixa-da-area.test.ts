import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Caixa da área (docs/PLANO-pacote-cliente.md, item 1.1): a visão vw_caixa_area separa Entrada,
// Gerados, Encaminhados e Todos. Tudo dentro de uma transação desfeita no fim.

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

async function cenario(fn: (quem: (usuario: string) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await fn(async (usuario) => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated" })]);
      await emUso(c, PERFIL_PADRAO[usuario] ?? null);
    });
  } finally {
    await c.query("rollback");
  }
}

const caixa = async (processo: string, area: string) =>
  (
    await c.query(
      `select aberta, origem, encaminhado, enviado_para, retorno_data::text, retorno_origem, aguardando_data::text, aguardando_de
       from vw_caixa_area where id = $1 and area_id = $2`,
      [processo, area],
    )
  ).rows[0];
const TRAMITAR = "select public.tramitar($1, $2, $3::uuid[], null, $4, $5::date)";

describe("vw_caixa_area", () => {
  it("encaminhar sem manter aberto: sai da Entrada e vai para Encaminhados, com o destino", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: true, encaminhado: false, enviado_para: null });
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, null]);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: false, encaminhado: true, enviado_para: ["HMTJ/HEAL/GEFIN"] });
      // Quem recebeu vê na Entrada (origem recebido, aberta).
      await quem(U.roberto);
      expect(await caixa(P.METAS, A.HEAL_GEFIN)).toMatchObject({ aberta: true, origem: "recebido", encaminhado: false });
    });
  });

  it("encaminhar mantendo aberto: continua na Entrada (não é Encaminhado)", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], true, null]);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: true, encaminhado: false });
    });
  });

  it("concluir na área não conta como Encaminhado", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], true, null]);
      await c.query("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: false, encaminhado: false, enviado_para: null });
    });
  });

  it("processo que volta para a área sai de Encaminhados e volta para a Entrada", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, null]);
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.METAS, [A.HEAL_GEMOD], false, null]);
      expect(await caixa(P.METAS, A.HEAL_GEFIN)).toMatchObject({ aberta: false, encaminhado: true, enviado_para: ["HMTJ/HEAL/GEMOD"] });
      await quem(U.juliana);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: true, encaminhado: false, enviado_para: null });
    });
  });

  it("linha fechada por outra área (resposta ao órgão) não vira Encaminhado, mesmo com envio anterior", async () => {
    await cenario(async (quem) => {
      // GEFIN envia mantendo aberto; depois a diretoria responde ao órgão e fecha todas as linhas.
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.MANUTENCAO, [A.HEAL_GEMOD], true, null]);
      await quem(U.carlos);
      await c.query("select public.responder($1, $2, 'Ofício fictício de resposta.', null, null, 'Justificativa fictícia da conclusão.')",
        [PF.carlos, P.MANUTENCAO]);
      await quem(U.roberto);
      expect(await caixa(P.MANUTENCAO, A.HEAL_GEFIN)).toMatchObject({ aberta: false, encaminhado: false, enviado_para: null });
    });
  });

  it("envio de um ciclo anterior não conta: volta, e depois outra área fecha a linha", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, null]);
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.METAS, [A.HEAL_GEMOD, A.HEAL_DIR], false, null]);
      await quem(U.carlos);
      await c.query("select public.responder($1, $2, 'Ofício fictício de resposta.', null, null, 'Justificativa fictícia da conclusão.')",
        [PF.carlos, P.METAS]);
      await quem(U.juliana);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ aberta: false, encaminhado: false, enviado_para: null });
    });
  });

  it("retorno programado: quem enviou aguarda, quem recebeu deve devolver", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const data = (await c.query("select (privado.hoje() + 5)::text as d")).rows[0].d;
      await c.query(TRAMITAR, [PF.juliana, P.METAS, [A.HEAL_GEFIN], false, data]);
      expect(await caixa(P.METAS, A.HEAL_GEMOD)).toMatchObject({ encaminhado: true, aguardando_data: data, aguardando_de: "HMTJ/HEAL/GEFIN" });
      await quem(U.roberto);
      expect(await caixa(P.METAS, A.HEAL_GEFIN)).toMatchObject({ retorno_data: data, retorno_origem: "HMTJ/HEAL/GEMOD", aguardando_data: null });
    });
  });

  it("redistribuição pelo admin depois de um envio mantendo aberto: não vira Encaminhado", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      await c.query(TRAMITAR, [PF.roberto, P.MANUTENCAO, [A.HEAL_GEMOD], true, null]);
      await quem(U.marta);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [PF.marta, A.HEAL_GEFIN, A.HEAL_GEPES]);
      expect(await caixa(P.MANUTENCAO, A.HEAL_GEFIN)).toMatchObject({ aberta: false, encaminhado: false, enviado_para: null });
    });
  });

  it("RLS na mesma entidade: área e monitora só veem linhas de processos que já podem ler", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      // A GEFIN não participa de METAS: nenhuma linha dele, nem da caixa de outra área.
      expect((await c.query("select count(*)::int as n from vw_caixa_area where id = $1", [P.METAS])).rows[0].n).toBe(0);
      for (const u of [U.roberto, U.bianca, U.juliana]) {
        await quem(u);
        const fora = await c.query("select count(*)::int as n from vw_caixa_area v where not exists (select 1 from processo p where p.id = v.id)");
        expect(fora.rows[0].n).toBe(0);
      }
    });
  });

  it("a visão é só leitura: escrever nela é recusado", async () => {
    for (const sql of [
      "update vw_caixa_area set aberta = true",
      "delete from vw_caixa_area",
      "insert into vw_caixa_area (id) values (gen_random_uuid())",
    ]) {
      await cenario(async (quem) => {
        await quem(U.juliana);
        await expect(c.query(sql)).rejects.toThrow();
      });
    }
  });

  it("RLS: outra entidade e visitante não veem nada da HMTJ", async () => {
    await cenario(async (quem) => {
      await quem(U.helena);
      expect((await c.query("select count(*)::int as n from vw_caixa_area where entidade_id = $1", [ID.entidade.HMTJ])).rows[0].n).toBe(0);
    });
    await c.query("begin");
    try {
      await c.query("set local role anon");
      await expect(c.query("select 1 from vw_caixa_area limit 1")).rejects.toThrow();
    } finally {
      await c.query("rollback");
    }
  });
});
