import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Mega pacote · desempenho: public.contagens_caixa devolve numa ida só os números que antes eram
// 17 consultas separadas. Este teste compara cada número com a consulta separada equivalente
// (as mesmas regras de src/lib/caixa-abas.ts), em várias áreas e em todas as abas.

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

const U = ID.usuario;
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

const n = async (sql: string, args: unknown[]) => Number((await c.query(`select count(*)::int as n from ${sql}`, args)).rows[0].n);

// Contagens separadas, como eram feitas antes (uma consulta para cada número).
async function separadas(ent: string, area: string, aba: string, hoje: string) {
  const ctrl = (cond: string) => n(`vw_controle where entidade_id = $1 and area_id = $2 and ${cond}`, [ent, area, hoje]);
  const caixa = (cond: string) => n(`vw_caixa_area where entidade_id = $1 and area_id = $2 and ${cond}`, [ent, area, hoje]);
  const a = aba === "abertos" ? "entrada" : aba;
  const daAba = (cond: string) =>
    a === "entrada"
      ? ctrl(`origem = 'recebido' and ${cond}`)
      : a === "gerados"
        ? ctrl(`origem = 'gerado' and ${cond}`)
        : a === "encaminhados"
          ? caixa(`encaminhado and ${cond}`)
          : caixa(cond);
  const aberto = a === "entrada" || a === "gerados" ? "" : "concluido_em is null and ";
  const prazo = (c2: string) => daAba(`papel = 'providencias' and ${aberto}${c2}`);
  const retorno =
    a === "entrada" || a === "gerados"
      ? "retorno_data is not null"
      : a === "encaminhados"
        ? "aguardando_data is not null"
        : "(retorno_data is not null or aguardando_data is not null)";
  return {
    abas: {
      entrada: await ctrl("origem = 'recebido' and $3::date is not null"),
      gerados: await ctrl("origem = 'gerado' and $3::date is not null"),
      encaminhados: await caixa("encaminhado and $3::date is not null"),
      todos: await caixa("$3::date is not null"),
    },
    filtros: {
      vencidos: await prazo("prazo < $3::date"),
      "ate-3-dias": await prazo("prazo >= $3::date and prazo <= $3::date + 3"),
      "mais-de-3-dias": await prazo("prazo > $3::date + 3"),
      meus: await daAba("atribuida_a = auth.uid() and $3::date is not null"),
      retorno: await daAba(`${retorno} and $3::date is not null`),
    },
    alertas: {
      vencidos: await ctrl("papel = 'providencias' and prazo < $3::date"),
      venceHoje: await ctrl("papel = 'providencias' and prazo = $3::date"),
      proximos: await ctrl("papel = 'providencias' and prazo > $3::date and prazo <= $3::date + 3"),
      retornosVencidos: await ctrl("retorno_data < $3::date"),
    },
  };
}

describe("contagens_caixa", () => {
  it("dá os mesmos números das consultas separadas, em todas as abas e em datas diferentes", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const ent = (await c.query("select entidade_id from perfil where id = $1", [PF.juliana])).rows[0].entidade_id as string;
      const area = (await c.query("select area_id from perfil where id = $1", [PF.juliana])).rows[0].area_id as string;
      let algumNaoZero = false;
      for (const hoje of ["2026-01-15", "2027-01-08", "2028-06-01"]) {
        for (const aba of ["entrada", "gerados", "encaminhados", "todos", "abertos"]) {
          const r = (await c.query("select public.contagens_caixa($1, $2, $3, $4, $5::date) as r", [PF.juliana, ent, area, aba, hoje])).rows[0].r;
          const esperado = await separadas(ent, area, aba, hoje);
          expect(r, `${aba} em ${hoje}`).toEqual(esperado);
          if (JSON.stringify(r).match(/:[1-9]/)) algumNaoZero = true;
        }
      }
      // O cenário precisa ter números, senão a comparação não prova nada.
      expect(algumNaoZero).toBe(true);
    });
  });

  it("outra entidade: só zeros, mesmo com área dela que tem processos (o RLS vale dentro da função)", async () => {
    await cenario(async (quem) => {
      // Área de outra entidade, escolhida antes de entrar como Juliana: a que mais tem processos.
      await c.query("reset role");
      const alvo = (
        await c.query(
          `select pa.area_id, a.entidade_id from processo_area pa join area a on a.id = pa.area_id
           where a.entidade_id <> $1 group by 1, 2 order by count(*) desc limit 1`,
          [ID.entidade.HMTJ],
        )
      ).rows[0] as { area_id: string; entidade_id: string };
      expect(alvo).toBeDefined();
      await c.query("set local role authenticated");
      await quem(U.juliana);
      const r = (await c.query("select public.contagens_caixa($1, $2, $3, 'todos', '2027-01-08') as r", [PF.juliana, alvo.entidade_id, alvo.area_id])).rows[0]
        .r as Record<string, Record<string, number>>;
      expect(Object.values(r).every((g) => Object.values(g).every((x) => x === 0))).toBe(true);
    });
  });
});
