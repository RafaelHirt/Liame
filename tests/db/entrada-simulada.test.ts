import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Caixa de entrada simulada (docs/PLANO-entrada-simulada.md v2): configuração desligada por padrão,
// quem confere (protocolo central e administração), imutabilidade, registro de acesso, iniciar
// processo a partir da mensagem e concorrência entre iniciar e "não é processo". Dados fictícios.

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

const U = ID.usuario;
const PF = ID.perfil;
const A = ID.area;
const HMTJ = ID.entidade.HMTJ;
const HEAL = ID.unidade.HEAL;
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
async function dono(sql: string, params: unknown[] = []) {
  await c.query("reset role");
  const r = await c.query(sql, params);
  await c.query("set local role authenticated");
  return r.rows;
}

const INSERIR = `insert into mensagem_entrada (entidade_id, orgao_id, remetente_nome, remetente_email, assunto, numero_documento, texto, recebida_em, criado_por)
  values ($1, $2, 'Remetente Fictício', 'remetente@orgao.liame.test', 'Ofício fictício de teste', 'Ofício nº 9/2026',
          'Texto fictício do ofício recebido pela entrada simulada.', now() - make_interval(days => $3), $4) returning id`;
const mensagem = async (dias = 0, entidade: string = HMTJ, orgao: string = ID.orgao.SUPLAN) =>
  (await dono(INSERIR, [entidade, orgao, dias, U.marta]))[0].id as string;
const SIMULAR = "select public.simular_mensagem($1, $2, $3, 'Remetente Fictício', 'remetente@orgao.liame.test', 'Assunto fictício', null, 'Texto fictício do ofício simulado.') as id";
const AUTUAR_MSG = `select public.autuar_mensagem($1, $2, $3, $4, 'Solicitação de informações', 'Assunto da mensagem', null,
  'Ofício nº 9/2026', 'corridos', 10, null, $5::uuid[], null) as id`;
const situacao = async (id: string) => (await dono("select situacao, processo_id, motivo from mensagem_entrada where id = $1", [id]))[0];

describe("simulação desligada por padrão", () => {
  it("sem a configuração, envio, lista, contador, abertura e tratamento são recusados", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      await dono("delete from privado.configuracao where chave = 'entrada_simulada'");
      await quem(U.marta, PF.marta_direx);
      await recusa(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN], "simulacao_desligada");
      await recusa("select public.entrada($1)", [HMTJ], "simulacao_desligada");
      expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBeNull();
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, id], "simulacao_desligada");
      await recusa("select public.marcar_nao_processo($1, $2, 'duplicada')", [PF.marta_direx, id], "simulacao_desligada");
      await recusa(AUTUAR_MSG, [PF.marta_direx, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]], "simulacao_desligada");
      expect((await c.query("select public.mensagem_do_processo($1) as m", [ID.processo.METAS])).rows[0].m).toBeNull();
      // Valor diferente de true também é desligado.
      await dono("insert into privado.configuracao (chave, valor) values ('entrada_simulada', 'false')");
      await recusa(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN], "simulacao_desligada");
    });
  });
});

describe("quem simula e quem confere", () => {
  it("simula: administração e equipe com segundo fator; área, equipe sem segundo fator e outra entidade não", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const id = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN])).rows[0].id;
      expect(await dono("select para_unidade_id, simulada, criado_por, situacao from mensagem_entrada where id = $1", [id]))
        .toEqual([{ para_unidade_id: HEAL, simulada: true, criado_por: U.marta, situacao: "nova" }]);
      await quem(EQUIPE, null, "aal2");
      await c.query(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN]);
      await quem(EQUIPE, null, "aal1");
      await recusa(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN], "sem_permissao");
      await quem(U.juliana);
      await recusa(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN], "sem_permissao");
      await quem(U.helena);
      await recusa(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN], "sem_permissao");
      await quem(U.marta);
      await recusa(SIMULAR, [HMTJ, null, ID.orgao.SMS_CONT], "orgao_invalido"); // órgão da FAUR
    });
  });

  it("confere: protocolo (Diretoria Executiva por padrão) e administração; área, monitora, equipe e outra entidade não", async () => {
    await cenario(async (quem) => {
      await mensagem();
      const entrada = async () => (await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e;
      await quem(U.marta, PF.marta_direx);
      const e = await entrada();
      expect(e.protocolo).toMatchObject({ id: A.DIREX, caminho: "HMTJ/DIREX" });
      expect(e.contagem.nova).toBe(1);
      expect(e.itens[0]).toMatchObject({ remetente_nome: "Remetente Fictício", orgao: { sigla: expect.any(String) } });
      expect(e.itens[0].texto).toBeUndefined(); // a lista não traz o texto
      // O diretor da HEAL confere os ofícios da HEAL (Protocolo da HEAL vazio, sobe para a Diretoria
      // da HEAL: I7 do PR #35), mas não vê os do Corporativo.
      await quem(U.carlos);
      expect(await entrada()).toMatchObject({ itens: [], total: 0 });
      for (const [usuario, aal] of [[U.juliana, "aal1"], [U.bianca, "aal1"], [EQUIPE, "aal2"], [U.helena, "aal1"]] as const) {
        await quem(usuario, undefined, aal);
        expect(await entrada()).toBeNull();
        expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBeNull();
      }
      // Sem select direto na tabela.
      await quem(U.marta, PF.marta_direx);
      await expect(tenta("select * from mensagem_entrada")).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("caixa do protocolo: só do Corporativo, só pela função; troca passa as novas ao novo protocolo; vazia, sobe", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      const prot = (await dono("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, null, 'PROT', 'Protocolo (fictício)') returning id", [HMTJ]))[0].id;
      const pr = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', null, $3, 'Roberto no protocolo') returning id",
        [U.roberto, HMTJ, prot]))[0].id;
      await quem(U.marta);
      await recusa("select public.definir_caixa_protocolo($1, $2)", [HMTJ, A.HEAL_GEFIN], "caixa_protocolo_corporativo");
      await recusa("update entidade set caixa_protocolo_id = $2 where id = $1", [HMTJ, prot], "sem_permissao");
      await quem(U.juliana);
      expect((await c.query("select public.definir_caixa_protocolo($1, $2) as r", [HMTJ, prot])).rows[0].r).toMatchObject({ ok: false, erro: "sem_permissao" });
      await quem(U.roberto, pr);
      expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBeNull();
      await quem(U.marta);
      expect((await c.query("select public.definir_caixa_protocolo($1, $2) as r", [HMTJ, prot])).rows[0].r).toEqual({ ok: true });
      // A mensagem que já estava lá passa ao novo protocolo.
      await quem(U.roberto, pr);
      expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBe(1);
      await c.query("select public.marcar_nao_processo($1, $2, 'sem_documento')", [pr, id]);
      expect(await situacao(id)).toMatchObject({ situacao: "nao_processo", motivo: "sem_documento" });
      // A antiga (Diretoria Executiva) não confere mais; a administração (pelo perfil dela) continua.
      const id2 = await mensagem();
      await quem(U.marta, PF.marta_direx);
      expect((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e).toBeNull();
      await quem(U.marta, PF.marta);
      expect((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e.protocolo.id).toBe(prot);
      // Protocolo sem usuários habilitados: sobe até a Diretoria Executiva.
      await dono("update perfil set ativo = false where id = $1", [pr]);
      expect((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e.protocolo.id).toBe(A.DIREX);
      await quem(U.marta, PF.marta_direx);
      await c.query("select public.marcar_nao_processo($1, $2, 'outro')", [PF.marta_direx, id2]);
      // Registro da troca (antes e depois).
      // Antes: o Protocolo que o Corporativo ganhou sozinho (I7 do PR #35).
      const automatico = (await dono("select id from area where entidade_id = $1 and unidade_id is null and sigla = 'PROTOCOLO'", [HMTJ]))[0].id;
      expect(await dono("select antes->>'caixa_protocolo_id' as antes, depois->>'caixa_protocolo_id' as depois from registro_administrativo where alvo_tabela = 'entidade' and alvo_id = $1 order by id desc limit 1", [HMTJ]))
        .toEqual([{ antes: automatico, depois: prot }]);
    });
  });
});

describe("mensagem: imutável e acesso registrado", () => {
  it("conteúdo original nunca muda nem é apagado; tratamento uma vez só", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      for (const campo of ["texto = 'Outro texto fictício qualquer'", "assunto = 'Outro'", "remetente_email = 'x@y.liame.test'",
                           "orgao_id = '40000000-0000-4000-8000-000000000002'", "para_unidade_id = '20000000-0000-4000-8000-000000000001'",
                           "recebida_em = now() - interval '9 days'", "numero_documento = 'Outro nº'", "criado_por = '50000000-0000-4000-8000-000000000002'"]) {
        await expect((async () => { await c.query("reset role"); await tenta(`update mensagem_entrada set ${campo} where id = $1`, [id]); })())
          .rejects.toMatchObject({ hint: "imutavel" });
      }
      await expect(tenta("delete from mensagem_entrada where id = $1", [id])).rejects.toMatchObject({ hint: "imutavel" });
      await c.query("set local role authenticated");
      await quem(U.marta, PF.marta_direx);
      await c.query("select public.marcar_nao_processo($1, $2, 'duplicada')", [PF.marta_direx, id]);
      await recusa("select public.marcar_nao_processo($1, $2, 'outro')", [PF.marta_direx, id], "mensagem_ja_tratada");
      await expect((async () => { await c.query("reset role"); await tenta("update mensagem_entrada set situacao = 'nova', motivo = null, tratada_por = null, tratada_em = null where id = $1", [id]); })())
        .rejects.toMatchObject({ hint: "mensagem_ja_tratada" });
    });
  });

  it("abrir devolve o texto e registra o acesso; a lista não registra", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      const acessos = async () => Number((await dono("select count(*) from acesso_mensagem where mensagem_id = $1", [id]))[0].count);
      await quem(U.marta, PF.marta_direx);
      await c.query("select public.entrada($1)", [HMTJ]);
      expect(await acessos()).toBe(0);
      const m = (await c.query("select public.abrir_mensagem($1, $2) as m", [HMTJ, id])).rows[0].m;
      expect(m.texto).toBe("Texto fictício do ofício recebido pela entrada simulada.");
      expect(await dono("select user_id from acesso_mensagem where mensagem_id = $1", [id])).toEqual([{ user_id: U.marta }]);
      await quem(U.bianca);
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, id], "sem_permissao");
      await quem(U.helena);
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, id], "sem_permissao");
      expect(await acessos()).toBe(1);
      await expect((async () => { await c.query("reset role"); await tenta("delete from acesso_mensagem where mensagem_id = $1", [id]); })())
        .rejects.toMatchObject({ hint: "imutavel" });
      await c.query("set local role authenticated");
    });
  });
});

describe("iniciar processo a partir da mensagem", () => {
  it("documento copiado do banco, recebimento e prazo pela data da mensagem, vínculo e origem no processo", async () => {
    await cenario(async (quem) => {
      const id = await mensagem(3);
      await quem(U.marta, PF.marta_direx);
      const proc = (await c.query(AUTUAR_MSG, [PF.marta_direx, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]])).rows[0].id;
      expect(await situacao(id)).toEqual({ situacao: "iniciada", processo_id: proc, motivo: null });
      const [p] = await dono("select recebido_em::text, (prazo - recebido_em) > 0 as prazo_ok, (recebido_em = (now() at time zone 'America/Sao_Paulo')::date - 3) as tres_dias from processo where id = $1", [proc]);
      expect(p).toMatchObject({ prazo_ok: true, tres_dias: true });
      expect(await dono("select texto from documento where processo_id = $1 and tipo = 'oficio_recebido'", [proc]))
        .toEqual([{ texto: "Texto fictício do ofício recebido pela entrada simulada." }]);
      expect(await dono("select a.sigla from processo_area pa join area a on a.id = pa.area_id where pa.processo_id = $1 and pa.aberta and pa.papel = 'providencias'", [proc]))
        .toEqual([{ sigla: "GEMOD" }]);
      expect((await c.query("select public.mensagem_do_processo($1) as m", [proc])).rows[0].m).toMatchObject({ id, remetente_nome: "Remetente Fictício" });
      await quem(U.juliana);
      expect((await c.query("select public.mensagem_do_processo($1) as m", [proc])).rows[0].m).toBeNull();
      // Sem mensagem, o "Iniciar processo" continua igual (I4).
      await quem(U.juliana);
      const semMsg = (await c.query(`select public.autuar($1, $2, $3, 'Solicitação de informações', 'Assunto de teste', null, null,
        'Texto fictício do documento recebido.', null, 'corridos', 10, null, $4::uuid[], null) as id`, [PF.juliana, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEFIN]])).rows[0].id;
      expect(semMsg).toEqual(expect.any(String));
    });
  });

  it("quem não confere não inicia; administração sem área atuante é recusada; falha deixa a mensagem nova", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      await quem(U.juliana);
      await recusa(AUTUAR_MSG, [PF.juliana, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]], "sem_permissao");
      await recusa("select public.marcar_nao_processo($1, $2, 'duplicada')", [PF.juliana, id], "sem_permissao");
      await quem(U.marta);
      await recusa(AUTUAR_MSG, [PF.marta, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]], "sem_area");
      await quem(U.marta, PF.marta_direx);
      await recusa(AUTUAR_MSG, [PF.marta_direx, id, HEAL, ID.orgao.SMS_CONT, [A.HEAL_GEMOD]], "orgao_invalido");
      expect(await situacao(id)).toEqual({ situacao: "nova", processo_id: null, motivo: null });
      // Mensagem de outra entidade não é encontrada.
      const fora = await mensagem(0, ID.entidade.FAUR, ID.orgao.SMS_CONT);
      await recusa(AUTUAR_MSG, [PF.marta_direx, fora, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]], "mensagem_invalida");
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, fora], "mensagem_invalida");
    });
  });
});

describe("concorrência com duas sessões (B2)", () => {
  let adm: Client;
  let a: Client;
  let b: Client;
  let msg: string | undefined;
  beforeAll(async () => {
    [adm, a, b] = await Promise.all([conectar(), conectar(), conectar()]);
  });
  afterAll(async () => {
    await Promise.all([adm?.end(), a?.end(), b?.end()]);
  });
  afterEach(async () => {
    await a.query("rollback").catch(() => undefined);
    await b.query("rollback").catch(() => undefined);
    if (!msg) return;
    // Apaga o que o teste gravou (processo criado, mensagem, acessos) e devolve a numeração.
    await adm.query("begin");
    await adm.query("set local session_replication_role = replica");
    const [m] = (await adm.query("select processo_id from mensagem_entrada where id = $1", [msg])).rows;
    if (m?.processo_id) {
      const tabelas = (await adm.query(
        `select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
         where c.table_schema = 'public' and c.column_name = 'processo_id' and t.table_type = 'BASE TABLE' and c.table_name <> 'mensagem_entrada'`)).rows;
      for (const t of tabelas) await adm.query(`delete from public.${t.table_name} where processo_id = $1`, [m.processo_id]);
      await adm.query("delete from public.processo where id = $1", [m.processo_id]);
      await adm.query("update privado.sequencia set ultimo = ultimo - 1 where entidade_id = $1 and tipo = 'processo'", [HMTJ]);
    }
    await adm.query("delete from acesso_mensagem where mensagem_id = $1", [msg]);
    await adm.query("delete from mensagem_entrada where id = $1", [msg]);
    await adm.query("commit");
    msg = undefined;
  });

  async function comoMarta(s: Client) {
    await s.query("begin");
    await s.query("set local role authenticated");
    await s.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U.marta, role: "authenticated" })]);
    await emUso(s, PF.marta_direx);
  }
  async function esperaTrava(pid: number) {
    for (let i = 0; i < 50; i++) {
      const r = await adm.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
      if (r.rows[0]?.wait_event_type === "Lock") return true;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    return false;
  }
  const iniciar = (s: Client) => s.query(AUTUAR_MSG, [PF.marta_direx, msg, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]]);
  const descartar = (s: Client, motivo = "duplicada") => s.query("select public.marcar_nao_processo($1, $2, $3)", [PF.marta_direx, msg, motivo]);

  async function corrida(primeiro: (s: Client) => Promise<unknown>, segundo: (s: Client) => Promise<unknown>) {
    msg = (await adm.query(INSERIR, [HMTJ, ID.orgao.SUPLAN, 0, U.marta])).rows[0].id;
    await comoMarta(a);
    await comoMarta(b);
    await primeiro(a);
    const pid = (await b.query("select pg_backend_pid() as p")).rows[0].p;
    const espera = segundo(b).then(() => null, (e: unknown) => e);
    expect(await esperaTrava(pid)).toBe(true);
    await a.query("commit");
    expect(await espera).toMatchObject({ hint: "mensagem_ja_tratada" });
    await b.query("rollback");
    return (await adm.query("select situacao, motivo, processo_id from mensagem_entrada where id = $1", [msg])).rows[0];
  }

  it("iniciar × iniciar: um processo só", async () => {
    const r = await corrida(iniciar, iniciar);
    expect(r).toMatchObject({ situacao: "iniciada", processo_id: expect.any(String) });
    expect((await adm.query("select count(*)::int as n from processo where id = $1", [r.processo_id])).rows[0].n).toBe(1);
  });

  it("iniciar × não é processo: prevalece quem chegou primeiro", async () => {
    expect(await corrida(iniciar, (s) => descartar(s))).toMatchObject({ situacao: "iniciada", motivo: null });
  });

  it("não é processo × iniciar", async () => {
    expect(await corrida((s) => descartar(s, "sem_documento"), iniciar)).toMatchObject({ situacao: "nao_processo", motivo: "sem_documento", processo_id: null });
  });

  it("não é processo × não é processo: o primeiro motivo fica", async () => {
    expect(await corrida((s) => descartar(s, "nao_pertence"), (s) => descartar(s, "outro"))).toMatchObject({ situacao: "nao_processo", motivo: "nao_pertence" });
  });
});

describe("auditoria do PR #20", () => {
  it("B1: diretor sem área não confere quando toda a cadeia do protocolo está sem usuários habilitados", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      const dir = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'diretor', null, null, 'Carlos sem área') returning id",
        [U.carlos, HMTJ]))[0].id;
      // DIREX sem ninguém e sem caixa máxima: protocolo efetivo nulo.
      await dono("update perfil set ativo = false where area_id = $1", [A.DIREX]);
      expect((await dono("select privado.caixa_do_protocolo($1) as p", [HMTJ]))[0].p).toBeNull();
      await quem(U.carlos, dir);
      expect((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e).toBeNull();
      expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBeNull();
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, id], "sem_permissao");
      await recusa("select public.marcar_nao_processo($1, $2, 'duplicada')", [dir, id], "sem_permissao");
      // Só o perfil de diretor da HEAL, que confere os ofícios da HEAL (I7 do PR #35); o sem área, não.
      expect((await c.query("select public.entrada_perfis($1) as p", [HMTJ])).rows[0].p).toEqual([PF.carlos]);
    });
  });

  it("B1 (reauditoria): cadeia do protocolo vazia e perfil técnico lotado fora dela: não inicia nem descarta", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      await dono("update perfil set ativo = false where area_id = $1", [A.DIREX]);
      expect((await dono("select privado.caixa_do_protocolo($1) as p", [HMTJ]))[0].p).toBeNull();
      // Resultado sempre definido (nunca NULL).
      expect((await dono("select privado.pode_conferir_perfil(p) as r from perfil p where p.id = $1", [PF.juliana]))[0].r).toBe(false);
      await quem(U.juliana, PF.juliana);
      await recusa(AUTUAR_MSG, [PF.juliana, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]], "sem_permissao");
      await recusa("select public.marcar_nao_processo($1, $2, 'duplicada')", [PF.juliana, id], "sem_permissao");
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, id], "sem_permissao");
      expect(await situacao(id)).toMatchObject({ situacao: "nova", processo_id: null, motivo: null });
      // A administração continua tratando.
      await quem(U.marta, PF.marta);
      expect((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e.protocolo).toBeNull();
    });
  });

  it("trigger da caixa do protocolo também no insert", async () => {
    await cenario(async () => {
      // Antes da FK: a regra do trigger recusa caixa de unidade já na criação da entidade.
      await expect((async () => { await c.query("reset role"); await tenta("insert into entidade (sigla, nome, caixa_protocolo_id) values ('TSTX', 'Entidade fictícia', $1)", [A.HEAL_GEFIN]); })())
        .rejects.toMatchObject({ hint: "caixa_protocolo_corporativo" });
      // Pela requisição, entidade não é inserida direto (sem grant; criar_entidade não recebe a caixa).
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: EQUIPE, role: "authenticated", aal: "aal2" })]);
      await expect(tenta("insert into entidade (sigla, nome, caixa_protocolo_id) values ('TSTY', 'Entidade fictícia', $1)", [A.DIREX]))
        .rejects.toMatchObject({ code: "42501" });
    });
  });

  it("B2: a Entrada vale só para o perfil em uso, nunca pela soma dos perfis", async () => {
    await cenario(async (quem) => {
      const id = await mensagem();
      // Juliana: GEMOD da HEAL e também lotada na DIREX (protocolo padrão); e numa segunda caixa do Corporativo.
      const jd = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', null, $3, 'Juliana na DIREX') returning id",
        [U.juliana, HMTJ, A.DIREX]))[0].id;
      const outra = (await dono("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, null, 'JUR', 'Jurídico (fictício)') returning id", [HMTJ]))[0].id;
      const jj = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', null, $3, 'Juliana no Jurídico') returning id",
        [U.juliana, HMTJ, outra]))[0].id;
      for (const perfil of [PF.juliana, jj, null]) {
        await quem(U.juliana, perfil);
        expect((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e).toBeNull();
        expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBeNull();
        await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, id], "sem_permissao");
      }
      // Os perfis que conferem aparecem para o menu (só os da própria pessoa).
      expect((await c.query("select public.entrada_perfis($1) as p", [HMTJ])).rows[0].p).toEqual([jd]);
      // Pela GEMOD, não trata nem com o perfil do protocolo no parâmetro (perfil divergente).
      await quem(U.juliana, PF.juliana);
      await recusa("select public.marcar_nao_processo($1, $2, 'duplicada')", [jd, id], "perfil_divergente");
      // Pela DIREX, vê, abre e trata com o mesmo perfil.
      await quem(U.juliana, jd);
      expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBe(1);
      await c.query("select public.abrir_mensagem($1, $2)", [HMTJ, id]);
      const pid = (await c.query(AUTUAR_MSG, [jd, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]])).rows[0].id;
      expect((await c.query("select public.mensagem_do_processo($1) as m", [pid])).rows[0].m).toMatchObject({ id });
      // A origem no processo também segue o perfil em uso.
      await quem(U.juliana, PF.juliana);
      expect((await c.query("select public.mensagem_do_processo($1) as m", [pid])).rows[0].m).toBeNull();
    });
  });

  it("I1: limites iguais aos do Iniciar processo (assunto 200, número 80)", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const sim = "select public.simular_mensagem($1, null, $2, 'Remetente Fictício', 'remetente@orgao.liame.test', $3, $4, 'Texto fictício do ofício simulado.') as id";
      const id = (await c.query(sim, [HMTJ, ID.orgao.SUPLAN, "a".repeat(200), "n".repeat(80)])).rows[0].id;
      await expect(tenta(sim, [HMTJ, ID.orgao.SUPLAN, "a".repeat(201), null])).rejects.toMatchObject({ code: "23514" });
      await expect(tenta(sim, [HMTJ, ID.orgao.SUPLAN, "Assunto fictício", "n".repeat(81)])).rejects.toMatchObject({ code: "23514" });
      // No limite, inicia sem cortar nada.
      await quem(U.marta, PF.marta_direx);
      const pid = (await c.query(`select public.autuar_mensagem($1, $2, $3, $4, 'Solicitação de informações', $5, null, $6, 'corridos', 10, null, $7::uuid[], null) as id`,
        [PF.marta_direx, id, HEAL, ID.orgao.SUPLAN, "a".repeat(200), "n".repeat(80), [A.HEAL_GEMOD]])).rows[0].id;
      expect((await dono("select assunto, numero_documento from processo where id = $1", [pid]))[0]).toEqual({ assunto: "a".repeat(200), numero_documento: "n".repeat(80) });
    });
  });

  it("I2: com a simulação desligada, a caixa do protocolo não é configurada; o trigger cobre insert", async () => {
    await cenario(async (quem) => {
      const prot = (await dono("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, null, 'PROT', 'Protocolo (fictício)') returning id", [HMTJ]))[0].id;
      await dono("delete from privado.configuracao where chave = 'entrada_simulada'");
      await quem(U.marta);
      expect((await c.query("select public.entrada_simulada_ligada() as l")).rows[0].l).toBe(false);
      expect((await c.query("select public.entrada_perfis($1) as p", [HMTJ])).rows[0].p).toBeNull();
      await recusa("select public.definir_caixa_protocolo($1, $2)", [HMTJ, prot], "simulacao_desligada");
    });
  });

  it("I3: filtro por unidade, incluindo unidade não informada; contagens seguem o filtro", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const sim = "select public.simular_mensagem($1, $2, $3, 'Remetente Fictício', 'remetente@orgao.liame.test', 'Assunto fictício', null, 'Texto fictício do ofício simulado.') as id";
      const heal = (await c.query(sim, [HMTJ, HEAL, ID.orgao.SUPLAN])).rows[0].id;
      const sem = (await c.query(sim, [HMTJ, null, ID.orgao.SUPLAN])).rows[0].id;
      const ent = async (unidade: string | null, semUnidade = false) =>
        (await c.query("select public.entrada($1, 'nova', 1, $2, $3) as e", [HMTJ, unidade, semUnidade])).rows[0].e;
      const ids = (e: { itens: { id: string }[] }) => e.itens.map((x) => x.id);
      expect(ids(await ent(null))).toEqual(expect.arrayContaining([heal, sem]));
      const h = await ent(HEAL);
      expect(ids(h)).toContain(heal);
      expect(ids(h)).not.toContain(sem);
      expect(h.contagem.nova).toBe(h.total);
      const s2 = await ent(null, true);
      expect(ids(s2)).toContain(sem);
      expect(ids(s2)).not.toContain(heal);
    });
  });

  it("prazo conta da data original da mensagem", async () => {
    await cenario(async (quem) => {
      const id = await mensagem(3);
      await quem(U.marta, PF.marta_direx);
      const pid = (await c.query(AUTUAR_MSG, [PF.marta_direx, id, HEAL, ID.orgao.SUPLAN, [A.HEAL_GEMOD]])).rows[0].id;
      const [p] = await dono(
        `select p.recebido_em::text as recebido, ((now() at time zone 'America/Sao_Paulo')::date - 3)::text as dia,
                p.prazo::text as prazo,
                public.calcular_prazo($2, (now() at time zone 'America/Sao_Paulo')::date - 3, 10, 'corridos')::text as esperado
         from processo p where p.id = $1`, [pid, HMTJ]);
      expect(p.recebido).toBe(p.dia);
      expect(p.prazo).toBe(p.esperado);
    });
  });
});
