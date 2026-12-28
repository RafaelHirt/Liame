import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar, emUso } from "./helpers";

// Fase 2.5i · Importação com IA: envio (caminho definido pelo banco), leitura com tentativas e
// prazo (B3; I4 da reauditoria), cota e orçamento (I1; I2 da reauditoria), resultado só pela chave
// de serviço (B2), conferência e aplicação atômica com revalidação (I3; I1 da reauditoria),
// reaproveitamento pelo conjunto de arquivos (S1 da reauditoria) e retenção (I2; I3 da reauditoria).
// Cada teste roda numa transação desfeita no fim. Dados fictícios; nenhuma chamada à IA.

const EQUIPE = "50000000-0000-4000-8000-000000000009";
const OUTRO = ID.usuario.marta; // administração da HMTJ: não configura a entidade nova
const SHA = (n: number) => n.toString(16).padStart(64, "0");

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

type Quem = (usuario: string | null, aal?: "aal1" | "aal2") => Promise<void>;
type Linha = Record<string, unknown>;

async function cenario(fn: (quem: Quem) => Promise<void>) {
  await c.query("begin");
  try {
    const quem: Quem = async (usuario, aal = "aal1") => {
      await c.query("reset role");
      await c.query(`set local role ${usuario ? "authenticated" : "anon"}`);
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(usuario ? { sub: usuario, role: "authenticated", aal } : { role: "anon" }),
      ]);
      await emUso(c, null);
    };
    await fn(quem);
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
const um = async (sql: string, params: unknown[] = []): Promise<Linha> => (await c.query(sql, params)).rows[0];
const q = async (sql: string, params: unknown[] = []): Promise<Linha[]> => (await c.query(sql, params)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const r = async (sql: string, params: unknown[] = []) => (await um(`select ${sql} as r`, params)).r as any;

/** Como dono do banco (fora do RLS), voltando depois ao papel e à sessão que estavam em uso. */
async function dono(sql: string, params: unknown[] = []) {
  const antes = await um("select current_user::text as papel, current_setting('request.jwt.claims', true) as claims");
  await c.query("reset role");
  await c.query("savepoint dono");
  try {
    const linhas = (await c.query(sql, params)).rows;
    await c.query("release savepoint dono");
    return linhas;
  } catch (erro) {
    await c.query("rollback to savepoint dono");
    throw erro;
  } finally {
    if (antes.papel !== "postgres") {
      await c.query(`set local role ${antes.papel}`);
      await c.query("select set_config('request.jwt.claims', $1, true)", [antes.claims ?? ""]);
    }
  }
}
/** Como a Edge Function (chave de serviço). */
async function servico<T = Linha>(sql: string, params: unknown[] = []): Promise<T> {
  const antes = await um("select current_user::text as papel, current_setting('request.jwt.claims', true) as claims");
  await c.query("reset role");
  await c.query("set local role service_role");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
  try {
    return (await um(`select ${sql} as r`, params)).r as T;
  } finally {
    await c.query("reset role");
    if (antes.papel !== "postgres") {
      await c.query(`set local role ${antes.papel}`);
      await c.query("select set_config('request.jwt.claims', $1, true)", [antes.claims ?? ""]);
    }
  }
}

const PROPOSTA = {
  titulo: "Organograma (fictício)",
  unidade_sugerida: { nome: "Hospital Importado (fictício)", sigla: "HIMP" },
  caixas: [
    { ref: "c1", nome: "Conselho de Administração", sigla_sugerida: "CONSAD", ligada_a_ref: null, e_diretoria_sugerida: false, conferir: true, motivo: "" },
    { ref: "c2", nome: "Diretoria Geral", sigla_sugerida: "DG", ligada_a_ref: null, e_diretoria_sugerida: true, conferir: false, motivo: "" },
    { ref: "c3", nome: "Gerência Administrativa", sigla_sugerida: "GEADM", ligada_a_ref: "c2", e_diretoria_sugerida: false, conferir: false, motivo: "" },
    { ref: "c4", nome: "Coordenação de Compras", sigla_sugerida: "COMP", ligada_a_ref: "c3", e_diretoria_sugerida: false, conferir: false, motivo: "" },
  ],
  ligacoes_consultivas: [],
  cargos: [{ nome: "Gerente administrativo", caixa_ref: "c3", conferir: false }],
  observacoes: [],
};

/** Entidade nova pelo funil, com uma unidade (Diretoria + GEFIN). */
async function entidade(quem: Quem, sigla = "IMPT") {
  await quem(EQUIPE, "aal2");
  const ent = (await r("public.criar_entidade($1, 'Entidade de importação (fictícia)', null)", [sigla])).id as string;
  const un = (await r("public.criar_unidade($1, 'HUX', 'Hospital fictício')", [ent])).id as string;
  const dir = (await um("select id from area where unidade_id = $1 and e_diretoria", [un])).id as string;
  const dex = (await um("select id from area where entidade_id = $1 and e_diretoria_executiva", [ent])).id as string;
  await c.query("insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, 'GEFIN', 'Gerência financeira', $3)", [ent, un, dir]);
  return { ent, un, dir, dex };
}

/**
 * No Supabase (CI), confirmar_envio confere os objetos no armazenamento; o teste faz o papel do
 * navegador e registra os objetos. No Postgres puro (sem schema storage), não há o que fazer.
 */
async function armazenar(importacao: string) {
  const temStorage = (await dono("select to_regclass('storage.objects') is not null as tem"))[0]!.tem;
  if (!temStorage) return false;
  await dono(
    `insert into storage.objects (bucket_id, name, metadata)
     select 'importacao', f.caminho, jsonb_build_object('size', f.bytes, 'mimetype', f.tipo)
     from importacao_arquivo f where f.importacao_id = $1
     on conflict do nothing`,
    [importacao],
  );
  return true;
}

/** O servidor do Liame verificou os bytes (B2): mesmo SHA-256, páginas, sem sinal, com texto. */
async function verificar(importacao: string, o: { paginas?: number; semTexto?: boolean; sinal?: string | null; sha?: string } = {}) {
  const arquivos = await dono("select id, sha256 from importacao_arquivo where importacao_id = $1 order by criado_em", [importacao]);
  for (const f of arquivos) {
    await servico("public.registrar_verificacao($1, $2, $3, $4, $5)", [f.id, o.sha ?? f.sha256, o.paginas ?? 1, o.semTexto ?? false, o.sinal ?? null]);
  }
}

/** Importação enviada (arquivos registrados, verificados no servidor e confirmados). */
async function enviada(ent: string, un: string | null, criar = false, arquivos: [string, number][] = [["organograma", 1]], paginas = 1) {
  const id = (await r("public.criar_importacao($1, $2, $3)", [ent, un, criar])).id as string;
  for (const [papel, n] of arquivos) {
    const a = await r("public.adicionar_arquivo($1, $2, 'organograma.pdf', 'application/pdf', 1000, $3)", [id, papel, SHA(n)]);
    expect(a.ok).toBe(true);
  }
  await armazenar(id);
  await verificar(id, { paginas });
  const conf = await r("public.confirmar_envio($1)", [id]);
  expect(conf.ok).toBe(true);
  return { id, anterior: conf.anterior as string | null };
}
const iniciar = (id: string) => r("public.iniciar_leitura($1)", [id]);
const registrar = (tentativa: string, proposta: unknown, falha: string | null = null, custo = 0.12, incerto = false) =>
  servico(`public.registrar_resultado_leitura($1, $2::jsonb, $3, 'claude-opus-5-6', 1000, 500, $4, $5)`, [
    tentativa,
    proposta === null ? null : JSON.stringify(proposta),
    falha,
    custo,
    incerto,
  ]);
async function comProposta(ent: string, un: string | null, criar = false) {
  const { id } = await enviada(ent, un, criar);
  const ini = await iniciar(id);
  expect(ini.ok).toBe(true);
  await registrar(ini.tentativa, PROPOSTA);
  return id;
}
const itensUnidade = (extra: Linha[] = []) => ({
  caixas: [
    { ref: "c1", nome: "Conselho de Administração", sigla: "CONSAD", diretoria: false, usar_existente: null, ligada_a_ref: null, ligada_a_id: null },
    { ref: "c2", nome: "Diretoria Geral", sigla: "DG", diretoria: true, usar_existente: null, ligada_a_ref: null, ligada_a_id: null },
    { ref: "c3", nome: "Gerência Administrativa", sigla: "GEADM", diretoria: false, usar_existente: null, ligada_a_ref: "c2", ligada_a_id: null },
    { ref: "c4", nome: "Coordenação de Compras", sigla: "COMP", diretoria: false, usar_existente: null, ligada_a_ref: "c3", ligada_a_id: null },
    ...extra,
  ],
  cargos: [{ nome: "Gerente administrativo", todos: true, corporativo: false, unidades: [] as string[], nova_unidade: false }],
});
const aplicar = (id: string, itens: unknown) => r("public.aplicar_importacao($1, $2::jsonb)", [id, JSON.stringify(itens)]);

// ------------------------------------------------------------------------------------------------
describe("envio", () => {
  it("PR #14: páginas retiradas no navegador ficam registradas e conferidas; sinal 'assinaturas' aceito", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = (await r("public.criar_importacao($1, $2, false)", [ent, un])).id as string;
      const add = (n: number, orig: number | null, ret: number[]) =>
        `select public.adicionar_arquivo('${id}', 'organograma', 'x.pdf', 'application/pdf', 10, '${SHA(n)}', ${orig ?? "null"}, '{${ret.join(",")}}'::integer[])`;
      await recusa(add(1, 3, [3, 3]), [], "importacao_arquivo_invalido"); // repetida
      await recusa(add(1, 3, [4]), [], "importacao_arquivo_invalido"); // fora do total
      await recusa(add(1, 2, [1, 2]), [], "importacao_arquivo_invalido"); // não sobra página
      await recusa(add(1, null, [1]), [], "importacao_arquivo_invalido"); // sem o total
      const a = (await c.query(add(1, 6, [6, 2]))).rows[0].adicionar_arquivo as { id: string };
      expect(await um("select paginas_originais, paginas_retiradas from importacao_arquivo where id = $1", [a.id])).toEqual({ paginas_originais: 6, paginas_retiradas: [2, 6] });
      // Sem os parâmetros novos (chamada antiga), nada retirado.
      const b = await r("public.adicionar_arquivo($1, 'cargos', 'y.pdf', 'application/pdf', 10, $2)", [id, SHA(2)]);
      expect(await um("select paginas_originais, paginas_retiradas from importacao_arquivo where id = $1", [b.id])).toEqual({ paginas_originais: null, paginas_retiradas: [] });
      // O servidor pode registrar o sinal novo: a importação é descartada como nos outros sinais.
      await armazenar(id);
      await verificar(id, { sinal: "assinaturas" });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("descartada");
    });
  });

  it("o banco define o caminho; tipo, tamanho e quantidade conferidos", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = (await r("public.criar_importacao($1, $2, false)", [ent, un])).id as string;
      const a = await r("public.adicionar_arquivo($1, 'organograma', '../../etc/passwd', 'application/pdf', 10, $2)", [id, SHA(1)]);
      expect(a.caminho).toBe(`${ent}/${id}/${a.id}`);
      expect((await um("select nome from importacao_arquivo where id = $1", [a.id])).nome).toBe(".._.._etc_passwd");
      await recusa("select public.adicionar_arquivo($1, 'organograma', 'x', 'text/html', 10, $2)", [id, SHA(2)], "importacao_arquivo_invalido");
      await recusa("select public.adicionar_arquivo($1, 'organograma', 'x', 'application/pdf', 20971521, $2)", [id, SHA(2)], "importacao_arquivo_grande");
      await c.query("select public.adicionar_arquivo($1, 'cargos', 'x', 'application/pdf', 20000000, $2)", [id, SHA(3)]);
      await recusa("select public.adicionar_arquivo($1, 'cargos', 'x', 'application/pdf', 15000000, $2)", [id, SHA(4)], "importacao_total_grande");
      for (let n = 5; n <= 7; n++) await c.query("select public.adicionar_arquivo($1, 'cargos', 'x', 'image/png', 10, $2)", [id, SHA(n)]);
      await recusa("select public.adicionar_arquivo($1, 'cargos', 'x', 'image/png', 10, $2)", [id, SHA(8)], "importacao_muitos_arquivos");
      // No Supabase, sem o objeto no armazenamento não confirma.
      if (await dono("select to_regclass('storage.objects') is not null as tem").then((x) => x[0]!.tem)) {
        await recusa("select public.confirmar_envio($1)", [id], "importacao_arquivo_faltando");
      }
      await armazenar(id);
      // B2: sem a verificação do servidor, não confirma.
      await recusa("select public.confirmar_envio($1)", [id], "importacao_nao_verificado");
      await verificar(id);
      // Depois de confirmado, nada mais entra.
      expect((await r("public.confirmar_envio($1)", [id])).ok).toBe(true);
      expect(await r("public.adicionar_arquivo($1, 'cargos', 'x', 'image/png', 10, $2)", [id, SHA(9)])).toMatchObject({ ok: false, erro: "importacao_situacao" });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("enviado");
    });
  });

  it("quem não configura a entidade não cria, não vê e não lê (isolamento por entidade)", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      await quem(OUTRO);
      expect(await r("public.criar_importacao($1, null, false)", [ent])).toMatchObject({ ok: false, erro: "sem_permissao" });
      expect(await q("select id from importacao where id = $1", [id])).toEqual([]);
      expect(await q("select id from importacao_arquivo where importacao_id = $1", [id])).toEqual([]);
      expect(await iniciar(id)).toMatchObject({ ok: false, erro: "sem_permissao" });
      expect(await aplicar(id, itensUnidade())).toMatchObject({ ok: false, erro: "sem_permissao" });
      expect(await r("public.descartar_importacao($1)", [id])).toMatchObject({ ok: false, erro: "sem_permissao" });
      // Unidade de outra entidade não serve de destino.
      await quem(EQUIPE, "aal2");
      await recusa("select public.criar_importacao($1, $2, false)", [ent, ID.unidade.HEAL], "unidade_invalida");
    });
  });

  it("escrita direta nas tabelas é recusada; só funções gravam", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      await expect(tenta("update importacao set situacao = 'proposta' where id = $1", [id])).rejects.toThrow(/permission denied/);
      await expect(tenta("insert into importacao_tentativa (importacao_id, entidade_id, origem, iniciada_por, prazo, modelo, reserva_usd) values ($1, $2, 'primeira', $3, now(), 'x', 0)", [id, ent, EQUIPE])).rejects.toThrow(/permission denied/);
    });
  });
});

describe("acesso ao documento (LGPD; B1 e I6 da auditoria do PR #13)", () => {
  it("único caminho: registrar_acesso_arquivo grava antes de devolver o caminho; sem permissão, recusa registrada", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const arq = (await um("select id, caminho from importacao_arquivo where importacao_id = $1", [id])) as { id: string; caminho: string };
      expect(await r("public.registrar_acesso_arquivo($1)", [arq.id])).toEqual({ ok: true, caminho: arq.caminho, tipo: "application/pdf" });
      const reg = await dono("select autor, alvo_tabela, depois from registro_administrativo where operacao = 'importacao.ver_documento' and alvo_id = $1", [arq.id]);
      expect(reg).toEqual([{ autor: EQUIPE, alvo_tabela: "importacao_arquivo", depois: { importacao: id, papel: "organograma" } }]);
      // Nova busca do mesmo documento na mesma visita: devolve, sem registro duplicado.
      expect((await r("public.registrar_acesso_arquivo($1)", [arq.id])).ok).toBe(true);
      expect(await dono("select 1 from registro_administrativo where operacao = 'importacao.ver_documento' and alvo_id = $1", [arq.id])).toHaveLength(1);
      await quem(OUTRO);
      expect(await r("public.registrar_acesso_arquivo($1)", [arq.id])).toEqual({ ok: false, erro: "sem_permissao" });
      const recusas = await dono("select count(*)::int as n from registro_administrativo where operacao = 'importacao.ver_documento' and resultado = 'recusa'");
      expect(recusas[0]!.n).toBeGreaterThan(0);
      // Arquivo já removido pela retenção: nada a abrir.
      await quem(EQUIPE, "aal2");
      await servico("public.arquivos_removidos($1::uuid[])", [[arq.id]]);
      expect(await r("public.registrar_acesso_arquivo($1)", [arq.id])).toEqual({ ok: false, erro: "importacao_arquivo_removido" });
    });
  });

  it("o armazenamento não tem leitura direta: nem quem configura a entidade lê o original sem a função", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      expect(await dono("select 1 from pg_proc where proname = 'pode_ler_arquivo'")).toEqual([]);
      const temStorage = (await dono("select to_regclass('storage.objects') is not null as tem"))[0]!.tem;
      if (!temStorage) return; // Postgres puro: sem schema storage (o CI roda no Supabase)
      expect(await dono("select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'SELECT' and qual like '%importacao%'")).toEqual([]);
      // Administrador legítimo, com o objeto no armazenamento: a leitura direta não devolve nada.
      expect((await dono("select count(*)::int as n from storage.objects where bucket_id = 'importacao' and name like $1", [`${ent}/${id}/%`]))[0]!.n).toBe(1);
      expect(await q("select name from storage.objects where bucket_id = 'importacao'")).toEqual([]);
      expect(await dono("select 1 from registro_administrativo where operacao = 'importacao.ver_documento' and depois->>'importacao' = $1", [id])).toEqual([]);
    });
  });
});

describe("verificação no servidor antes da IA (B2 da auditoria do PR #13)", () => {
  it("só a chave de serviço verifica; sinal de dados pessoais descarta e registra só o tipo", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = (await r("public.criar_importacao($1, $2, false)", [ent, un])).id as string;
      const a = await r("public.adicionar_arquivo($1, 'cargos', 'cargos.pdf', 'application/pdf', 1000, $2)", [id, SHA(1)]);
      await expect(tenta("select public.registrar_verificacao($1, $2, 1, false, null)", [a.id, SHA(1)])).rejects.toThrow(/permission denied/);
      await armazenar(id);
      await verificar(id, { sinal: "remuneração individual" });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("descartada");
      const reg = await dono("select autor_tipo, resultado, depois from registro_administrativo where operacao = 'importacao.dados_pessoais' and alvo_id = $1", [id]);
      expect(reg).toEqual([{ autor_tipo: "sistema", resultado: "recusa", depois: { arquivo: a.id, sinal: "remuneração individual" } }]);
      expect(await r("public.confirmar_envio($1)", [id])).toEqual({ ok: false, erro: "importacao_situacao" });
      // O arquivo recusado entra na próxima limpeza, sem esperar 7 dias.
      const lista = await servico<{ id: string }[]>("public.arquivos_para_remover(null, 100)");
      expect(lista.map((x) => x.id)).toContain(a.id);
    });
  });

  it("SHA-256 diferente do declarado não confirma; mais de 60 páginas por importação não confirma", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = (await r("public.criar_importacao($1, $2, false)", [ent, un])).id as string;
      await r("public.adicionar_arquivo($1, 'organograma', 'o.pdf', 'application/pdf', 1000, $2)", [id, SHA(1)]);
      await armazenar(id);
      await verificar(id, { sha: SHA(99) });
      expect(await r("public.confirmar_envio($1)", [id])).toEqual({ ok: false, erro: "importacao_arquivo_alterado" });
      const id2 = (await r("public.criar_importacao($1, $2, false)", [ent, un])).id as string;
      await r("public.adicionar_arquivo($1, 'organograma', 'o.pdf', 'application/pdf', 1000, $2)", [id2, SHA(2)]);
      await r("public.adicionar_arquivo($1, 'cargos', 'c.pdf', 'application/pdf', 1000, $2)", [id2, SHA(3)]);
      await armazenar(id2);
      await verificar(id2, { paginas: 31 });
      await recusa("select public.confirmar_envio($1)", [id2], "importacao_paginas");
    });
  });

  it("produção: nada vai para a IA antes da D20; depois, imagem ou PDF sem texto continua recusado", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      await dono("update plataforma_config set ambiente = 'producao'");
      expect(await iniciar(id)).toEqual({ ok: false, erro: "importacao_d20" });
      await dono("update plataforma_config set ia_dados_reais = true");
      await dono("update importacao_arquivo set sem_texto = true where importacao_id = $1", [id]);
      expect(await iniciar(id)).toEqual({ ok: false, erro: "importacao_sem_texto" });
      await dono("update importacao_arquivo set sem_texto = false where importacao_id = $1", [id]);
      expect(await iniciar(id)).toMatchObject({ ok: true, ambiente: "producao" });
    });
  });
});

describe("leitura", () => {
  it("iniciar devolve só os caminhos registrados; resultado grava a proposta e o registro 'Liame (IA)'", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const ini = await iniciar(id);
      expect(ini).toMatchObject({ ok: true, modelo: "claude-opus-5-6", max_tokens: 32000, destino: "unidade", ambiente: "homologacao" });
      expect(ini.arquivos).toHaveLength(1);
      expect(ini.arquivos[0].caminho).toMatch(new RegExp(`^${ent}/${id}/`));
      expect(ini.siglas).toEqual(["DIR", "GEFIN", "PROTOCOLO"]); // + o Protocolo da Unidade (I7 do PR #35)
      expect(await iniciar(id)).toMatchObject({ ok: false, erro: "importacao_lendo" });
      expect(await r("public.descartar_importacao($1)", [id])).toMatchObject({ ok: false, erro: "importacao_situacao" });
      expect(await registrar(ini.tentativa, PROPOSTA)).toEqual({ ok: true });
      const imp = await um("select situacao, proposta is not null as tem, estrutura_versao from importacao where id = $1", [id]);
      expect(imp).toMatchObject({ situacao: "proposta", tem: true });
      expect(Number(imp.estrutura_versao)).toBeGreaterThan(0);
      const reg = await dono("select autor, autor_tipo, depois from registro_administrativo where operacao = 'importacao.leitura' and alvo_id = $1", [id]);
      expect(reg).toHaveLength(1);
      expect(reg[0]).toMatchObject({ autor: null, autor_tipo: "ia" });
      expect(reg[0].depois).toMatchObject({ resultado: "proposta", caixas: 4, cargos: 1, modelo: "claude-opus-5-6", custo_usd: 0.12 });
      expect(JSON.stringify(reg[0].depois)).not.toContain("Gerência");
    });
  });

  it("só a chave de serviço grava o resultado (B2)", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const ini = await iniciar(id);
      await expect(
        tenta("select public.registrar_resultado_leitura($1, '{}'::jsonb, null, 'x', 0, 0, 0, false)", [ini.tentativa]),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it("I4: tentativa vencida é encerrada antes de recusar 'lendo'; resposta atrasada é ignorada", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const primeira = await iniciar(id);
      await dono("update importacao_tentativa set prazo = now() - interval '1 minute' where id = $1", [primeira.tentativa]);
      const segunda = await iniciar(id);
      expect(segunda).toMatchObject({ ok: true });
      expect(await um("select situacao, cota_devolvida, custo_incerto from importacao_tentativa where id = $1", [primeira.tentativa])).toEqual({
        situacao: "expirada",
        cota_devolvida: true,
        custo_incerto: true,
      });
      expect((await q("select origem from importacao_tentativa where id = $1", [segunda.tentativa]))[0].origem).toBe("nova_leitura");
      // A primeira responde atrasada: ignorada, a importação segue lendo a segunda.
      expect(await registrar(primeira.tentativa, PROPOSTA)).toEqual({ ok: false, ignorada: true });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("lendo");
      // Uso da resposta atrasada fica gravado (a cobrança aconteceu).
      expect(Number((await um("select tokens_entrada from importacao_tentativa where id = $1", [primeira.tentativa])).tokens_entrada)).toBe(1000);
      expect(await registrar(segunda.tentativa, PROPOSTA)).toEqual({ ok: true });
    });
  });

  it("I4: leitura interrompida com a situação ainda 'lendo' volta a ler sem passo extra", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const t = await iniciar(id);
      await dono("update importacao_tentativa set prazo = now() - interval '1 second' where id = $1", [t.tentativa]);
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("lendo");
      expect(await iniciar(id)).toMatchObject({ ok: true });
    });
  });

  it("falha mantém a proposta anterior; só falha técnica devolve a cota", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      const t = await iniciar(id);
      await registrar(t.tentativa, null, "recusa");
      expect((await um("select situacao, proposta is not null as tem from importacao where id = $1", [id]))).toEqual({ situacao: "proposta", tem: true });
      expect((await um("select falha_tipo, cota_devolvida from importacao_tentativa where id = $1", [t.tentativa]))).toEqual({ falha_tipo: "recusa", cota_devolvida: false });
      const t2 = await iniciar(id);
      await registrar(t2.tentativa, null, "tecnica", 0, true);
      expect((await um("select cota_devolvida, custo_incerto, custo_usd from importacao_tentativa where id = $1", [t2.tentativa]))).toEqual({
        cota_devolvida: true,
        custo_incerto: true,
        custo_usd: null,
      });
      // Resposta fora do formato vira falha 'esquema'.
      const t3 = await iniciar(id);
      await registrar(t3.tentativa, { caixas: "x" });
      expect((await um("select situacao, falha_tipo from importacao_tentativa where id = $1", [t3.tentativa]))).toEqual({ situacao: "falhou", falha_tipo: "esquema" });
    });
  });

  it("cota diária por entidade (falha técnica não conta)", async () => {
    await cenario(async (quem) => {
      await dono("update plataforma_config set ia_leituras_dia = 2");
      const { ent, un } = await entidade(quem);
      const a = await enviada(ent, un);
      const t1 = await iniciar(a.id);
      await registrar(t1.tentativa, null, "tecnica");
      const t2 = await iniciar(a.id);
      await registrar(t2.tentativa, PROPOSTA);
      const t3 = await iniciar(a.id);
      await registrar(t3.tentativa, PROPOSTA);
      expect(await iniciar(a.id)).toEqual({ ok: false, erro: "importacao_cota_diaria" });
    });
  });

  it("I2: teto mensal mantém a reserva de leitura com cobrança incerta", async () => {
    await cenario(async (quem) => {
      await dono("update plataforma_config set ia_teto_mensal_usd = 4.10, ia_leituras_dia = 100");
      await dono("update importacao_tentativa set iniciada_em = iniciada_em - interval '40 days'"); // isola de testes anteriores
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un, false, [["organograma", 1]], 60); // 60 páginas: reserva máxima, 2,05
      const t1 = await iniciar(id);
      expect(t1.reserva_usd).toBe(2.05);
      await registrar(t1.tentativa, null, "tecnica", 0, true); // sem resposta: reserva de 2,05 fica
      const t2 = await iniciar(id); // 2,05 + 2,05 = 4,10: cabe
      expect(t2.ok).toBe(true);
      expect(await iniciar(id)).toMatchObject({ ok: false, erro: "importacao_lendo" });
      await registrar(t2.tentativa, PROPOSTA, null, 0.3); // custo real substitui a reserva: 2,05 + 0,30
      const t3 = await iniciar(id); // 2,35 + 2,05 = 4,40 > 4,10
      expect(t3).toEqual({ ok: false, erro: "importacao_teto_mensal" });
    });
  });

  it("descartar não apaga: a importação fica no registro", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      expect(await r("public.descartar_importacao($1)", [id])).toEqual({ ok: true });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("descartada");
      expect(await iniciar(id)).toMatchObject({ ok: false, erro: "importacao_situacao" });
    });
  });
});

describe("aplicação", () => {
  it("cria caixas na ordem das ligações, reaproveita a Diretoria e cria os cargos", async () => {
    await cenario(async (quem) => {
      const { ent, un, dir } = await entidade(quem);
      const id = await comProposta(ent, un);
      const itens = itensUnidade();
      itens.cargos[0] = { ...itens.cargos[0], todos: false, unidades: [un] };
      const res = await aplicar(id, itens);
      expect(res).toMatchObject({ ok: true, unidade_id: un, caixas_criadas: 3, caixas_reaproveitadas: 1, cargos_criados: 1 });
      const caixas = await q("select sigla, nome, ligada_a_id from area where unidade_id = $1 order by sigla", [un]);
      const porSigla = Object.fromEntries(caixas.map((x) => [x.sigla, x]));
      // A Diretoria existente não muda de nome nem de sigla; duas caixas no topo são aceitas.
      expect(porSigla.DIR).toMatchObject({ nome: "Diretoria", ligada_a_id: null });
      expect(porSigla.DG).toBeUndefined();
      expect(porSigla.CONSAD.ligada_a_id).toBeNull();
      expect(porSigla.GEADM.ligada_a_id).toBe(dir);
      expect(porSigla.COMP.ligada_a_id).toBe((await um("select id from area where unidade_id = $1 and sigla = 'GEADM'", [un])).id);
      expect(await q("select nome from cargo where entidade_id = $1 and unidade_id = $2", [ent, un])).toEqual([{ nome: "Gerente administrativo" }]);
      expect((await um("select situacao, aplicado_por from importacao where id = $1", [id]))).toEqual({ situacao: "aplicada", aplicado_por: EQUIPE });
      const reg = await dono("select autor, autor_tipo from registro_administrativo where operacao = 'importacao.aplicar' and alvo_id = $1", [id]);
      expect(reg).toEqual([{ autor: EQUIPE, autor_tipo: "equipe" }]);
      // Não aplica duas vezes.
      expect(await aplicar(id, itens)).toEqual({ ok: false, erro: "importacao_situacao" });
    });
  });

  it("sigla já existente não altera a caixa: conflito, ou usar a existente", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      const gefin = (await um("select id, nome from area where unidade_id = $1 and sigla = 'GEFIN'", [un]));
      const comGefin = itensUnidade([
        { ref: "c9", nome: "Gerência Financeira Nova", sigla: "GEFIN", diretoria: false, usar_existente: null, ligada_a_ref: "c2", ligada_a_id: null },
      ]);
      expect(await aplicar(id, comGefin)).toEqual({ ok: false, conflitos: [{ ref: "c9", motivo: "sigla_existe" }] });
      expect(await q("select sigla from area where unidade_id = $1 order by sigla", [un])).toEqual([{ sigla: "DIR" }, { sigla: "GEFIN" }, { sigla: "PROTOCOLO" }]);
      const usar = itensUnidade([
        { ref: "c9", nome: "Gerência Financeira Nova", sigla: "GEFIN", diretoria: false, usar_existente: gefin.id, ligada_a_ref: null, ligada_a_id: null },
        { ref: "c10", nome: "Contabilidade", sigla: "CONT", diretoria: false, usar_existente: null, ligada_a_ref: "c9", ligada_a_id: null },
      ]);
      expect(await aplicar(id, usar)).toMatchObject({ ok: true, caixas_reaproveitadas: 2 });
      expect((await um("select nome from area where id = $1", [gefin.id])).nome).toBe(gefin.nome);
      expect((await um("select ligada_a_id from area where unidade_id = $1 and sigla = 'CONT'", [un])).ligada_a_id).toBe(gefin.id);
    });
  });

  it("I3: caixa criada por outra pessoa durante a conferência vira conflito só naquela linha", async () => {
    await cenario(async (quem) => {
      const { ent, un, dir } = await entidade(quem);
      const id = await comProposta(ent, un);
      const versao = Number((await um("select estrutura_versao from importacao where id = $1", [id])).estrutura_versao);
      await c.query("insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, 'GEADM', 'Gerência adm. (manual)', $3)", [ent, un, dir]);
      expect(Number(await r("public.versao_da_estrutura($1)", [ent]))).toBeGreaterThan(versao);
      const res = await aplicar(id, itensUnidade());
      expect(res).toEqual({ ok: false, conflitos: [{ ref: "c3", motivo: "sigla_existe" }] });
      expect(await q("select sigla from area where unidade_id = $1 and sigla in ('CONSAD', 'COMP')", [un])).toEqual([]);
      // Uma caixa sem relação com a importação não impede a aplicação (I1 da reauditoria).
      await c.query("insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, 'OUTRA', 'Outra caixa', $3)", [ent, un, dir]);
      const sem = itensUnidade();
      sem.caixas = sem.caixas.filter((x) => x.ref !== "c3").map((x) => (x.ref === "c4" ? { ...x, ligada_a_ref: "c2" } : x));
      expect(await aplicar(id, sem)).toMatchObject({ ok: true, caixas_criadas: 2 });
    });
  });

  it("cargo inválido no último item: nada gravado", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      const itens = itensUnidade();
      itens.cargos = [
        { nome: "Analista", todos: true, corporativo: false, unidades: [], nova_unidade: false },
        { nome: "Sem lugar", todos: false, corporativo: false, unidades: [], nova_unidade: false },
      ];
      expect(await aplicar(id, itens)).toEqual({ ok: false, conflitos: [{ ref: "cargo:Sem lugar", motivo: "cargo_sem_escopo" }] });
      expect(await q("select id from cargo where entidade_id = $1", [ent])).toEqual([]);
      expect(await q("select id from area where unidade_id = $1 and sigla = 'CONSAD'", [un])).toEqual([]);
    });
  });

  it("ciclo entre caixas novas: conflito e nada gravado", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      const itens = {
        caixas: [
          { ref: "a", nome: "Setor A", sigla: "SETA", diretoria: false, usar_existente: null, ligada_a_ref: "b", ligada_a_id: null },
          { ref: "b", nome: "Setor B", sigla: "SETB", diretoria: false, usar_existente: null, ligada_a_ref: "a", ligada_a_id: null },
          { ref: "c", nome: "Setor C", sigla: "SETC", diretoria: false, usar_existente: null, ligada_a_ref: null, ligada_a_id: null },
        ],
        cargos: [],
      };
      const res = await aplicar(id, itens);
      expect(res.ok).toBe(false);
      expect(res.conflitos.map((x: Linha) => x.motivo)).toEqual(["ciclo", "ciclo"]);
      expect(await q("select id from area where unidade_id = $1 and sigla like 'SET%'", [un])).toEqual([]);
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("proposta");
    });
  });

  it("ligação para caixa de outra unidade é recusada", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const outra = (await r("public.criar_unidade($1, 'HUY', 'Outro hospital')", [ent])).id as string;
      const dirOutra = (await um("select id from area where unidade_id = $1", [outra])).id;
      const id = await comProposta(ent, un);
      const itens = { caixas: [{ ref: "x", nome: "Setor X", sigla: "SETX", diretoria: false, usar_existente: null, ligada_a_ref: null, ligada_a_id: dirOutra }], cargos: [] };
      expect(await aplicar(id, itens)).toEqual({ ok: false, conflitos: [{ ref: "x", motivo: "ligacao_invalida" }] });
    });
  });

  it("permissão retirada durante a leitura: aplicação recusada", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      // Outra conta da equipe existe (a última não pode sair); esta sai no meio da conferência.
      await dono("insert into auth.users (id, email) values ('5f000000-0000-4000-8000-000000000001', 'outra-equipe@liame.test')");
      await dono("insert into equipe_liame (user_id, nome) values ('5f000000-0000-4000-8000-000000000001', 'Outra conta (fictícia)')");
      await dono("update equipe_liame set ativo = false where user_id = $1", [EQUIPE]);
      expect(await aplicar(id, itensUnidade())).toMatchObject({ ok: false, erro: "sem_permissao" });
    });
  });

  it("entidade suspensa durante a conferência: aplicação recusada", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      // Suspensão direta só para montar o cenário (pela tela, mudar_situacao_entidade com justificativa).
      await dono("set local session_replication_role = replica");
      await dono("update entidade set situacao = 'suspensa' where id = $1", [ent]);
      await dono("set local session_replication_role = origin");
      expect(await aplicar(id, itensUnidade())).toMatchObject({ ok: false, erro: "importacao_entidade_suspensa" });
      expect(await iniciar(id)).toMatchObject({ ok: false, erro: "importacao_entidade_suspensa" });
    });
  });

  it("unidade criada a partir do documento: a Diretoria nasce com o nome lido", async () => {
    await cenario(async (quem) => {
      const { ent } = await entidade(quem);
      const id = await comProposta(ent, null, true);
      const itens = { ...itensUnidade(), unidade: { sigla: "HIMP", nome: "Hospital Importado (fictício)" } };
      itens.cargos[0] = { ...itens.cargos[0], todos: false, nova_unidade: true };
      const res = await aplicar(id, itens);
      expect(res).toMatchObject({ ok: true, caixas_criadas: 4, caixas_reaproveitadas: 0 });
      const un = res.unidade_id as string;
      expect(await um("select sigla, nome from unidade where id = $1", [un])).toEqual({ sigla: "HIMP", nome: "Hospital Importado (fictício)" });
      expect(await um("select sigla, nome from area where unidade_id = $1 and e_diretoria", [un])).toEqual({ sigla: "DG", nome: "Diretoria Geral" });
      expect(await q("select nome from cargo where unidade_id = $1", [un])).toEqual([{ nome: "Gerente administrativo" }]);
      // Sigla de unidade já usada: conflito.
      const id2 = await comProposta(ent, null, true);
      expect(await aplicar(id2, { ...itens, unidade: { sigla: "HIMP", nome: "Repetida" } })).toMatchObject({
        ok: false,
        conflitos: [{ ref: "unidade", motivo: "sigla_existe" }],
      });
    });
  });

  it("I4 da reauditoria: organograma que já traz o Protocolo não duplica (PROTOCOLO, PROT ou nome Protocolo)", async () => {
    await cenario(async (quem) => {
      const { ent } = await entidade(quem);
      const casos: [string, string, string][] = [
        ["HPA", "PROTOCOLO", "Protocolo Geral"],
        ["HPB", "PROT", "Protocolo e Arquivo"],
        ["HPC", "PRT", "Protocolo"],
      ];
      for (const [sigla, siglaProt, nomeProt] of casos) {
        const id = await comProposta(ent, null, true);
        const itens = {
          ...itensUnidade([{ ref: "c5", nome: nomeProt, sigla: siglaProt, diretoria: false, usar_existente: null, ligada_a_ref: null, ligada_a_id: null }]),
          unidade: { sigla, nome: `Hospital ${sigla} (fictício)` },
        };
        itens.cargos[0] = { ...itens.cargos[0], todos: false, nova_unidade: true };
        const res = await aplicar(id, itens);
        expect(res).toMatchObject({ ok: true });
        const un = res.unidade_id as string;
        const prot = await q("select a.sigla from area a join unidade u on u.caixa_protocolo_id = a.id where u.id = $1", [un]);
        expect(prot).toEqual([{ sigla: siglaProt }]);
        expect(await q("select sigla from area where unidade_id = $1 and (sigla like 'PROT%' or lower(nome) like 'protocolo%') order by sigla", [un]))
          .toEqual([{ sigla: siglaProt }]);
      }
    });
  });

  it("Corporativo: a caixa da diretoria é a Diretoria Executiva", async () => {
    await cenario(async (quem) => {
      const { ent, dex } = await entidade(quem);
      const id = await comProposta(ent, null);
      const itens = itensUnidade();
      itens.cargos[0] = { ...itens.cargos[0], todos: false, corporativo: true };
      expect(await aplicar(id, itens)).toMatchObject({ ok: true });
      expect((await um("select ligada_a_id from area where entidade_id = $1 and unidade_id is null and sigla = 'GEADM'", [ent])).ligada_a_id).toBe(dex);
      expect(await q("select corporativo from cargo where entidade_id = $1", [ent])).toEqual([{ corporativo: true }]);
    });
  });
});

describe("reaproveitamento (S2; S1 da reauditoria)", () => {
  it("mesmo conjunto de arquivos e destino oferece a leitura anterior; outro conjunto, não", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const a = await enviada(ent, un, false, [["organograma", 1], ["cargos", 2]]);
      const t = await iniciar(a.id);
      await registrar(t.tentativa, PROPOSTA);
      const b = await enviada(ent, un, false, [["cargos", 2], ["organograma", 1]]);
      expect(b.anterior).toBe(a.id);
      const outroCargo = await enviada(ent, un, false, [["organograma", 1], ["cargos", 3]]);
      expect(outroCargo.anterior).toBeNull();
      const outroDestino = await enviada(ent, null, false, [["organograma", 1], ["cargos", 2]]);
      expect(outroDestino.anterior).toBeNull();
      expect(await r("public.reaproveitar_leitura($1, $2)", [outroCargo.id, a.id])).toMatchObject({ ok: false });
      expect(await r("public.reaproveitar_leitura($1, $2)", [b.id, a.id])).toEqual({ ok: true });
      expect((await um("select situacao, reaproveitada_de, proposta->>'titulo' as t from importacao where id = $1", [b.id]))).toEqual({
        situacao: "proposta",
        reaproveitada_de: a.id,
        t: PROPOSTA.titulo,
      });
      expect(await q("select id from importacao_tentativa where importacao_id = $1", [b.id])).toEqual([]);
    });
  });
});

describe("retenção (I2; I3 da reauditoria)", () => {
  it("descartada há mais de 7 dias: arquivo listado e dados limpos; aplicada: só a proposta é limpa", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const desc = await comProposta(ent, un);
      await c.query("select public.descartar_importacao($1)", [desc]);
      const apl = await comProposta(ent, un);
      const itens = itensUnidade();
      itens.cargos[0].todos = true;
      await aplicar(apl, itens);
      const recente = await comProposta(ent, un);
      await c.query("select public.descartar_importacao($1)", [recente]);
      await dono(
        `update importacao set criado_em = now() - interval '9 days', enviado_em = now() - interval '9 days',
           descartado_em = case when descartado_em is null then null else now() - interval '8 days' end,
           aplicado_em = case when aplicado_em is null then null else now() - interval '8 days' end where id = any($1)`,
        [[desc, apl]],
      );
      await dono("update importacao_tentativa set iniciada_em = now() - interval '9 days', terminada_em = now() - interval '9 days', prazo = now() - interval '9 days' where importacao_id = any($1)", [[desc, apl]]);
      await servico("public.retencao_importacoes()");
      const ret = { arquivos: await servico<{ id: string; caminho: string }[]>("public.arquivos_para_remover(null, 1000)") };
      const deDesc = (await q("select id from importacao_arquivo where importacao_id = $1", [desc])).map((x) => x.id);
      const ids = ret.arquivos.map((x) => x.id);
      expect(ids).toEqual(expect.arrayContaining(deDesc));
      expect(ids).not.toEqual(expect.arrayContaining((await q("select id from importacao_arquivo where importacao_id = $1", [apl])).map((x) => x.id)));
      expect(ids).not.toEqual(expect.arrayContaining((await q("select id from importacao_arquivo where importacao_id = $1", [recente])).map((x) => x.id)));
      expect(await um("select proposta, conferencia, dados_limpos_em is not null as limpa from importacao where id = $1", [desc])).toEqual({
        proposta: null,
        conferencia: null,
        limpa: true,
      });
      expect((await um("select proposta is null as sem from importacao where id = $1", [apl])).sem).toBe(true);
      expect((await um("select proposta is null as sem from importacao where id = $1", [recente])).sem).toBe(false);
      expect((await um("select nome, sha256 from importacao_arquivo where importacao_id = $1", [desc]))).toEqual({ nome: null, sha256: SHA(1) });
      expect(await servico("public.arquivos_removidos($1::uuid[])", [deDesc])).toBe(deDesc.length);
      // Repetir é seguro: o que já saiu não volta à lista nem gera novo registro.
      expect(await servico("public.arquivos_removidos($1::uuid[])", [deDesc])).toBe(0);
      const ret2 = await servico<{ id: string }[]>("public.arquivos_para_remover(null, 1000)");
      expect(ret2.map((x) => x.id)).not.toEqual(expect.arrayContaining(deDesc));
      // Só a chave de serviço chama a retenção.
      await quem(EQUIPE, "aal2");
      await expect(tenta("select public.retencao_importacoes()")).rejects.toThrow(/permission denied/);
      await expect(tenta("select public.arquivos_para_remover(null, 10)")).rejects.toThrow(/permission denied/);
    });
  });

  it("I3 da reauditoria: com erro e original apagado pela retenção, não lê de novo nem consome cota", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const t = await iniciar(id);
      await registrar(t.tentativa, null, "tecnica", 0); // erro técnico: cota devolvida
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("erro");
      const tentativas = async () => (await um("select count(*)::int as n from importacao_tentativa where importacao_id = $1", [id])).n;
      const antes = await tentativas();
      // Guarda no banco: arquivo marcado como removido = documento expirado, antes de reservar.
      await dono("update importacao_arquivo set removido_em = now() where importacao_id = $1", [id]);
      expect(await iniciar(id)).toEqual({ ok: false, erro: "importacao_expirada" });
      expect(await tentativas()).toBe(antes);
      // Pela limpeza: arquivos_removidos encerra a importação; a tela pede envio novo.
      await dono("update importacao_arquivo set removido_em = null where importacao_id = $1", [id]);
      const ids = (await dono("select id from importacao_arquivo where importacao_id = $1", [id])).map((x) => x.id as string);
      await servico("public.arquivos_removidos($1::uuid[])", [ids]);
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("descartada");
      expect(await iniciar(id)).toMatchObject({ ok: false });
      expect(await tentativas()).toBe(antes);
    });
  });

  it("I2: leitura interrompida e abandonada é encerrada pela limpeza, sem ninguém voltar à tela", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      const t = await iniciar(id);
      await dono("update importacao_tentativa set prazo = now() - interval '1 minute' where id = $1", [t.tentativa]);
      expect((await servico<{ expiradas: number }>("public.retencao_importacoes()")).expiradas).toBeGreaterThanOrEqual(1);
      expect(await um("select situacao, cota_devolvida, custo_incerto from importacao_tentativa where id = $1", [t.tentativa])).toEqual({
        situacao: "expirada",
        cota_devolvida: true,
        custo_incerto: true,
      });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("erro");
    });
  });

  it("I2: a lista percorre mais de 1.000 arquivos em lotes, por cursor, sem repetir nem pular", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const { id } = await enviada(ent, un);
      await r("public.descartar_importacao($1)", [id]);
      // 1.105 arquivos fictícios na mesma importação descartada há 8 dias (só para o teste de volume).
      await dono(
        `insert into importacao_arquivo (importacao_id, entidade_id, papel, tipo, bytes, sha256, caminho)
         select $1::uuid, $2::uuid, 'cargos', 'image/png', 10, lpad(to_hex(g), 64, '0'), $2::text || '/' || $1::text || '/volume-' || g
           from generate_series(1, 1104) g`,
        [id, ent],
      );
      await dono("update importacao set descartado_em = now() - interval '8 days', criado_em = now() - interval '9 days', enviado_em = now() - interval '9 days' where id = $1", [id]);
      const vistos: string[] = [];
      let cursor: string | null = null;
      for (let lote = 0; lote < 5; lote++) {
        const pagina: { id: string }[] = await servico<{ id: string }[]>("public.arquivos_para_remover($1::uuid, 1000)", [cursor]);
        if (pagina.length === 0) break;
        vistos.push(...pagina.map((x) => x.id));
        cursor = pagina[pagina.length - 1]!.id;
      }
      const todos = (await dono("select id from importacao_arquivo where importacao_id = $1", [id])).map((x) => x.id as string);
      expect(todos.length).toBe(1105);
      expect(new Set(vistos).size).toBe(vistos.length);
      expect(vistos).toEqual(expect.arrayContaining(todos));
    });
  });

  it("D18: fim do contrato marca os originais aplicados para a limpeza; só a equipe, com justificativa", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const apl = await comProposta(ent, un);
      await aplicar(apl, itensUnidade());
      const arq = (await um("select id from importacao_arquivo where importacao_id = $1", [apl])).id as string;
      expect((await servico<{ id: string }[]>("public.arquivos_para_remover(null, 1000)")).map((x) => x.id)).not.toContain(arq);
      await recusa("select public.encerrar_retencao_entidade($1, 'curta')", [ent], "justificativa_invalida");
      expect(await r("public.encerrar_retencao_entidade($1, 'Contrato encerrado (fictício)')", [ent])).toMatchObject({ ok: true });
      expect((await servico<{ id: string }[]>("public.arquivos_para_remover(null, 1000)")).map((x) => x.id)).toContain(arq);
      await quem(OUTRO);
      expect(await r("public.encerrar_retencao_entidade($1, 'Contrato encerrado (fictício)')", [ent])).toMatchObject({ ok: false, erro: "sem_permissao" });
    });
  });

  it("proposta abandonada por 30 dias vira descartada", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await entidade(quem);
      const id = await comProposta(ent, un);
      await dono("update importacao set criado_em = now() - interval '31 days', enviado_em = now() - interval '31 days' where id = $1", [id]);
      await dono("update importacao_tentativa set terminada_em = now() - interval '31 days', prazo = now() - interval '31 days' where importacao_id = $1", [id]);
      await servico("public.retencao_importacoes()");
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("descartada");
    });
  });
});

describe("portal da transparência", () => {
  it("só https, até 300 caracteres", async () => {
    await cenario(async (quem) => {
      const { ent } = await entidade(quem);
      await recusa("select public.salvar_portal_transparencia($1, 'http://inseguro.example')", [ent], "portal_invalido");
      expect(await r("public.salvar_portal_transparencia($1, 'https://transparencia.example/org')", [ent])).toEqual({ ok: true });
      expect((await um("select portal_transparencia from entidade where id = $1", [ent])).portal_transparencia).toBe("https://transparencia.example/org");
      await quem(OUTRO);
      expect(await r("public.salvar_portal_transparencia($1, null)", [ent])).toMatchObject({ ok: false });
    });
  });
});

// ------------------------------------------------------------------------------------------------
// I3 da auditoria do PR #35: organograma do ente público lido pela mesma importação com IA.
describe("organograma do ente público (I3 do PR #35)", () => {
  const PROPOSTA_ENTE = {
    titulo: "Organograma do ente (fictício)",
    unidade_sugerida: null,
    caixas: [
      { ref: "c1", nome: "Gabinete", sigla_sugerida: "GABX", ligada_a_ref: null, e_diretoria_sugerida: false, conferir: false, motivo: "" },
      { ref: "c2", nome: "Superintendência fictícia", sigla_sugerida: "SUPX", ligada_a_ref: "c1", e_diretoria_sugerida: false, conferir: false, motivo: "" },
    ],
    ligacoes_consultivas: [],
    cargos: [],
    observacoes: [],
  };

  async function enteComLeitura(quem: Quem) {
    await quem(EQUIPE, "aal2");
    const ente = (await um("select public.salvar_ente(null, 'ENTX', 'Ente fictício de importação') as id")).id as string;
    const id = (await r("public.criar_importacao_ente($1)", [ente])).id as string;
    const a = await r("public.adicionar_arquivo($1, 'organograma', 'organograma.pdf', 'application/pdf', 1000, $2)", [id, SHA(77)]);
    expect(a.caminho).toMatch(new RegExp(`^ente-${ente}/${id}/`));
    await armazenar(id);
    await verificar(id);
    expect(await r("public.confirmar_envio($1)", [id])).toMatchObject({ ok: true });
    return { ente, id };
  }

  it("mesma infraestrutura: verificação, leitura com destino 'ente', registro 'Liame (IA)'; nada gravado até aplicar", async () => {
    await cenario(async (quem) => {
      const { ente, id } = await enteComLeitura(quem);
      await dono("insert into ente_setor (ente_id, sigla, nome) values ($1, 'OUVX', 'Ouvidoria fictícia')", [ente]);
      const ini = await iniciar(id);
      expect(ini).toMatchObject({ ok: true, destino: "ente", siglas: ["OUVX"] });
      expect(await registrar(ini.tentativa, PROPOSTA_ENTE)).toEqual({ ok: true });
      const reg = await dono("select autor_tipo from registro_administrativo where operacao = 'importacao.leitura' and alvo_id = $1", [id]);
      expect(reg).toEqual([{ autor_tipo: "ia" }]);
      // A IA só propôs: o cadastro do ente não mudou.
      expect((await dono("select count(*)::int as n from ente_setor where ente_id = $1", [ente]))[0]!.n).toBe(1);

      // I3 da reauditoria: a importação deste ente não se aplica a outro (tela trocada no meio).
      const outro = (await dono("insert into ente_publico (sigla, nome) values ('OUTX', 'Outro ente fictício') returning id"))[0]!.id as string;
      expect(await r("public.aplicar_importacao_ente($1, $2, '[]'::jsonb)", [id, outro])).toMatchObject({ ok: false, erro: "importacao_outro_ente" });
      expect(await um("select situacao from importacao where id = $1", [id])).toEqual({ situacao: "proposta" });
      // A equipe confere e aplica a lista (que pode ter corrigido): mesma gravação do Colar.
      const lista = [{ sigla: "GABX", nome: "Gabinete", superior: null }, { sigla: "SUPX", nome: "Superintendência corrigida", superior: "GABX" }];
      expect(await r("public.aplicar_importacao_ente($1, $2, $3::jsonb)", [id, ente, JSON.stringify(lista)])).toEqual({ ok: true, novos: 2, atualizados: 0 });
      const setores = await dono("select s.sigla, s.nome, p.sigla as sup from ente_setor s left join ente_setor p on p.id = s.superior_id where s.ente_id = $1 order by s.sigla", [ente]);
      expect(setores).toEqual([
        { sigla: "GABX", nome: "Gabinete", sup: null },
        { sigla: "OUVX", nome: "Ouvidoria fictícia", sup: null },
        { sigla: "SUPX", nome: "Superintendência corrigida", sup: "GABX" },
      ]);
      expect(await um("select situacao, aplicado_por from importacao where id = $1", [id])).toEqual({ situacao: "aplicada", aplicado_por: EQUIPE });
      // Aplicar de novo: a importação já foi aplicada.
      expect(await r("public.aplicar_importacao_ente($1, $2, $3::jsonb)", [id, ente, JSON.stringify(lista)])).toMatchObject({ ok: false, erro: "importacao_situacao" });
    });
  });

  it("só a equipe Liame: administração de entidade não cria, não vê, não aplica; sem segundo fator, também não", async () => {
    await cenario(async (quem) => {
      const { ente, id } = await enteComLeitura(quem);
      const ini = await iniciar(id);
      await registrar(ini.tentativa, PROPOSTA_ENTE);
      for (const [usuario, aal] of [[OUTRO, "aal1"], [EQUIPE, "aal1"]] as const) {
        await quem(usuario, aal);
        expect(await r("public.criar_importacao_ente($1)", [ente])).toMatchObject({ ok: false, erro: "sem_permissao" });
        expect(await q("select id from importacao where id = $1", [id])).toEqual([]);
        expect(await r("public.aplicar_importacao_ente($1, $2, '[]'::jsonb)", [id, ente])).toMatchObject({ ok: false, erro: "sem_permissao" });
        expect(await r("public.iniciar_leitura($1)", [id])).toMatchObject({ ok: false, erro: "sem_permissao" });
      }
    });
  });

  it("a aplicação das entidades (caixas e cargos) não serve para ente; o conjunto de outro destino não é reaproveitado", async () => {
    await cenario(async (quem) => {
      const { ente, id } = await enteComLeitura(quem);
      const ini = await iniciar(id);
      await registrar(ini.tentativa, PROPOSTA_ENTE);
      expect(await aplicar(id, { caixas: [], cargos: [] })).toMatchObject({ ok: false });
      expect((await um("select situacao from importacao where id = $1", [id])).situacao).toBe("proposta");
      // Mesmo arquivo para outro ente: não oferece a leitura do primeiro (conjunto inclui o destino).
      const outro = (await um("select public.salvar_ente(null, 'ENTY', 'Outro ente fictício') as id")).id as string;
      const id2 = (await r("public.criar_importacao_ente($1)", [outro])).id as string;
      await r("public.adicionar_arquivo($1, 'organograma', 'organograma.pdf', 'application/pdf', 1000, $2)", [id2, SHA(77)]);
      await armazenar(id2);
      await verificar(id2);
      expect(await r("public.confirmar_envio($1)", [id2])).toEqual({ ok: true, anterior: null });
      // Para o mesmo ente, oferece.
      const id3 = (await r("public.criar_importacao_ente($1)", [ente])).id as string;
      await r("public.adicionar_arquivo($1, 'organograma', 'organograma.pdf', 'application/pdf', 1000, $2)", [id3, SHA(77)]);
      await armazenar(id3);
      await verificar(id3);
      expect(await r("public.confirmar_envio($1)", [id3])).toEqual({ ok: true, anterior: id });
    });
  });

  it("cota diária das leituras de um ente e teto mensal comum", async () => {
    await cenario(async (quem) => {
      await dono("update plataforma_config set ia_leituras_dia = 1");
      const { id } = await enteComLeitura(quem);
      const t1 = await iniciar(id);
      await registrar(t1.tentativa, PROPOSTA_ENTE);
      expect(await iniciar(id)).toEqual({ ok: false, erro: "importacao_cota_diaria" });
    });
  });
});
