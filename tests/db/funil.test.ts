import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar, emUso } from "./helpers";

// Fase 2.5b1 · Funil de implantação: entidade com Diretoria Executiva, unidades com diretoria,
// cargos, pessoas com CPF cifrado, temas e a regra única do destino, convites em lote (B1, I1, I2)
// e os requisitos de ativação revistos (B2). Cada teste roda numa transação desfeita no fim.
// Todos os dados são fictícios (CPFs gerados, e-mails *.liame.test).

const U = ID.usuario;
const HMTJ = ID.entidade.HMTJ;
const EQUIPE = "50000000-0000-4000-8000-000000000009";
const JUST = "Implantação assistida (teste automatizado, fictício).";
const ESP = { FIN: "80000000-0000-4000-8000-000000000001", JUR: "80000000-0000-4000-8000-000000000004", RH: "80000000-0000-4000-8000-000000000006" };
const CPF = ["52601815906", "08301661305", "18609139034", "99603082430", "62819482112", "99351819019"];

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

type Quem = (usuario: string | null, aal?: "aal1" | "aal2", perfil?: string | null) => Promise<void>;
type Linha = Record<string, unknown>;

async function cenario(fn: (quem: Quem) => Promise<void>) {
  await c.query("begin");
  try {
    const quem: Quem = async (usuario, aal = "aal1", perfil = null) => {
      await c.query("reset role");
      await c.query(`set local role ${usuario ? "authenticated" : "anon"}`);
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(usuario ? { sub: usuario, role: "authenticated", aal } : { role: "anon" }),
      ]);
      await emUso(c, perfil);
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
const r = async (sql: string, params: unknown[] = []) => (await um(`select ${sql} as r`, params)).r as Linha;

/** Como dono do banco (fora do RLS), devolvendo depois o papel e a sessão que estavam em uso. */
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
const conta = async (email: string) =>
  (await dono("insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id", [email]))[0].id as string;
const equipe = (quem: Quem) => quem(EQUIPE, "aal2");

/** Entidade nova pelo funil: entidade (com DEX), unidade (com DIR), gerência, cargo. */
async function funil(quem: Quem, sigla = "NOVA") {
  await equipe(quem);
  const ent = (await r("public.criar_entidade($1, 'Entidade nova (fictícia)', null)", [sigla])).id as string;
  const un = (await r("public.criar_unidade($1, 'HUX', 'Hospital fictício')", [ent])).id as string;
  const dex = (await um("select id from area where entidade_id = $1 and e_diretoria_executiva", [ent])).id as string;
  const dir = (await um("select id from area where unidade_id = $1 and e_diretoria", [un])).id as string;
  const ger = (await um(
    "insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, 'GEFIN', 'Gerência financeira', $3) returning id",
    [ent, un, dir],
  )).id as string;
  const cargo = (await r("public.salvar_cargo(null, $1, null, 'Gerente')", [ent])).id as string;
  return { ent, un, dex, dir, ger, cargo };
}

async function pessoa(ent: string, nome: string, email: string | null, cpf: string | null, cargo: string | null, area: string | null, admin = false) {
  return (await r("public.salvar_pessoa(null, $1, $2, $3, $4, $5, $6, $7)", [ent, nome, email, cpf, cargo, area, admin])) as {
    ok: boolean;
    id: string;
    situacao: string;
  };
}
const emitir = (ent: string, pessoas: string[], chave: string, just: string | null = JUST) =>
  r("public.emitir_convites($1, $2::uuid[], $3, $4)", [ent, pessoas, chave, just]) as Promise<{
    ok: boolean;
    repetido?: boolean;
    erro?: string;
    invalidos?: Linha[];
    convites: { convite_id: string; pessoa_id: string; token?: string; situacao: string }[];
  }>;
const novaChave = async () => (await um("select gen_random_uuid() as id")).id as string;

// ------------------------------------------------------------------------------------------------
describe("estrutura pelo funil", () => {
  it("entidade nasce com a Diretoria Executiva; unidade nasce com a diretoria", async () => {
    await cenario(async (quem) => {
      const { ent, un, dex, dir } = await funil(quem);
      expect(await um("select sigla, unidade_id, ligada_a_id from area where id = $1", [dex])).toEqual({ sigla: "DEX", unidade_id: null, ligada_a_id: null });
      expect(await um("select sigla, e_diretoria from area where id = $1", [dir])).toEqual({ sigla: "DIR", e_diretoria: true });
      // A DEX fica no topo; não há duas DEX ativas.
      await recusa("update area set ligada_a_id = $1 where id = $2", [dir, dex], "organograma_dex");
      await expect(tenta("insert into area (entidade_id, sigla, nome, e_diretoria_executiva) values ($1, 'DEX2', 'Outra', true)", [ent])).rejects.toThrow();
      await c.query("select public.marcar_etapa($1, 4)", [ent]);
      expect((await um("select implantacao_etapa from entidade where id = $1", [ent])).implantacao_etapa).toBe(4);
      void un;
    });
  });

  it("CNPJ conferido; sigla não muda pela tela", async () => {
    await cenario(async (quem) => {
      const { ent } = await funil(quem);
      await recusa("select public.salvar_entidade($1, 'Nome', '11.111.111/1111-11')", [ent], "cnpj_invalido");
      expect(await r("public.salvar_entidade($1, 'Entidade renomeada', '11.222.333/0001-81')", [ent])).toEqual({ ok: true });
      expect(await um("select nome, cnpj from entidade where id = $1", [ent])).toEqual({ nome: "Entidade renomeada", cnpj: "11222333000181" });
    });
  });

  it("excluir unidade: só vazia e em implantação; com caixa abaixo, só desativa", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await funil(quem);
      await recusa("select public.excluir_unidade($1)", [un], "unidade_nao_vazia");
      const vazia = (await r("public.criar_unidade($1, 'UPX', 'UPA fictícia')", [ent])).id as string;
      expect(await r("public.excluir_unidade($1)", [vazia])).toEqual({ ok: true });
      expect(await q("select id from unidade where id = $1", [vazia])).toEqual([]);
      const reg = await um("select antes->>'sigla' as sigla from registro_administrativo where operacao = 'unidade.excluir' order by id desc limit 1");
      expect(reg.sigla).toBe("UPX");
    });
  });

  it("quem não é da equipe nem da administração não cria unidade, cargo, pessoa ou tema", async () => {
    await cenario(async (quem) => {
      const { ent } = await funil(quem);
      await quem(U.juliana);
      expect(await r("public.criar_unidade($1, 'XX', 'Recusada')", [ent])).toMatchObject({ ok: false, erro: "sem_permissao" });
      expect(await r("public.salvar_cargo(null, $1, null, 'X')", [ent])).toMatchObject({ ok: false });
      expect((await pessoa(ent, "Recusada", null, null, null, null)).ok).toBe(false);
      // Equipe sem segundo fator também não.
      await quem(EQUIPE, "aal1");
      expect(await r("public.criar_unidade($1, 'XX', 'Recusada')", [ent])).toMatchObject({ ok: false });
      // Outra entidade: a administração da HMTJ não mexe na entidade nova.
      await quem(U.marta, "aal1", ID.perfil.marta);
      expect(await r("public.definir_tema($1, null, $2, null, '{}')", [ent, ESP.FIN])).toMatchObject({ ok: false });
    });
  });
});

describe("cargos", () => {
  it("importa do catálogo sem duplicar; sem ninguém exclui, em uso desativa; não muda acesso", async () => {
    await cenario(async (quem) => {
      const { ent, ger } = await funil(quem);
      const padroes = (await q("select id from cargo_padrao where nome in ('Analista', 'Coordenador(a)')")).map((x) => x.id);
      expect(await r("public.importar_cargos($1, $2::uuid[])", [ent, padroes])).toEqual({ ok: true, importados: 2 });
      expect(await r("public.importar_cargos($1, $2::uuid[])", [ent, padroes])).toEqual({ ok: true, importados: 0 });
      const analista = (await um("select id from cargo where entidade_id = $1 and nome = 'Analista'", [ent])).id as string;
      const coord = (await um("select id from cargo where entidade_id = $1 and nome = 'Coordenador(a)'", [ent])).id as string;
      await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], analista, ger);
      expect(await r("public.remover_cargo($1)", [analista])).toEqual({ ok: true, acao: "desativado" });
      expect(await r("public.remover_cargo($1)", [coord])).toEqual({ ok: true, acao: "excluido" });
      // O cargo nunca entra no vínculo do convite (só papel, unidade e área).
      const cols = (await q("select column_name from information_schema.columns where table_name = 'convite_vinculo'")).map((x) => x.column_name);
      expect(cols).not.toContain("cargo_id");
    });
  });
});

describe("pessoas e CPF (D10, D13, I4)", () => {
  it("rascunho com dado faltando; completa fica a convidar", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      expect((await pessoa(ent, "Sem e-mail", null, CPF[0], cargo, ger)).situacao).toBe("rascunho");
      expect((await pessoa(ent, "Sem CPF", "semcpf@nova.liame.test", null, cargo, ger)).situacao).toBe("rascunho");
      expect((await pessoa(ent, "Sem cargo", "semcargo@nova.liame.test", CPF[1], null, ger)).situacao).toBe("rascunho");
      expect((await pessoa(ent, "Completa", "completa@nova.liame.test", CPF[2], cargo, ger)).situacao).toBe("a_convidar");
      // Administradora sem caixa também pode ser convidada.
      expect((await pessoa(ent, "Só administração", "adm@nova.liame.test", CPF[3], cargo, null, true)).situacao).toBe("a_convidar");
    });
  });

  it("CPF inválido e duplicado recusados; mesmo CPF em outra entidade é independente; só mascarado na leitura", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      await recusa("select public.salvar_pessoa(null, $1, 'X', null, '111.111.111-11', null, null, false)", [ent], "cpf_invalido");
      await recusa("select public.salvar_pessoa(null, $1, 'X', null, '123.456.789-00', null, null, false)", [ent], "cpf_invalido");
      const p = await pessoa(ent, "Bruno Fictício", "bruno@nova.liame.test", CPF[0], cargo, ger);
      await recusa("select public.salvar_pessoa(null, $1, 'Outro', 'outro@nova.liame.test', $2, null, null, false)", [ent, CPF[0]], "pessoa_duplicada");
      await recusa("select public.salvar_pessoa(null, $1, 'Outro', 'bruno@nova.liame.test', null, null, null, false)", [ent], "pessoa_duplicada");
      // Outra entidade: o mesmo CPF entra (HMAC por entidade) e a mensagem não fala de outras.
      const outra = await funil(quem, "OUTRA");
      expect((await pessoa(outra.ent, "Bruno Fictício", "bruno@outra.liame.test", CPF[0], outra.cargo, outra.ger)).ok).toBe(true);
      const hm = await dono("select count(distinct cpf_hmac)::int as n from pessoa where nome = 'Bruno Fictício'");
      expect(hm[0].n).toBe(2);
      // Leitura pela API: máscara, nunca o número; colunas cifradas fora do alcance.
      expect(await um("select cpf_mascarado from pessoa where id = $1", [p.id])).toEqual({ cpf_mascarado: "***.018.159-**" });
      await expect(tenta("select cpf_cifrado from pessoa")).rejects.toThrow(/permission denied/);
      await expect(tenta("select cpf_hmac from pessoa")).rejects.toThrow(/permission denied/);
      // O número nunca fica em texto claro: nem na pessoa, nem no registro.
      const claro = await dono(
        "select (select count(*) from pessoa where row_to_json(pessoa)::text like '%' || $1 || '%')::int as p, (select count(*) from registro_administrativo where row_to_json(registro_administrativo)::text like '%' || $1 || '%')::int as r",
        [CPF[0]],
      );
      expect(claro[0]).toEqual({ p: 0, r: 0 });
    });
  });

  it("CPF completo só para a administração da entidade, e cada consulta vai para o registro", async () => {
    await cenario(async (quem) => {
      const p = await pessoa(HMTJ, "Carla Fictícia", "carla@hmtj.liame.test", CPF[4], null, null);
      void p;
      await quem(U.marta, "aal1", ID.perfil.marta);
      const p2 = await pessoa(HMTJ, "Diego Fictício", "diego@hmtj.liame.test", CPF[5], null, null);
      expect(await r("public.ver_cpf($1)", [p2.id])).toBe(CPF[5]);
      const reg = await um("select depois->>'cpf' as cpf from registro_administrativo where operacao = 'pessoa.ver_cpf' order by id desc limit 1");
      expect(reg.cpf).toBe("***.518.190-**");
      // Equipe (implantação) e outras entidades não veem o número.
      await equipe(quem);
      expect(await r("public.ver_cpf($1)", [p2.id])).toBeNull();
      await quem(U.helena, "aal1", ID.perfil.helena);
      expect(await r("public.ver_cpf($1)", [p2.id])).toBeNull();
    });
  });

  it("na homologação, só e-mails de teste", async () => {
    await cenario(async (quem) => {
      const { ent } = await funil(quem);
      await recusa("select public.salvar_pessoa(null, $1, 'Real', 'alguem@gmail.com', null, null, null, false)", [ent], "email_fora_do_teste");
    });
  });

  it("pessoa cadastrada por engano: exclui enquanto nunca teve acesso; depois, não", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const p = await pessoa(ent, "Engano Fictício", "engano@nova.liame.test", CPF[0], cargo, ger);
      expect(await r("public.excluir_pessoa($1)", [p.id])).toEqual({ ok: true });
      const reg = await um("select antes->>'cpf' as cpf, antes->>'email' as email from registro_administrativo where operacao = 'pessoa.excluir' order by id desc limit 1");
      expect(reg).toEqual({ cpf: "***.018.159-**", email: "e***@nova.liame.test" });
      const p2 = await pessoa(ent, "Ativa Fictícia", "ativa@nova.liame.test", CPF[1], cargo, ger);
      const e = await emitir(ent, [p2.id], await novaChave());
      const usuario = await conta("ativa@nova.liame.test");
      await quem(usuario);
      expect(await r("public.aceitar_convite($1)", [e.convites[0]!.token])).toMatchObject({ ok: true });
      await equipe(quem);
      await recusa("select public.excluir_pessoa($1)", [p2.id], "pessoa_com_acesso");
    });
  });
});

describe("temas e a regra única do destino (A6, I3)", () => {
  it("destino da unidade, do Corporativo e diretoria; Testar e Iniciar processo usam a mesma função", async () => {
    await cenario(async (quem) => {
      const { ent, un, dex, dir, ger } = await funil(quem);
      const jur = (await um("insert into area (entidade_id, sigla, nome, ligada_a_id) values ($1, 'JUR', 'Jurídico', $2) returning id", [ent, dex])).id;
      expect(await r("public.definir_tema($1, $2, $3, $4, '{}')", [ent, un, ESP.FIN, ger])).toEqual({ ok: true });
      expect(await r("public.definir_tema($1, null, $2, $3, '{}')", [ent, ESP.JUR, jur])).toEqual({ ok: true });
      const d = await q("select especialidade_id, area_id, motivo from public.destinos_sugeridos($1, $2)", [ent, un]);
      const por = new Map(d.map((x) => [x.especialidade_id, x]));
      expect(por.get(ESP.FIN)).toMatchObject({ area_id: ger, motivo: "destino_unidade" });
      expect(por.get(ESP.JUR)).toMatchObject({ area_id: jur, motivo: "destino_corporativo" });
      expect(por.get(ESP.RH)).toMatchObject({ area_id: dir, motivo: "diretoria_unidade" });
      // Corporativo (unidade nula): tema sem destino vai para a Diretoria Executiva.
      const corp = await q("select especialidade_id, area_id, motivo from public.destinos_sugeridos($1, null)", [ent]);
      expect(corp.find((x) => x.especialidade_id === ESP.RH)).toMatchObject({ area_id: dex, motivo: "diretoria_executiva" });
      // Cada linha é exatamente a regra privada (a mesma que o Iniciar processo usa).
      const todas = await q("select unidade_id, especialidade_id, area_id, motivo from public.destinos_sugeridos($1, $2) union all select unidade_id, especialidade_id, area_id, motivo from public.destinos_sugeridos($1, null)", [ent, un]);
      for (const l of todas) {
        const regra = await dono("select area_id, motivo from privado.destino_sugerido($1, $2, $3)", [ent, l.unidade_id, l.especialidade_id]);
        expect(regra[0] ?? { area_id: null, motivo: "sem_destino" }).toEqual({ area_id: l.area_id, motivo: l.motivo });
      }
      // Quem trabalha na entidade (ativa) também lê os destinos; outra entidade não.
      await quem(U.juliana, "aal1", ID.perfil.juliana);
      expect((await q("select * from public.destinos_sugeridos($1, null)", [HMTJ])).length).toBeGreaterThan(0);
      expect(await q("select * from public.destinos_sugeridos($1, null)", [ent])).toEqual([]);
      // Unidade de outra entidade: nada.
      await equipe(quem);
      expect(await q("select * from public.destinos_sugeridos($1, $2)", [HMTJ, un])).toEqual([]);
    });
  });

  it("I3 (auditoria do PR #11): 25 unidades × 50 temas; a consulta por unidade traz todos os temas dela", async () => {
    await cenario(async (quem) => {
      const { ent, dir } = await funil(quem);
      await dono(
        "insert into especialidade (codigo, nome) select 'Q' || chr(65 + i / 26) || chr(65 + i % 26), 'Tema de escala ' || i from generate_series(0, 49) i",
      );
      for (let i = 0; i < 24; i++) await r("public.criar_unidade($1, $2, 'Unidade de escala')", [ent, `UE${i}`]);
      const temas = Number((await um("select count(*)::int as n from especialidade where ativa")).n);
      const unidades = Number((await um("select count(*)::int as n from unidade where entidade_id = $1 and ativa", [ent])).n);
      expect((unidades + 1) * temas).toBeGreaterThan(1000);
      const ultimo = (await um("select id from especialidade where nome = 'Tema de escala 49'")).id;
      const un = (await um("select unidade_id from area where id = $1", [dir])).unidade_id;
      const linhas = await q("select especialidade_id, area_id, motivo from public.destinos_sugeridos($1, $2)", [ent, un]);
      expect(linhas).toHaveLength(temas);
      expect(linhas.find((x) => x.especialidade_id === ultimo)).toMatchObject({ area_id: dir, motivo: "diretoria_unidade" });
    });
  });

  it("um destino por (unidade, tema), inclusive no Corporativo; caixa de outra unidade recusada", async () => {
    await cenario(async (quem) => {
      const { ent, un, dex, ger } = await funil(quem);
      const un2 = (await r("public.criar_unidade($1, 'UPX', 'UPA fictícia')", [ent])).id as string;
      await recusa("select public.definir_tema($1, $2, $3, $4, '{}')", [ent, un2, ESP.FIN, ger], "tema_outra_unidade");
      await recusa("select public.definir_tema($1, null, $2, $3, '{}')", [ent, ESP.FIN, ger], "tema_outra_unidade");
      await r("public.definir_tema($1, null, $2, $3, '{}')", [ent, ESP.FIN, dex]);
      await expect(tenta("insert into tema_destino (entidade_id, unidade_id, especialidade_id, area_id) values ($1, null, $2, $3)", [ent, ESP.FIN, dex]))
        .rejects.toThrow();
      await dono("insert into tema_destino (entidade_id, unidade_id, especialidade_id, area_id) values ($1, $2, $3, $4)", [ent, un, ESP.FIN, ger]);
      await expect(dono("insert into tema_destino (entidade_id, unidade_id, especialidade_id, area_id) values ($1, $2, $3, $4)", [ent, un, ESP.FIN, ger]))
        .rejects.toThrow(/duplicate key/);
    });
  });

  it("caixa que recebe tema não é desativada sem substituta; com substituta, o tema passa a ela", async () => {
    await cenario(async (quem) => {
      const { ent, un, dir, ger } = await funil(quem);
      await r("public.definir_tema($1, $2, $3, $4, $5::uuid[])", [ent, un, ESP.FIN, ger, [dir]]);
      expect((await q("select area_id from tema_acompanhamento where entidade_id = $1", [ent])).map((x) => x.area_id)).toEqual([dir]);
      await recusa("update area set ativa = false where id = $1", [ger], "area_recebe_tema");
      await recusa("select public.desativar_caixa($1, null)", [ger], "area_recebe_tema");
      expect(await r("public.desativar_caixa($1, $2)", [ger, dir])).toEqual({ ok: true });
      expect((await um("select area_id from tema_destino where entidade_id = $1", [ent])).area_id).toBe(dir);
      expect((await um("select ativa from area where id = $1", [ger])).ativa).toBe(false);
    });
  });
});

describe("convites em lote (A8, I1, D9 com B1)", () => {
  it("lote: links uma vez; repetir a chave devolve o resultado sem links e sem duplicar", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      const b = await pessoa(ent, "Beto Fictício", "beto@nova.liame.test", CPF[1], cargo, ger);
      const chave = await novaChave();
      const e1 = await emitir(ent, [a.id, b.id], chave);
      expect(e1).toMatchObject({ ok: true, repetido: false });
      expect(e1.convites).toHaveLength(2);
      expect(e1.convites.every((x) => typeof x.token === "string" && x.token.length >= 43)).toBe(true);
      const e2 = await emitir(ent, [a.id, b.id], chave);
      expect(e2).toMatchObject({ ok: true, repetido: true });
      expect(e2.convites.every((x) => x.token === undefined)).toBe(true);
      expect((await um("select count(*)::int as n from convite where entidade_id = $1", [ent])).n).toBe(2);
      // O banco guarda só o resumo do link; a API nem vê a coluna.
      const t = e1.convites[0]!.token!;
      const guardado = await dono("select count(*)::int as n from convite where row_to_json(convite)::text like '%' || $1 || '%'", [t]);
      expect(guardado[0].n).toBe(0);
      await expect(tenta("select token_hash from convite")).rejects.toThrow(/permission denied/);
      expect((await um("select situacao from pessoa where id = $1", [a.id])).situacao).toBe("convidada");
    });
  });

  it("cadastro incompleto não entra: o lote inteiro é recusado com a lista do que corrigir", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const ok = await pessoa(ent, "Pronta", "pronta@nova.liame.test", CPF[0], cargo, ger);
      const rasc = await pessoa(ent, "Rascunho", null, null, cargo, ger);
      const e = await emitir(ent, [ok.id, rasc.id], await novaChave());
      expect(e).toMatchObject({ ok: false, erro: "itens_invalidos" });
      expect(e.invalidos).toEqual([{ pessoa_id: rasc.id, nome: "Rascunho", motivo: "cadastro_incompleto" }]);
      expect(await q("select id from convite where entidade_id = $1", [ent])).toEqual([]);
    });
  });

  it("gerar links de novo: o anterior fica substituído e o link antigo não vale mais", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      const antigo = (await emitir(ent, [a.id], await novaChave())).convites[0]!.token!;
      const novo = (await emitir(ent, [a.id], await novaChave())).convites[0]!.token!;
      expect((await q("select situacao from convite where pessoa_id = $1 order by criado_em, situacao", [a.id])).map((x) => x.situacao).sort())
        .toEqual(["pendente", "substituido"]);
      await quem(null);
      expect(await r("public.consultar_convite($1)", [antigo])).toEqual({ valido: false });
      expect(await r("public.consultar_convite($1)", [novo])).toMatchObject({ valido: true, email: "a***@nova.liame.test", pode_criar_conta: true });
      expect(await r("public.consultar_convite($1, 'ANA@nova.liame.test')", [novo])).toMatchObject({ email_confere: true });
      expect(await r("public.consultar_convite($1, 'outra@nova.liame.test')", [novo])).toMatchObject({ email_confere: false });
      const usuario = await conta("ana@nova.liame.test");
      await quem(usuario);
      expect(await r("public.aceitar_convite($1)", [antigo])).toMatchObject({ ok: false });
      expect(await r("public.aceitar_convite($1)", [novo])).toMatchObject({ ok: true, perfis: 1 });
    });
  });

  it("quem emite (D9): equipe só em implantação e com justificativa; área e outra entidade não", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      await recusa("select public.emitir_convites($1, $2::uuid[], gen_random_uuid(), null)", [ent, [a.id]], "justificativa_invalida");
      await quem(U.juliana, "aal1", ID.perfil.juliana);
      expect(await emitir(ent, [a.id], await novaChave())).toMatchObject({ ok: false, erro: "sem_permissao" });
      await quem(U.marta, "aal1", ID.perfil.marta);
      expect(await emitir(ent, [a.id], await novaChave())).toMatchObject({ ok: false, erro: "sem_permissao" });
      // Pessoa de outra entidade no lote: recusada.
      await equipe(quem);
      const cargoHmtj = (await r("public.salvar_cargo(null, $1, null, 'Analista')", [HMTJ])).id as string;
      const p = await pessoa(HMTJ, "Da HMTJ", "dahmtj@hmtj.liame.test", CPF[1], cargoHmtj, ID.area.HEAL_GEFIN);
      expect(await emitir(ent, [p.id], await novaChave())).toMatchObject({ ok: false, erro: "itens_invalidos" });
      // Entidade ativa: a equipe não emite mais (só a administração).
      expect(await emitir(HMTJ, [p.id], await novaChave())).toMatchObject({ ok: false, erro: "sem_permissao" });
      await quem(U.marta, "aal1", ID.perfil.marta);
      expect(await emitir(HMTJ, [p.id], await novaChave(), null)).toMatchObject({ ok: true });
    });
  });

  it("B1: convite emitido pela equipe na implantação continua valendo depois da ativação", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const adm = await pessoa(ent, "Admin Fictícia", "admin@nova.liame.test", CPF[0], cargo, null, true);
      const func = await pessoa(ent, "Func Fictício", "func@nova.liame.test", CPF[1], cargo, ger);
      const rev = await pessoa(ent, "Revogado Fictício", "rev@nova.liame.test", CPF[2], cargo, ger);
      const venc = await pessoa(ent, "Vencido Fictício", "venc@nova.liame.test", CPF[3], cargo, ger);
      const e = await emitir(ent, [adm.id, func.id, rev.id, venc.id], await novaChave());
      const token = new Map(e.convites.map((x) => [x.pessoa_id, x]));
      // Administração: aceite → aguardando confirmação → equipe confirma.
      const uAdm = await conta("admin@nova.liame.test");
      await quem(uAdm);
      expect(await r("public.aceitar_convite($1)", [token.get(adm.id)!.token])).toMatchObject({ ok: true, aguarda_confirmacao: true, perfis: 0 });
      expect(await q("select id from perfil where user_id = $1", [uAdm])).toEqual([]);
      await equipe(quem);
      expect(await r("public.confirmar_administrador($1, $2)", [token.get(adm.id)!.convite_id, JUST])).toEqual({ ok: true });
      expect(await r("public.confirmar_administrador($1, $2)", [token.get(adm.id)!.convite_id, JUST])).toEqual({ ok: false, erro: "ja_confirmado" });
      expect(await r("public.revogar_convite($1)", [token.get(rev.id)!.convite_id])).toEqual({ ok: true });
      await dono("update convite set expira_em = now() - interval '1 minute' where id = $1", [token.get(venc.id)!.convite_id]);
      expect(await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST])).toEqual({ ok: true });
      // "No dia seguinte": o convite da equipe continua valendo.
      const uFunc = await conta("func@nova.liame.test");
      await quem(uFunc);
      expect(await r("public.aceitar_convite($1)", [token.get(func.id)!.token])).toMatchObject({ ok: true, perfis: 1 });
      const perfil = await um("select papel, area_id from perfil where user_id = $1", [uFunc]);
      expect(perfil).toEqual({ papel: "area", area_id: ger });
      // Revogado e vencido: recusados.
      const uRev = await conta("rev@nova.liame.test");
      await quem(uRev);
      expect(await r("public.aceitar_convite($1)", [token.get(rev.id)!.token])).toMatchObject({ ok: false });
      const uVenc = await conta("venc@nova.liame.test");
      await quem(uVenc);
      expect(await r("public.aceitar_convite($1)", [token.get(venc.id)!.token])).toMatchObject({ ok: false });
    });
  });

  it("administradora com lotação recebe os dois vínculos; nenhum privilégio antes da confirmação", async () => {
    await cenario(async (quem) => {
      const { ent, dir, cargo } = await funil(quem);
      const a = await pessoa(ent, "Diretora Fictícia", "diretora@nova.liame.test", CPF[0], cargo, dir, true);
      const e = await emitir(ent, [a.id], await novaChave());
      const u = await conta("diretora@nova.liame.test");
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [e.convites[0]!.token])).toMatchObject({ ok: true, perfis: 1, aguarda_confirmacao: true });
      expect((await q("select papel from perfil where user_id = $1", [u])).map((x) => x.papel)).toEqual(["diretor"]);
      expect(await q("select id from pessoa where entidade_id = $1", [ent])).toEqual([]); // ainda não administra
      await equipe(quem);
      await r("public.confirmar_administrador($1, $2)", [e.convites[0]!.convite_id, JUST]);
      expect((await dono("select papel::text from perfil where user_id = $1 order by papel", [u])).map((x) => x.papel)).toEqual(["admin_entidade", "diretor"]);
    });
  });

  it("aceite com outra conta não gasta o convite; conta da equipe nunca aceita; uso único", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      const t = (await emitir(ent, [a.id], await novaChave())).convites[0]!.token!;
      const intrusa = await conta("intrusa@nova.liame.test");
      await quem(intrusa);
      expect(await r("public.aceitar_convite($1)", [t])).toMatchObject({ ok: false });
      await quem(EQUIPE, "aal2");
      expect(await r("public.aceitar_convite($1)", [t])).toMatchObject({ ok: false });
      const u = await conta("ana@nova.liame.test");
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [t])).toMatchObject({ ok: true });
      expect(await r("public.aceitar_convite($1)", [t])).toEqual({ ok: false, erro: "convite_utilizado" });
    });
  });
});

describe("ativação (B2)", () => {
  it("cada obrigatório faltando recusa; só avisos não travam", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger, cargo } = await funil(quem);
      const falta = async () =>
        (await q("select etapa from public.painel_implantacao($1) where obrigatoria and not ok order by etapa", [ent])).map((x) => x.etapa);
      expect(await falta()).toEqual(["administrador"]);
      await recusa("select public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST], "implantacao_incompleta");
      // Sem diretoria na unidade (desativada por fora): obrigatório.
      await dono("update area set e_diretoria = false where unidade_id = $1 and e_diretoria", [un]);
      expect(await falta()).toEqual(["administrador", "diretorias"]);
      await dono("update area set e_diretoria = true where unidade_id = $1 and sigla = 'DIR'", [un]);
      // Administrador confirmado; avisos continuam: área sem especialidade, caixa vazia, tema sem destino, convite pendente.
      const adm = await pessoa(ent, "Admin Fictícia", "admin@nova.liame.test", CPF[0], cargo, null, true);
      const func = await pessoa(ent, "Pendente Fictício", "pend@nova.liame.test", CPF[1], cargo, ger);
      const e = await emitir(ent, [adm.id, func.id], await novaChave());
      const conv = e.convites.find((x) => x.pessoa_id === adm.id)!;
      const u = await conta("admin@nova.liame.test");
      await quem(u);
      await r("public.aceitar_convite($1)", [conv.token]);
      await equipe(quem);
      await r("public.confirmar_administrador($1, $2)", [conv.convite_id, JUST]);
      expect(await falta()).toEqual([]);
      const avisos = (await q("select etapa from public.painel_implantacao($1) where not obrigatoria and not ok order by etapa", [ent])).map((x) => x.etapa);
      expect(avisos).toEqual(expect.arrayContaining(["caixas_vazias", "convites", "temas"]));
      expect(await q("select 1 from public.painel_implantacao($1) where etapa = 'especialidades'", [ent])).toEqual([]);
      expect(await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST])).toEqual({ ok: true });
    });
  });

  it("sem Diretoria Executiva ativa, não ativa", async () => {
    await cenario(async (quem) => {
      const { ent, dex } = await funil(quem);
      await dono("update area set ativa = false where id = $1", [dex]);
      const falta = (await q("select etapa from public.painel_implantacao($1) where obrigatoria and not ok order by etapa", [ent])).map((x) => x.etapa);
      expect(falta).toContain("dex");
    });
  });

  it("resumo da implantação (S2) conta o que a tela mostra", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      await pessoa(ent, "Pronta", "pronta@nova.liame.test", CPF[0], cargo, ger);
      await pessoa(ent, "Rascunho", null, null, cargo, ger);
      const res = await um("select * from public.resumo_implantacao($1)", [ent]);
      // I7 do PR #35: + o Protocolo da Unidade e o do Corporativo, que nascem sozinhos.
      expect(res).toMatchObject({ unidades: 1, caixas: 5, cargos: 1, pessoas: 2, prontas: 1, incompletas: 1, convidadas: 0, ativas: 0, temas_configurados: 0 });
      expect(res.caixas_sem_ninguem).toBe(4); // DEX, DIR e os dois Protocolos
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Auditoria do PR #11 (Codex): regressões de B1–B3, I4–I6. Tudo no banco, sem etapa nova na tela.

/** Entidade nova com a primeira administradora confirmada (ainda em implantação). */
async function comAdministradora(quem: Quem) {
  const base = await funil(quem);
  const adm = await pessoa(base.ent, "Admin Fictícia", "admin@nova.liame.test", CPF[0], base.cargo, null, true);
  const e = await emitir(base.ent, [adm.id], await novaChave());
  const uAdm = await conta("admin@nova.liame.test");
  await quem(uAdm);
  await r("public.aceitar_convite($1)", [e.convites[0]!.token]);
  await equipe(quem);
  await r("public.confirmar_administrador($1, $2)", [e.convites[0]!.convite_id, JUST]);
  const perfilAdm = (await dono("select id from perfil where user_id = $1 and papel = 'admin_entidade'", [uAdm]))[0].id as string;
  return { ...base, adm, uAdm, perfilAdm };
}

describe("auditoria do PR #11 · quem emite e autoconcessão (B1)", () => {
  it("administradora confirmada não emite durante a implantação; depois da ativação, emite sem justificativa", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo, uAdm, perfilAdm } = await comAdministradora(quem);
      const func = await pessoa(ent, "Func Fictício", "func@nova.liame.test", CPF[1], cargo, ger);
      await quem(uAdm, "aal1", perfilAdm);
      expect(await emitir(ent, [func.id], await novaChave(), null)).toMatchObject({ ok: false, erro: "sem_permissao" });
      expect(await q("select id from convite where pessoa_id = $1", [func.id])).toEqual([]);
      await equipe(quem);
      expect(await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST])).toEqual({ ok: true });
      await quem(uAdm, "aal1", perfilAdm);
      const e = await emitir(ent, [func.id], await novaChave(), null);
      expect(e).toMatchObject({ ok: true });
      expect((await dono("select criado_por_tipo from convite where id = $1", [e.convites[0]!.convite_id]))[0].criado_por_tipo).toBe("administracao");
      // A equipe já não emite na entidade ativa.
      await equipe(quem);
      expect(await emitir(ent, [func.id], await novaChave())).toMatchObject({ ok: false, erro: "sem_permissao" });
    });
  });

  it("ninguém convida a própria conta: nem a administração, nem a equipe", async () => {
    await cenario(async (quem) => {
      // Administração da HMTJ (ativa) tentando se convidar pelo próprio e-mail.
      await quem(U.marta, "aal1", ID.perfil.marta);
      const cargoHmtj = (await r("public.salvar_cargo(null, $1, null, 'Analista')", [HMTJ])).id as string;
      const marta = await pessoa(HMTJ, "Marta (ela mesma)", "marta@hmtj.liame.test", CPF[0], cargoHmtj, ID.area.HEAL_GEFIN, true);
      const e = await emitir(HMTJ, [marta.id], await novaChave(), null);
      expect(e).toMatchObject({ ok: false, erro: "itens_invalidos" });
      expect(e.invalidos).toEqual([{ pessoa_id: marta.id, nome: "Marta (ela mesma)", motivo: "autoconcessao" }]);
      // Equipe na implantação, pessoa com o e-mail da própria conta da equipe.
      const { ent, ger, cargo } = await funil(quem);
      const emailEquipe = (await dono("select email from auth.users where id = $1", [EQUIPE]))[0].email as string;
      const eu = await pessoa(ent, "Eu mesma", emailEquipe, CPF[1], cargo, ger);
      const e2 = await emitir(ent, [eu.id], await novaChave());
      expect(e2.invalidos?.[0]).toMatchObject({ motivo: "autoconcessao" });
      expect(await q("select id from convite where entidade_id = $1", [ent])).toEqual([]);
    });
  });
});

describe("auditoria do PR #11 · confirmação revalida quem solicitou (B2)", () => {
  it("administradora que pediu e foi desligada: o pedido cai na hora e não é confirmado depois", async () => {
    await cenario(async (quem) => {
      const { ent, cargo, uAdm, perfilAdm } = await comAdministradora(quem);
      await equipe(quem);
      await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST]);
      // A administradora pede outra administradora.
      const sucessora = await pessoa(ent, "Sucessora Fictícia", "sucessora@nova.liame.test", CPF[1], cargo, null, true);
      await quem(uAdm, "aal1", perfilAdm);
      const conv = (await emitir(ent, [sucessora.id], await novaChave(), null)).convites[0]!;
      const uSuc = await conta("sucessora@nova.liame.test");
      await quem(uSuc);
      expect(await r("public.aceitar_convite($1)", [conv.token])).toMatchObject({ ok: true, aguarda_confirmacao: true });
      // Quem pediu perde a administração (há outra administradora, então pode): o pedido é revogado
      // automaticamente, com motivo.
      const outra = await conta("outra.admin@nova.liame.test");
      await dono("insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'admin_entidade', 'Outra')", [outra, ent]);
      await dono("update perfil set ativo = false where id = $1", [perfilAdm]);
      expect((await dono("select situacao, motivo from convite where id = $1", [conv.convite_id]))[0]).toEqual({ situacao: "revogado", motivo: "emissor_sem_permissao" });
      await equipe(quem);
      await recusa("select public.confirmar_administrador($1, $2)", [conv.convite_id, JUST], "convite_nao_pendente");
      expect(await dono("select id from perfil where user_id = $1 and papel = 'admin_entidade' and ativo", [uSuc])).toEqual([]);
    });
  });

  it("mesmo sem o gatilho, a confirmação confere o solicitante, a autoconcessão e o desligamento depois do aceite", async () => {
    await cenario(async (quem) => {
      const { ent, cargo, uAdm, perfilAdm } = await comAdministradora(quem);
      await equipe(quem);
      await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST]);
      const sucessora = await pessoa(ent, "Sucessora Fictícia", "sucessora@nova.liame.test", CPF[1], cargo, null, true);
      await quem(uAdm, "aal1", perfilAdm);
      const conv = (await emitir(ent, [sucessora.id], await novaChave(), null)).convites[0]!;
      const uSuc = await conta("sucessora@nova.liame.test");
      await quem(uSuc);
      await r("public.aceitar_convite($1)", [conv.token]);
      // Desliga a solicitante por fora dos gatilhos: a própria confirmação precisa recusar.
      await dono("set local session_replication_role = replica; update perfil set ativo = false where id = '" + perfilAdm + "'; set local session_replication_role = origin");
      await equipe(quem);
      await recusa("select public.confirmar_administrador($1, $2)", [conv.convite_id, JUST], "confirmacao_invalida");
      // Solicitante de volta, mas a pessoa foi desligada depois do aceite: recusa também.
      await dono("set local session_replication_role = replica; update perfil set ativo = true where id = '" + perfilAdm + "'; set local session_replication_role = origin");
      await dono("insert into privado.desligamento (entidade_id, pessoa_id, user_id, total, motivo) values ($1, $2, $3, true, 'teste')", [ent, sucessora.id, uSuc]);
      await recusa("select public.confirmar_administrador($1, $2)", [conv.convite_id, JUST], "confirmacao_invalida");
    });
  });
});

describe("auditoria do PR #11 · retirada de acesso e convites antigos (B3)", () => {
  it("desligar a pessoa revoga o convite pendente e o pedido de administração; o link não vale", async () => {
    await cenario(async (quem) => {
      const { ent, ger, dir, cargo } = await funil(quem);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      const d = await pessoa(ent, "Diretora Fictícia", "dir@nova.liame.test", CPF[1], cargo, dir, true);
      const e = await emitir(ent, [a.id, d.id], await novaChave());
      const t = new Map(e.convites.map((x) => [x.pessoa_id, x]));
      const uD = await conta("dir@nova.liame.test");
      await quem(uD);
      await r("public.aceitar_convite($1)", [t.get(d.id)!.token]);
      await dono("update pessoa set situacao = 'desligada' where id = any ($1::uuid[])", [[a.id, d.id]]);
      expect(await dono("select situacao, motivo from convite where entidade_id = $1 order by nome", [ent])).toEqual([
        { situacao: "revogado", motivo: "desligamento" },
        { situacao: "revogado", motivo: "desligamento" },
      ]);
      const uA = await conta("ana@nova.liame.test");
      await quem(uA);
      expect(await r("public.aceitar_convite($1)", [t.get(a.id)!.token])).toMatchObject({ ok: false });
      expect(await dono("select id from perfil where user_id = $1", [uA])).toEqual([]);
      expect((await dono("select count(*)::int as n from registro_administrativo where operacao = 'convite.revogar_automatico' and entidade_id = $1", [ent]))[0].n).toBe(2);
    });
  });

  it("autorização retirada depois da emissão não volta pelo convite antigo (nem reativa o perfil)", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger, dir, cargo } = await funil(quem);
      // Conta que já tinha perfil na GEFIN e na DIR; recebe convite para a GEFIN.
      const u = await conta("ana@nova.liame.test");
      const [pGer] = await dono(
        "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Ana') returning id",
        [u, ent, un, ger],
      );
      await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'diretor', $3, $4, 'Ana')", [u, ent, un, dir]);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      await equipe(quem);
      const t = (await emitir(ent, [a.id], await novaChave())).convites[0]!.token!;
      // Depois da emissão, a GEFIN é retirada dela (a DIR continua: não é desligamento total).
      await dono("update perfil set ativo = false where id = $1", [pGer.id]);
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [t])).toMatchObject({ ok: false });
      expect((await dono("select ativo from perfil where id = $1", [pGer.id]))[0].ativo).toBe(false);
      expect((await dono("select motivo from convite where pessoa_id = $1", [a.id]))[0].motivo).toBe("sem_vinculo_valido");
    });
  });

  it("conta desligada da entidade depois da emissão: o aceite recusa", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger, cargo } = await funil(quem);
      const u = await conta("ana@nova.liame.test");
      const [p] = await dono(
        "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Ana') returning id",
        [u, ent, un, ger],
      );
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      const t = (await emitir(ent, [a.id], await novaChave())).convites[0]!.token!;
      await dono("update perfil set ativo = false where id = $1", [p.id]);
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [t])).toMatchObject({ ok: false });
      expect((await dono("select motivo from convite where pessoa_id = $1", [a.id]))[0].motivo).toBe("desligamento");
    });
  });

  it("caixa desativada: convite só dela é revogado; com administração, o vínculo sai e não volta ao reativar", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger, cargo } = await funil(quem);
      const so = await pessoa(ent, "Só Caixa", "so@nova.liame.test", CPF[0], cargo, ger);
      const adm = await pessoa(ent, "Admin com Caixa", "admcx@nova.liame.test", CPF[1], cargo, ger, true);
      const e = await emitir(ent, [so.id, adm.id], await novaChave());
      const t = new Map(e.convites.map((x) => [x.pessoa_id, x]));
      await r("public.desativar_caixa($1, null)", [ger]);
      expect((await dono("select situacao, motivo from convite where pessoa_id = $1", [so.id]))[0]).toEqual({ situacao: "revogado", motivo: "area_desativada" });
      expect((await dono("select situacao from convite where pessoa_id = $1", [adm.id]))[0].situacao).toBe("pendente");
      expect((await um("select situacao from pessoa where id = $1", [so.id])).situacao).toBe("a_convidar");
      await dono("update area set ativa = true where id = $1", [ger]);
      const u = await conta("admcx@nova.liame.test");
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [t.get(adm.id)!.token])).toMatchObject({ ok: true, perfis: 0, nao_criados: 1, aguarda_confirmacao: true });
      expect(await dono("select id from perfil where user_id = $1", [u])).toEqual([]);
      // Unidade desativada também retira o vínculo.
      await equipe(quem);
      const outra = await pessoa(ent, "Outra Fictícia", "outra@nova.liame.test", CPF[2], cargo, ger);
      await emitir(ent, [outra.id], await novaChave());
      await dono("update unidade set ativa = false where id = $1", [un]);
      expect((await dono("select motivo from convite where pessoa_id = $1", [outra.id]))[0].motivo).toBe("unidade_desativada");
    });
  });
});

describe("auditoria do PR #11 · I4, I5, I6", () => {
  it("I6: pessoa convidada que fica incompleta volta a rascunho e o link deixa de valer", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const a = await pessoa(ent, "Ana Fictícia", "ana@nova.liame.test", CPF[0], cargo, ger);
      const t = (await emitir(ent, [a.id], await novaChave())).convites[0]!.token!;
      const ed = await r("public.salvar_pessoa($1, $2, 'Ana Fictícia', 'ana@nova.liame.test', null, null, $3, false)", [a.id, ent, ger]);
      expect(ed).toMatchObject({ ok: true, situacao: "rascunho" });
      expect((await dono("select situacao, motivo from convite where pessoa_id = $1", [a.id]))[0]).toEqual({ situacao: "revogado", motivo: "cadastro_incompleto" });
      const u = await conta("ana@nova.liame.test");
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [t])).toMatchObject({ ok: false });
      // Mudança que não mexe em acesso nem completude (nome): o convite continua.
      await equipe(quem);
      await r("public.salvar_pessoa($1, $2, 'Ana Fictícia', 'ana@nova.liame.test', null, $3, $4, false)", [a.id, ent, cargo, ger]);
      await emitir(ent, [a.id], await novaChave());
      expect(await r("public.salvar_pessoa($1, $2, 'Ana Fictícia da Silva', 'ana@nova.liame.test', null, $3, $4, false)", [a.id, ent, cargo, ger]))
        .toMatchObject({ situacao: "convidada" });
    });
  });

  it("I5: pedido de administração vencido é renovado sem mexer na conta nem na lotação", async () => {
    await cenario(async (quem) => {
      const { ent, dir, cargo } = await funil(quem);
      const d = await pessoa(ent, "Diretora Fictícia", "dir@nova.liame.test", CPF[0], cargo, dir, true);
      const c1 = (await emitir(ent, [d.id], await novaChave())).convites[0]!;
      const u = await conta("dir@nova.liame.test");
      await quem(u);
      await r("public.aceitar_convite($1)", [c1.token]);
      await equipe(quem);
      // Dentro do prazo, não se emite outro: confirma-se.
      expect((await emitir(ent, [d.id], await novaChave())).invalidos?.[0]).toMatchObject({ motivo: "aguarda_confirmacao" });
      await dono("update convite set aceito_em = now() - interval '8 days' where id = $1", [c1.convite_id]);
      await recusa("select public.confirmar_administrador($1, $2)", [c1.convite_id, JUST], "convite_nao_pendente");
      expect((await um("select situacao from pessoa where id = $1", [d.id])).situacao).toBe("ativa");
      const e2 = await emitir(ent, [d.id], await novaChave());
      expect(e2).toMatchObject({ ok: true });
      const c2 = e2.convites[0]!;
      expect((await dono("select papel::text from convite_vinculo where convite_id = $1", [c2.convite_id])).map((x) => x.papel)).toEqual(["admin_entidade"]);
      expect((await dono("select situacao, motivo from convite where id = $1", [c1.convite_id]))[0]).toEqual({ situacao: "substituido", motivo: "vencido" });
      await quem(u);
      expect(await r("public.aceitar_convite($1)", [c2.token])).toMatchObject({ ok: true, perfis: 0, aguarda_confirmacao: true });
      await equipe(quem);
      expect(await r("public.confirmar_administrador($1, $2)", [c2.convite_id, JUST])).toEqual({ ok: true });
      expect((await dono("select papel::text from perfil where user_id = $1 and ativo order by papel", [u])).map((x) => x.papel)).toEqual(["admin_entidade", "diretor"]);
    });
  });

  it("I4: entidade antiga reconhece a Diretoria Executiva só quando há uma candidata segura", async () => {
    await cenario(async (quem) => {
      const { ent, dex } = await funil(quem);
      await dono("update area set e_diretoria_executiva = false where id = $1", [dex]); // como antes da 2.5b1
      expect((await dono("select privado.reconhecer_dex($1) as r", [ent]))[0].r).toBe("marcada");
      expect((await dono("select e_diretoria_executiva from area where id = $1", [dex]))[0].e_diretoria_executiva).toBe(true);
      expect((await dono("select privado.reconhecer_dex($1) as r", [ent]))[0].r).toBe("ja_tinha");
      await dono("update area set e_diretoria_executiva = false where id = $1", [dex]);
      await dono("insert into area (entidade_id, sigla, nome) values ($1, 'OUV', 'Ouvidoria')", [ent]);
      expect((await dono("select privado.reconhecer_dex($1) as r", [ent]))[0].r).toBe("ambigua");
      expect(await dono("select id from area where entidade_id = $1 and e_diretoria_executiva", [ent])).toEqual([]);
      // A HMTJ do seed já tem a DIREX reconhecida.
      expect((await dono("select privado.reconhecer_dex($1) as r", [HMTJ]))[0].r).toBe("ja_tinha");
    });
  });
});

// ------------------------------------------------------------------------------------------------
// 2ª auditoria do PR #11 (Codex): B1 (pedido de administração depois de editar o cadastro) e
// I2 (desligamento retira os perfis da pessoa na entidade).

describe("2ª auditoria do PR #11 · pedido de administração e cadastro alterado (B1)", () => {
  it("só administração: tirar a indicação ou corrigir o e-mail antes da confirmação derruba o pedido", async () => {
    await cenario(async (quem) => {
      const { ent, cargo } = await funil(quem);
      const a = await pessoa(ent, "Admin Fictícia", "admin@nova.liame.test", CPF[0], cargo, null, true);
      const b = await pessoa(ent, "Outra Admin", "outra@nova.liame.test", CPF[1], cargo, null, true);
      const e = await emitir(ent, [a.id, b.id], await novaChave());
      const t = new Map(e.convites.map((x) => [x.pessoa_id, x]));
      const uA = await conta("admin@nova.liame.test");
      await quem(uA);
      await r("public.aceitar_convite($1)", [t.get(a.id)!.token]);
      const uB = await conta("outra@nova.liame.test");
      await quem(uB);
      await r("public.aceitar_convite($1)", [t.get(b.id)!.token]);
      await equipe(quem);
      // A: deixa de ser indicada como administradora (sem lotação: fica rascunho).
      expect(await r("public.salvar_pessoa($1, $2, 'Admin Fictícia', 'admin@nova.liame.test', null, $3, null, false)", [a.id, ent, cargo]))
        .toMatchObject({ ok: true, situacao: "rascunho" });
      // B: e-mail corrigido.
      expect(await r("public.salvar_pessoa($1, $2, 'Outra Admin', 'outra.correta@nova.liame.test', null, $3, null, true)", [b.id, ent, cargo]))
        .toMatchObject({ ok: true, situacao: "a_convidar" });
      expect(await dono("select nome, situacao, motivo from convite where entidade_id = $1 order by nome", [ent])).toEqual([
        { nome: "Admin Fictícia", situacao: "revogado", motivo: "cadastro_incompleto" },
        { nome: "Outra Admin", situacao: "revogado", motivo: "dados_alterados" },
      ]);
      for (const p of [a.id, b.id]) {
        await recusa("select public.confirmar_administrador($1, $2)", [t.get(p)!.convite_id, JUST], "convite_nao_pendente");
      }
      expect(await dono("select id from perfil where user_id = any ($1::uuid[])", [[uA, uB]])).toEqual([]);
      expect((await dono("select count(*)::int as n from registro_administrativo where operacao = 'convite.revogar_automatico' and entidade_id = $1", [ent]))[0].n).toBe(2);
    });
  });

  it("com lotação: o cadastro de quem já entrou não muda por aqui; cancelar o pedido derruba só a administração", async () => {
    await cenario(async (quem) => {
      const { ent, dir, cargo } = await funil(quem);
      const d = await pessoa(ent, "Diretora Fictícia", "dir@nova.liame.test", CPF[0], cargo, dir, true);
      const c = (await emitir(ent, [d.id], await novaChave())).convites[0]!;
      const u = await conta("dir@nova.liame.test");
      await quem(u);
      await r("public.aceitar_convite($1)", [c.token]);
      await equipe(quem);
      await recusa("select public.salvar_pessoa($1, $2, 'Diretora Fictícia', 'dir@nova.liame.test', null, $3, $4, false)", [d.id, ent, cargo, dir], "pessoa_ativa");
      expect(await r("public.revogar_convite($1)", [c.convite_id])).toEqual({ ok: true });
      await recusa("select public.confirmar_administrador($1, $2)", [c.convite_id, JUST], "convite_nao_pendente");
      expect((await dono("select papel::text, ativo from perfil where user_id = $1", [u]))).toEqual([{ papel: "diretor", ativo: true }]);
    });
  });

  it("mesmo alterado por fora da função, a confirmação confere o cadastro atual", async () => {
    await cenario(async (quem) => {
      const { ent, cargo } = await funil(quem);
      const a = await pessoa(ent, "Admin Fictícia", "admin@nova.liame.test", CPF[0], cargo, null, true);
      const c = (await emitir(ent, [a.id], await novaChave())).convites[0]!;
      const u = await conta("admin@nova.liame.test");
      await quem(u);
      await r("public.aceitar_convite($1)", [c.token]);
      await dono("update pessoa set administrador = false where id = $1", [a.id]);
      await equipe(quem);
      await recusa("select public.confirmar_administrador($1, $2)", [c.convite_id, JUST], "confirmacao_invalida");
      await dono("update pessoa set administrador = true, email = 'trocado@nova.liame.test' where id = $1", [a.id]);
      await recusa("select public.confirmar_administrador($1, $2)", [c.convite_id, JUST], "confirmacao_invalida");
      await dono("update pessoa set email = 'admin@nova.liame.test' where id = $1", [a.id]);
      expect(await r("public.confirmar_administrador($1, $2)", [c.convite_id, JUST])).toEqual({ ok: true });
    });
  });
});

describe("2ª auditoria do PR #11 · desligamento retira os perfis (I2)", () => {
  it("lotação criada no aceite sai junto; a sessão da pessoa perde o acesso; outras entidades não mudam", async () => {
    await cenario(async (quem) => {
      const { ent, ger, dir, cargo, uAdm, perfilAdm } = await comAdministradora(quem);
      await equipe(quem);
      await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST]);
      await quem(uAdm, "aal1", perfilAdm);
      const f = await pessoa(ent, "Func Fictício", "func@nova.liame.test", CPF[1], cargo, ger);
      const d = await pessoa(ent, "Diretor Fictício", "dir@nova.liame.test", CPF[2], cargo, dir, true);
      const e = await emitir(ent, [f.id, d.id], await novaChave(), null);
      const t = new Map(e.convites.map((x) => [x.pessoa_id, x]));
      const uF = await conta("func@nova.liame.test");
      // Func também trabalha na HMTJ: esse perfil não pode mudar.
      await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Func')", [
        uF, HMTJ, (await dono("select unidade_id from area where id = $1", [ID.area.HEAL_GEFIN]))[0].unidade_id, ID.area.HEAL_GEFIN,
      ]);
      await quem(uF);
      await r("public.aceitar_convite($1)", [t.get(f.id)!.token]);
      const uD = await conta("dir@nova.liame.test");
      await quem(uD);
      expect(await r("public.aceitar_convite($1)", [t.get(d.id)!.token])).toMatchObject({ perfis: 1, aguarda_confirmacao: true });
      // Antes: as duas sessões enxergam a entidade.
      await quem(uF);
      expect((await q("select id from area where entidade_id = $1", [ent])).length).toBeGreaterThan(0);
      await dono("update pessoa set situacao = 'desligada' where id = any ($1::uuid[])", [[f.id, d.id]]);
      // Depois: perfis da entidade desativados, pedido de administração revogado, acesso perdido.
      expect(await dono("select papel::text, ativo from perfil where user_id = any ($1::uuid[]) and entidade_id = $2 order by papel", [[uF, uD], ent]))
        .toEqual([{ papel: "diretor", ativo: false }, { papel: "area", ativo: false }].sort((x, y) => x.papel.localeCompare(y.papel)));
      expect((await dono("select situacao, motivo from convite where id = $1", [t.get(d.id)!.convite_id]))[0]).toEqual({ situacao: "revogado", motivo: "desligamento" });
      await quem(uF);
      expect(await q("select id from area where entidade_id = $1", [ent])).toEqual([]);
      expect((await dono("select ativo from perfil where user_id = $1 and entidade_id = $2", [uF, HMTJ]))[0].ativo).toBe(true);
      await quem(uD);
      expect(await q("select id from area where entidade_id = $1", [ent])).toEqual([]);
    });
  });

  it("a proteção do último administrador continua: desligar a única administradora é recusado", async () => {
    await cenario(async (quem) => {
      const { ent, adm } = await comAdministradora(quem);
      await equipe(quem);
      await r("public.mudar_situacao_entidade($1, 'ativa', $2)", [ent, JUST]);
      await expect(dono("update pessoa set situacao = 'desligada' where id = $1", [adm.id])).rejects.toMatchObject({ hint: "ultimo_administrador" });
      expect((await dono("select situacao from pessoa where id = $1", [adm.id]))[0].situacao).toBe("ativa");
    });
  });
});

describe("2ª auditoria do PR #11 · envio grande é um lote só, atômico (I4)", () => {
  /** n pessoas prontas (CPF fictício só como resumo; não passa pela cifra para o teste ser rápido). */
  async function muitas(ent: string, cargo: string, area: string, n: number) {
    const linhas = await dono(
      `insert into pessoa (entidade_id, nome, email, cpf_cifrado, cpf_hmac, cpf_mascarado, chave_versao, cargo_id, area_id, situacao)
       select $1, 'Pessoa fictícia ' || i, 'p' || i || '@nova.liame.test', '\\x00'::bytea, extensions.digest('cpf-ficticio-' || i, 'sha256'),
              '***.***.***-' || lpad((i % 100)::text, 2, '0'), 1, $2, $3, 'a_convidar'
       from generate_series(1, $4) i returning id`,
      [ent, cargo, area, n],
    );
    return linhas.map((x) => x.id as string);
  }

  for (const n of [501, 1200]) {
    it(`${n} pessoas: todos os convites num lote só, com os links na mesma resposta`, async () => {
      await cenario(async (quem) => {
        const { ent, ger, cargo } = await funil(quem);
        const ids = await muitas(ent, cargo, ger, n);
        const e = await emitir(ent, ids, await novaChave());
        expect(e).toMatchObject({ ok: true, repetido: false });
        expect(e.convites).toHaveLength(n);
        expect(e.convites.every((x) => typeof x.token === "string")).toBe(true);
        expect((await um("select count(*)::int as n from lote_convite where entidade_id = $1", [ent])).n).toBe(1);
      });
    });
  }

  it("1.200 pessoas com uma inválida no fim: nenhum convite é emitido", async () => {
    await cenario(async (quem) => {
      const { ent, ger, cargo } = await funil(quem);
      const ids = await muitas(ent, cargo, ger, 1199);
      const rasc = await pessoa(ent, "Zé Rascunho", null, null, cargo, ger);
      const e = await emitir(ent, [...ids, rasc.id], await novaChave());
      expect(e).toMatchObject({ ok: false, erro: "itens_invalidos" });
      expect(e.invalidos).toEqual([{ pessoa_id: rasc.id, nome: "Zé Rascunho", motivo: "cadastro_incompleto" }]);
      expect((await um("select count(*)::int as n from convite where entidade_id = $1", [ent])).n).toBe(0);
      expect((await um("select count(*)::int as n from lote_convite where entidade_id = $1", [ent])).n).toBe(0);
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Ajustes da homologação 1: criar entidade com CNPJ e sem justificativa; cargo do Corporativo.

describe("ajustes da homologação · criar entidade", () => {
  it("sem justificativa, com CNPJ opcional (formatado ou não); CNPJ inválido é recusado", async () => {
    await cenario(async (quem) => {
      await equipe(quem);
      const a = (await r("public.criar_entidade('SEMCNPJ', 'Sem CNPJ (fictícia)', null)")).id as string;
      const b = (await r("public.criar_entidade('COMCNPJ', 'Com CNPJ (fictícia)', '11.222.333/0001-81')")).id as string;
      expect(await dono("select sigla, cnpj, situacao from entidade where id = any ($1::uuid[]) order by sigla", [[a, b]])).toEqual([
        { sigla: "COMCNPJ", cnpj: "11222333000181", situacao: "implantacao" },
        { sigla: "SEMCNPJ", cnpj: null, situacao: "implantacao" },
      ]);
      expect((await dono("select count(*)::int as n from area where entidade_id = $1 and e_diretoria_executiva", [b]))[0].n).toBe(1);
      await recusa("select public.criar_entidade('RUIM', 'CNPJ ruim', '11.222.333/0001-00')", [], "cnpj_invalido");
      const reg = await dono("select depois->>'cnpj' as cnpj, justificativa from registro_administrativo where alvo_id = $1 and operacao = 'entidade.incluir' order by id limit 1", [b]);
      expect(reg[0]).toMatchObject({ cnpj: "11222333000181", justificativa: null });
    });
  });
});

describe("ajustes da homologação · cargo do Corporativo e vários escopos", () => {
  it("marcar todos cria um cargo para a entidade toda; marcar alguns cria um por escopo", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await funil(quem);
      const un2 = (await r("public.criar_unidade($1, 'UPX', 'UPA fictícia')", [ent])).id as string;
      expect(await r("public.criar_cargo($1, 'Assessor(a)', true, true, $2::uuid[])", [ent, [un, un2]])).toMatchObject({ ok: true, criados: 1 });
      expect(await r("public.criar_cargo($1, 'Secretário(a)', false, true, $2::uuid[])", [ent, [un2]])).toMatchObject({ ok: true, criados: 2 });
      expect(await dono(
        "select nome, unidade_id, corporativo from cargo where entidade_id = $1 and nome in ('Assessor(a)', 'Secretário(a)') order by nome, corporativo desc",
        [ent],
      )).toEqual([
        { nome: "Assessor(a)", unidade_id: null, corporativo: false },
        { nome: "Secretário(a)", unidade_id: null, corporativo: true },
        { nome: "Secretário(a)", unidade_id: un2, corporativo: false },
      ]);
      // Repetir não duplica.
      expect((await r("public.criar_cargo($1, 'secretário(a)', false, true, $2::uuid[])", [ent, [un2]])).ok).toBe(true);
      expect((await dono("select count(*)::int as n from cargo where entidade_id = $1 and lower(nome) = 'secretário(a)'", [ent]))[0].n).toBe(2);
      await recusa("select public.criar_cargo($1, 'Sem escopo', false, false, '{}')", [ent], "cargo_sem_escopo");
      await recusa("select public.criar_cargo($1, 'Unidade alheia', false, false, $2::uuid[])", [ent, ["20000000-0000-4000-8000-000000000001"]], "unidade_invalida");
      const reg = await dono("select depois->>'corporativo' as corporativo from registro_administrativo where alvo_tabela = 'cargo' and depois->>'nome' = 'Secretário(a)' and depois->>'unidade_id' is null");
      expect(reg[0]?.corporativo).toBe("true");
    });
  });

  it("cargo do Corporativo serve para caixa do Corporativo e para quem é só administração, não para caixa de unidade", async () => {
    await cenario(async (quem) => {
      const { ent, dex, ger } = await funil(quem);
      await r("public.criar_cargo($1, 'Assessor(a)', false, true, '{}')", [ent]);
      const corp = (await dono("select id from cargo where entidade_id = $1 and corporativo", [ent]))[0].id as string;
      expect((await pessoa(ent, "Assessora Fictícia", "assessora@nova.liame.test", CPF[0], corp, dex)).ok).toBe(true);
      expect((await pessoa(ent, "Admin Fictícia", "admin@nova.liame.test", CPF[1], corp, null, true)).ok).toBe(true);
      await recusa("select public.salvar_pessoa(null, $1, 'Na gerência', null, null, $2, $3, false)", [ent, corp, ger], "cargo_invalido");
    });
  });

  it("quem não configura a entidade não cria cargo", async () => {
    await cenario(async (quem) => {
      const { ent } = await funil(quem);
      await quem(U.marta, "aal2", ID.perfil.marta);
      expect(await r("public.criar_cargo($1, 'Intruso', true, false, '{}')", [ent])).toMatchObject({ ok: false, erro: "sem_permissao" });
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Auditoria do PR #12: I1 (tema desativado não trava a caixa), S3/S4 (cargos).

describe("auditoria do PR #12 · tema desativado não trava a manutenção das caixas (I1)", () => {
  async function comTemaConfigurado(quem: Quem) {
    const base = await funil(quem);
    const tema = (await r("public.salvar_especialidade(null, 'TDX', 'Tema desativável', null, true)")).id as string;
    const outra = (await um(
      "insert into area (entidade_id, unidade_id, sigla, nome, ligada_a_id) values ($1, $2, 'GEPES', 'Gerência de pessoas', $3) returning id",
      [base.ent, base.un, base.dir],
    )).id as string;
    expect(await r("public.definir_tema($1, $2, $3, $4, '{}')", [base.ent, base.un, tema, base.ger])).toEqual({ ok: true });
    return { ...base, tema, outra };
  }

  it("tema desativado: a caixa que o recebia é desativada sem substituta; o destino antigo fica guardado", async () => {
    await cenario(async (quem) => {
      const { ger, tema } = await comTemaConfigurado(quem);
      await r("public.salvar_especialidade($1, null, 'Tema desativável', null, false)", [tema]);
      expect(await r("public.desativar_caixa($1, null)", [ger])).toEqual({ ok: true });
      expect((await dono("select ativa from area where id = $1", [ger]))[0].ativa).toBe(false);
      expect(await dono("select area_id from tema_destino where especialidade_id = $1", [tema])).toEqual([{ area_id: ger }]);
    });
  });

  it("tema desativado com substituta: o destino passa para a substituta", async () => {
    await cenario(async (quem) => {
      const { ger, outra, tema } = await comTemaConfigurado(quem);
      await r("public.salvar_especialidade($1, null, 'Tema desativável', null, false)", [tema]);
      expect(await r("public.desativar_caixa($1, $2)", [ger, outra])).toEqual({ ok: true });
      expect(await dono("select area_id from tema_destino where especialidade_id = $1", [tema])).toEqual([{ area_id: outra }]);
    });
  });

  it("tema ativo continua pedindo substituta; tema desativado não volta a ser configurado", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger, outra, tema } = await comTemaConfigurado(quem);
      await recusa("select public.desativar_caixa($1, null)", [ger], "area_recebe_tema");
      await r("public.salvar_especialidade($1, null, 'Tema desativável', null, false)", [tema]);
      const un2 = (await r("public.criar_unidade($1, 'UPX', 'UPA fictícia')", [ent])).id as string;
      const dir2 = (await dono("select id from area where unidade_id = $1 and e_diretoria", [un2]))[0].id as string;
      await recusa("select public.definir_tema($1, $2, $3, $4, '{}')", [ent, un2, tema, dir2], "especialidade_invalida");
      expect(un).toBeTruthy();
      expect(outra).toBeTruthy();
    });
  });

  it("uso de cada tema: a equipe vê quantas entidades o usam; quem não é da equipe não vê", async () => {
    await cenario(async (quem) => {
      const { tema } = await comTemaConfigurado(quem);
      expect(await q("select entidades from public.uso_dos_temas() where especialidade_id = $1", [tema])).toEqual([{ entidades: 1 }]);
      await quem(U.marta, "aal2", ID.perfil.marta);
      expect(await q("select * from public.uso_dos_temas()")).toEqual([]);
    });
  });
});

describe("auditoria do PR #12 · cargos: resultado real, atomicidade e troca de caixa (S3, S4)", () => {
  it("a resposta diz o que foi criado, reativado ou já existia", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await funil(quem);
      const un2 = (await r("public.criar_unidade($1, 'UPX', 'UPA fictícia')", [ent])).id as string;
      const a = await r("public.criar_cargo($1, 'Assessor(a)', false, true, $2::uuid[])", [ent, [un, un2]]);
      expect(a).toMatchObject({ ok: true, criados: 3, reativados: 0, existentes: 0 });
      expect((a.ids as string[]).length).toBe(3);
      await dono("update cargo set ativo = false where entidade_id = $1 and unidade_id = $2 and nome = 'Assessor(a)'", [ent, un2]);
      expect(await r("public.criar_cargo($1, 'Assessor(a)', false, true, $2::uuid[])", [ent, [un, un2]])).toMatchObject({
        criados: 0,
        reativados: 1,
        existentes: 2,
      });
      expect((await dono("select bool_and(ativo) as ok, count(*)::int as n from cargo where entidade_id = $1 and nome = 'Assessor(a)'", [ent]))[0]).toEqual({ ok: true, n: 3 });
    });
  });

  it("unidades válidas com uma inválida: nada é gravado", async () => {
    await cenario(async (quem) => {
      const { ent, un } = await funil(quem);
      await recusa(
        "select public.criar_cargo($1, 'Parcial', false, true, $2::uuid[])",
        [ent, [un, "20000000-0000-4000-8000-000000000001"]],
        "unidade_invalida",
      );
      expect(await dono("select id from cargo where entidade_id = $1 and nome = 'Parcial'", [ent])).toEqual([]);
    });
  });

  it("pessoa com cargo do Corporativo não vai para caixa de unidade sem trocar o cargo", async () => {
    await cenario(async (quem) => {
      const { ent, dex, ger, cargo } = await funil(quem);
      await r("public.criar_cargo($1, 'Assessor(a)', false, true, '{}')", [ent]);
      const corp = (await dono("select id from cargo where entidade_id = $1 and corporativo", [ent]))[0].id as string;
      const p = await pessoa(ent, "Assessora Fictícia", "assessora@nova.liame.test", CPF[0], corp, dex);
      await recusa("select public.salvar_pessoa($1, $2, 'Assessora Fictícia', 'assessora@nova.liame.test', null, $3, $4, false)", [p.id, ent, corp, ger], "cargo_invalido");
      expect(await r("public.salvar_pessoa($1, $2, 'Assessora Fictícia', 'assessora@nova.liame.test', null, $3, $4, false)", [p.id, ent, cargo, ger])).toMatchObject({ ok: true });
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Reauditoria do PR #12: código automático do tema (I1, S2), uso dos temas (I2).

// O seed já tem RH (Gestão de Pessoas): o próprio teste mostra o pulo para o próximo livre.
describe("reauditoria do PR #12 · código do tema escolhido pelo banco", () => {
  it("código em branco: grava o primeiro livre da lista; escrito à mão vale como escrito", async () => {
    await cenario(async (quem) => {
      await equipe(quem);
      const a = await r("public.criar_tema('Recursos Humanos', null, null, $1::text[])", [["RHU", "REC", "RECU"]]);
      expect(a).toMatchObject({ ok: true, codigo: "RHU" });
      expect(await r("public.criar_tema('Rotinas Hospitalares', null, null, $1::text[])", [["RH", "ROT"]])).toMatchObject({ codigo: "ROT" });
      expect(await r("public.criar_tema('Regulação Hospitalar', null, '', $1::text[])", [["RHU", "REG", "REGU"]])).toMatchObject({ codigo: "REG" });
      expect(await r("public.criar_tema('Rede Hospitalar', null, 'rdh', '{}')")).toMatchObject({ codigo: "RDH" });
      await expect(tenta("select public.criar_tema('Outro', null, 'RHU', '{}')", [])).rejects.toMatchObject({ code: "23505", message: expect.stringContaining("especialidade_codigo_key") });
      await expect(tenta("select public.criar_tema('Recursos Humanos', null, null, $1::text[])", [["RHX"]])).rejects.toMatchObject({ code: "23505", message: expect.stringContaining("especialidade_nome_key") });
      await recusa("select public.criar_tema('Sem lista', null, null, $1::text[])", [["RHU", "x1"]], "tema_sem_codigo");
      expect((await dono("select operacao from registro_administrativo where alvo_id = $1", [a.id]))[0]).toBeTruthy();
    });
  });

  it("quem não é da equipe não cria tema", async () => {
    await cenario(async (quem) => {
      await quem(U.marta, "aal2", ID.perfil.marta);
      expect(await r("public.criar_tema('Tema', null, null, $1::text[])", [["TM"]])).toEqual({ ok: false, erro: "sem_permissao" });
    });
  });

  it("aprovar pedido com código em branco: o banco escolhe o código livre", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const p = (await um("select public.pedir_especialidade($1, 'Residência Médica', 'Temos uma área só para residência.') as r", [HMTJ])).r;
      await equipe(quem);
      await r("public.criar_tema('Rede Materna', null, 'RM', '{}')");
      const ap = await r("public.responder_pedido_especialidade($1, true, null, null, $2::text[])", [(p as { id: string }).id, ["RM", "RES"]]);
      expect(ap).toMatchObject({ ok: true, codigo: "RES" });
      expect((await um("select codigo, nome from especialidade where id = $1", [ap.especialidade_id]))).toEqual({ codigo: "RES", nome: "Residência Médica" });
    });
  });
});

describe("reauditoria do PR #12 · uso dos temas conta quem recebe, acompanha ou descreve", () => {
  it("tema só acompanhado aparece como usado", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger } = await funil(quem);
      const t = (await r("public.criar_tema('Só acompanhado', null, 'SAC', '{}')")).id as string;
      expect(await q("select * from public.uso_dos_temas() where especialidade_id = $1", [t])).toEqual([]);
      expect(await r("public.definir_tema($1, $2, $3, null, $4::uuid[])", [ent, un, t, [ger]])).toEqual({ ok: true });
      expect(await q("select entidades from public.uso_dos_temas() where especialidade_id = $1", [t])).toEqual([{ entidades: 1 }]);
      expect(await r("public.definir_tema($1, $2, $3, $4, $5::uuid[])", [ent, un, t, ger, [ger]])).toEqual({ ok: true });
      expect(await q("select entidades from public.uso_dos_temas() where especialidade_id = $1", [t])).toEqual([{ entidades: 1 }]);
    });
  });
});

describe("reauditoria 2 do PR #12 · uso dos temas com mais de 1.000 temas", () => {
  it("1.105 temas usados: a consulta paginada por especialidade_id traz todos, inclusive os últimos", async () => {
    await cenario(async (quem) => {
      const { ent, un, ger } = await funil(quem);
      await dono(
        `with t as (
           insert into especialidade (codigo, nome)
           select 'Z' || chr(65 + (g / 676) % 26) || chr(65 + (g / 26) % 26) || chr(65 + g % 26), 'Tema em massa ' || g
           from generate_series(0, 1104) g
           returning id
         )
         insert into tema_acompanhamento (entidade_id, unidade_id, especialidade_id, area_id)
         select $1, $2, t.id, $3 from t`,
        [ent, un, ger],
      );
      const p1 = await q("select * from public.uso_dos_temas() order by especialidade_id limit 1000");
      const p2 = await q("select * from public.uso_dos_temas() order by especialidade_id offset 1000 limit 1000");
      const massa = (await dono("select id from especialidade where nome like 'Tema em massa %' order by id")).map((x) => x.id);
      const vistos = new Set([...p1, ...p2].map((x) => x.especialidade_id));
      expect(massa.length).toBe(1105);
      expect(p1.length).toBe(1000);
      expect(massa.every((x) => vistos.has(x))).toBe(true);
      expect(vistos.has(massa[massa.length - 1])).toBe(true);
    });
  });
});
