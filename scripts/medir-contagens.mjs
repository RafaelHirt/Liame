#!/usr/bin/env node
// S1 da auditoria do PR #35: mede public.contagens_caixa (os números da caixa numa ida só ao banco)
// com 1.000 e 10.000 processos FICTÍCIOS, com e sem marcador, e com duas áreas consultando ao
// mesmo tempo. Mede o banco (a chamada da função) e, se BASE_URL for informado, a página da caixa
// inteira (/processos). Só roda no Supabase LOCAL: recusa qualquer banco que não seja 127.0.0.1 ou
// localhost. Cria os dados, mede e apaga tudo no fim (mesmo com erro).
//
// Uso (Supabase local em execução; app em `next start` para medir a página):
//   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node scripts/medir-contagens.mjs
//   BASE_URL=http://127.0.0.1:3000 DATABASE_URL=... node scripts/medir-contagens.mjs
import pg from "pg";

const URL_BANCO = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const host = new URL(URL_BANCO).hostname;
if (!["127.0.0.1", "localhost"].includes(host)) {
  console.error(`Recusado: só mede o banco local (recebi ${host}).`);
  process.exit(1);
}
const BASE_URL = process.env.BASE_URL ?? null;
if (BASE_URL && !["127.0.0.1", "localhost"].includes(new URL(BASE_URL).hostname)) {
  console.error("Recusado: só mede a página local.");
  process.exit(1);
}
const VOLUMES = (process.env.VOLUMES ?? "1000,10000").split(",").map(Number);
const RODADAS = Number(process.env.RODADAS ?? 30);
const RODADAS_PAGINA = Number(process.env.RODADAS_PAGINA ?? 10);

// Seed fictício (supabase/seed.sql).
const HMTJ = "10000000-0000-4000-8000-000000000001";
const MODELO = "70000000-0000-4000-8000-000000000003"; // processo do seed usado como molde
const ROBERTO = { user: "50000000-0000-4000-8000-000000000004", perfil: "60000000-0000-4000-8000-000000000004", area: "30000000-0000-4000-8000-000000000005", email: "roberto@hmtj.liame.test" };
const JULIANA = { user: "50000000-0000-4000-8000-000000000003", perfil: "60000000-0000-4000-8000-000000000003", area: "30000000-0000-4000-8000-000000000004" };
const PREFIXO = "LIA-1997."; // número dos processos fictícios desta medição (só identifica; a limpeza usa os ids)

const conectar = async () => {
  const c = new pg.Client({ connectionString: URL_BANCO });
  await c.connect();
  return c;
};

const estat = (ms) => {
  const v = [...ms].sort((a, b) => a - b);
  const media = v.reduce((s, x) => s + x, 0) / v.length;
  const p95 = v[Math.min(v.length - 1, Math.ceil(v.length * 0.95) - 1)];
  return { media: media.toFixed(1), p95: p95.toFixed(1), n: v.length };
};

// S3 da reauditoria: a limpeza apaga só os ids criados por esta execução (guardados aqui), nunca
// por prefixo. O modo réplica (que desliga os gatilhos de "só complementa") vale só dentro da
// transação da limpeza e só para esses ids.
const criados = { processos: [], marcadores: [] };
const esperado = { sem: 0, com: 0 };

async function limpar(adm) {
  await adm.query("rollback").catch(() => undefined); // se uma etapa falhou no meio
  if (!criados.processos.length && !criados.marcadores.length) return;
  await adm.query("begin");
  await adm.query("set local session_replication_role = replica");
  const ids = criados.processos;
  await adm.query("delete from public.processo_marcador where processo_id = any ($1::uuid[])", [ids]);
  await adm.query("delete from public.processo_area where processo_id = any ($1::uuid[])", [ids]);
  await adm.query("delete from public.andamento where processo_id = any ($1::uuid[])", [ids]);
  await adm.query("delete from public.processo where id = any ($1::uuid[])", [ids]);
  await adm.query("delete from public.marcador where id = any ($1::uuid[])", [criados.marcadores]);
  await adm.query("commit");
  criados.processos = [];
  criados.marcadores = [];
}

async function criar(adm, n) {
  await limpar(adm);
  await adm.query("begin");
  const ids = (
    await adm.query(
      `insert into public.processo (entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo, prazo_dias, criado_por)
       select m.entidade_id, $2 || lpad(i::text, 6, '0'), m.tipo, 'Processo fictício de medição', m.orgao_id, m.unidade_id,
              m.recebido_em, greatest(m.recebido_em::date, current_date - 8) + (i % 20), m.prazo_tipo, m.prazo_dias, m.criado_por
       from public.processo m, generate_series(1, $3::int) i where m.id = $1 returning id`,
      [MODELO, PREFIXO, n],
    )
  ).rows.map((r) => r.id);
  await adm.query("commit"); // os ids ficam guardados antes de qualquer outra etapa
  criados.processos.push(...ids);
  await adm.query("begin");
  // Metade nas providências e metade em ciência, em duas áreas (GEFIN e GEMOD).
  for (const area of [ROBERTO.area, JULIANA.area]) {
    await adm.query(
      `insert into public.processo_area (processo_id, entidade_id, area_id, papel)
       select x, $2, $3, (case when o % 2 = 0 then 'providencias' else 'conhecimento' end)::public.papel_processo
       from unnest($1::uuid[]) with ordinality as t(x, o)`,
      [ids, HMTJ, area],
    );
  }
  const marcador = (
    await adm.query("insert into public.marcador (entidade_id, area_id, nome, cor, criado_por) values ($1, $2, 'Medição fictícia', 'azul', $3) returning id", [HMTJ, ROBERTO.area, ROBERTO.user])
  ).rows[0].id;
  criados.marcadores.push(marcador);
  await adm.query(
    `insert into public.processo_marcador (entidade_id, processo_id, area_id, marcador_id, marcado_por)
     select $2, x, $3, $4, $5 from unnest($1::uuid[]) with ordinality as t(x, o) where o % 3 = 0`,
    [ids, HMTJ, ROBERTO.area, marcador, ROBERTO.user],
  );
  await adm.query("commit");
  // Valor mínimo esperado na página (S3): os processos criados na área do Roberto (todos, e os com
  // o marcador). O seed pode somar alguns; menos que isso é falha.
  esperado.sem = ids.length;
  esperado.com = (await adm.query("select count(*)::int as n from public.processo_marcador where marcador_id = $1", [marcador])).rows[0].n;
  await adm.query("analyze public.processo, public.processo_area, public.processo_marcador");
  return marcador;
}

async function chamar(c, quem, marcador) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: quem.user, role: "authenticated" })]);
    await c.query("select set_config('request.headers', $1, true)", [JSON.stringify({ "x-liame-perfil": quem.perfil })]);
    const t0 = performance.now();
    await c.query("select public.contagens_caixa($1, $2, $3, 'entrada', current_date, $4)", [quem.perfil, HMTJ, quem.area, marcador]);
    return performance.now() - t0;
  } finally {
    await c.query("rollback");
  }
}

async function medirBanco(marcador) {
  const a = await conectar();
  const b = await conectar();
  try {
    for (let i = 0; i < 3; i++) await chamar(a, ROBERTO, null); // aquece
    const sem = [];
    const com = [];
    for (let i = 0; i < RODADAS; i++) sem.push(await chamar(a, ROBERTO, null));
    for (let i = 0; i < RODADAS; i++) com.push(await chamar(a, ROBERTO, marcador));
    const conc = [];
    for (let i = 0; i < RODADAS; i++) {
      const [x, y] = await Promise.all([chamar(a, ROBERTO, i % 2 ? marcador : null), chamar(b, JULIANA, null)]);
      conc.push(x, y);
    }
    return { "banco · sem marcador": estat(sem), "banco · com marcador": estat(com), "banco · 2 áreas ao mesmo tempo": estat(conc) };
  } finally {
    await Promise.all([a.end(), b.end()]);
  }
}

async function medirPagina(marcador) {
  const { chromium } = await import("playwright");
  const navegador = await chromium.launch();
  try {
    const pagina = await navegador.newPage();
    await pagina.goto(`${BASE_URL}/login`);
    await pagina.getByLabel("E-mail").fill(ROBERTO.email);
    await pagina.getByLabel("Senha").fill("LiameDemo2026"); // senha FICTÍCIA do seed local
    await pagina.getByRole("button", { name: "Entrar" }).click();
    await pagina.waitForURL((u) => u.pathname !== "/login");
    const medir = async (busca, minimo) => {
      const ms = [];
      await pagina.goto(`${BASE_URL}/processos?${busca}`); // aquece
      for (let i = 0; i < RODADAS_PAGINA; i++) {
        const t0 = performance.now();
        await pagina.goto(`${BASE_URL}/processos?${busca}`, { waitUntil: "load" });
        ms.push(performance.now() - t0);
      }
      // S3: a medição só vale se os números apareceram de fato (e não um aviso de falha).
      const texto = (await pagina.getByTestId("contagem-aba-entrada").first().textContent({ timeout: 5000 }).catch(() => null)) ?? "";
      const n = Number(texto.replace(/\D/g, ""));
      if (!texto || !(n >= minimo)) throw new Error(`Contagem da Entrada não apareceu como esperado (lido "${texto}", mínimo ${minimo}).`);
      return estat(ms);
    };
    const como = `como=${ROBERTO.perfil}&aba=entrada`;
    return { "página · sem marcador": await medir(como, esperado.sem), "página · com marcador": await medir(`${como}&marcador=${marcador}`, esperado.com) };
  } finally {
    await navegador.close();
  }
}

const adm = await conectar();
try {
  const linhas = [];
  for (const n of VOLUMES) {
    const marcador = await criar(adm, n);
    const r = { ...(await medirBanco(marcador)), ...(BASE_URL ? await medirPagina(marcador) : {}) };
    for (const [caso, e] of Object.entries(r)) linhas.push({ processos: n, caso, "média (ms)": e.media, "p95 (ms)": e.p95, rodadas: e.n });
  }
  console.table(linhas);
} finally {
  await limpar(adm);
  await adm.end();
}
