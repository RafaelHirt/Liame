import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Fase 2.2 · Ferramentas da área: perfil em uso aplicado no banco (isolamento), modelos com
// versões, marcadores, anotação, relacionar processos e acompanhamento especial (perda de acesso).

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
const MOD = { ENCAMINHAMENTO: "72000000-0000-4000-8000-000000000001", RESPOSTA: "72000000-0000-4000-8000-000000000002" }; // seed

/**
 * Transação desfeita no fim. `quem` troca o usuário (e o perfil em uso, como o cabeçalho do app);
 * `banco` executa como o dono do banco (preparar cenário ou provar restrições das tabelas).
 */
type Quem = (usuario: string, perfil?: string | null) => Promise<void>;
type Banco = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
async function cenario(fn: (quem: Quem, banco: Banco) => Promise<void>) {
  await c.query("begin");
  try {
    let atual: { usuario: string; perfil: string | null } | null = null;
    const quem: Quem = async (usuario, perfil) => {
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated" })]);
      const p = perfil === undefined ? (PERFIL_PADRAO[usuario] ?? null) : perfil;
      await emUso(c, p);
      atual = { usuario, perfil: p };
    };
    const banco: Banco = async (sql, params = []) => {
      await c.query("reset role");
      await c.query("savepoint banco");
      try {
        const r = await c.query(sql, params);
        await c.query("release savepoint banco");
        return r;
      } catch (erro) {
        await c.query("rollback to savepoint banco");
        throw erro;
      } finally {
        if (atual) await c.query("set local role authenticated");
      }
    };
    await fn(quem, banco);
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
async function falha(sql: string, params: unknown[], code: string) {
  await expect(tenta(sql, params)).rejects.toMatchObject({ code });
}

const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
const um = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];
const visiveis = async () => (await q("select id from processo order by id")).map((r) => r.id);

/** Perfil extra criado dentro do teste (desfeito no rollback). */
async function novoPerfil(banco: Banco, usuario: string, entidade: string, unidade: string, area: string, nome: string) {
  const { rows } = await banco(
    "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, $5) returning id",
    [usuario, entidade, unidade, area, nome],
  );
  return rows[0].id as string;
}

// ------------------------------------------------------------------------------------------------
describe("perfil em uso no banco (isolamento)", () => {
  it("quem tem dois perfis não vê nada sem informar o perfil em uso", async () => {
    await cenario(async (quem) => {
      await quem(U.marta, null);
      expect(await visiveis()).toEqual([]);
      expect((await um("select count(*)::int as n from andamento")).n).toBe(0);
      expect((await um("select count(*)::int as n from processo_area")).n).toBe(0);
      // Com o perfil da administração, vê todos os processos da HMTJ (e nenhum da FAUR).
      await quem(U.marta, PF.marta);
      const todos = await visiveis();
      expect(todos).toContain(P.METAS);
      expect(todos).toContain(P.UPAS);
      expect(todos).not.toContain(P.FAUR);
      // Na DIREX, só o que passou pela DIREX (nenhum processo do seed).
      await quem(U.marta, PF.marta_direx);
      expect(await visiveis()).toEqual([]);
    });
  });

  it("cabeçalho de perfil alheio, inválido ou inativo não dá acesso", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.marta, PF.carlos); // perfil de outra pessoa
      expect(await visiveis()).toEqual([]);
      await quem(U.marta, "não-é-um-uuid");
      expect(await visiveis()).toEqual([]);
      await quem(U.marta, PF.helena); // perfil de outra pessoa e de outra entidade
      expect(await visiveis()).toEqual([]);
      // Marta é a única administradora do HMTJ (Fase 2.5a protege o último administrador):
      // aqui o perfil é desativado pelo caminho emergencial, só para testar o cabeçalho.
      await banco("select set_config('liame.emergencia', $1, true)", [PF.marta]);
      await banco("update perfil set ativo = false where id = $1", [PF.marta]);
      await quem(U.marta, PF.marta);
      expect(await visiveis()).toEqual([]);
    });
  });

  it("quem tem um perfil só continua sem precisar do cabeçalho", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana, null);
      expect(await visiveis()).toEqual([P.METAS]);
    });
  });

  it("dois perfis na mesma entidade: cada área vê só o seu, inclusive em linhas, documentos e contagens", async () => {
    await cenario(async (quem, banco) => {
      const gemod = await novoPerfil(banco, U.roberto, ID.entidade.HMTJ, ID.unidade.HEAL, A.HEAL_GEMOD, "Roberto Lima");
      await quem(U.roberto, PF.roberto); // GEFIN
      const gefin = await visiveis();
      expect(gefin).toContain(P.MANUTENCAO);
      expect(gefin).toContain(P.CUSTEIO);
      expect(gefin).not.toContain(P.METAS);
      expect((await um("select count(*)::int as n from documento where processo_id = $1", [P.METAS])).n).toBe(0);
      expect((await um("select count(*)::int as n from andamento where processo_id = $1", [P.METAS])).n).toBe(0);
      await quem(U.roberto, gemod);
      expect(await visiveis()).toEqual([P.METAS]);
      expect((await um("select count(*)::int as n from processo_area where processo_id = $1", [P.MANUTENCAO])).n).toBe(0);
      expect((await um("select count(*)::int as n from retorno_programado where processo_id = $1", [P.MANUTENCAO])).n).toBe(0);
    });
  });

  it("perfis em entidades diferentes: o perfil em uso decide a entidade", async () => {
    await cenario(async (quem, banco) => {
      const faur = await novoPerfil(banco, U.juliana, ID.entidade.FAUR, ID.unidade.UPAN, A.UPAN_GEFIN, "Juliana Costa");
      await quem(U.juliana, null);
      expect(await visiveis()).toEqual([]);
      await quem(U.juliana, faur);
      expect(await visiveis()).toEqual([P.FAUR]);
      await recusa("select public.marcadores($1)", [PF.juliana], "perfil_divergente");
      await quem(U.juliana, PF.juliana);
      expect(await visiveis()).toEqual([P.METAS]);
    });
  });

  it("ação com perfil diferente do informado é recusada (perfil_divergente)", async () => {
    await cenario(async (quem) => {
      await quem(U.marta, PF.marta);
      await recusa("select public.receber($1, $2)", [PF.marta_direx, P.METAS], "perfil_divergente");
      await recusa("select public.salvar_anotacao($1, $2, 'x')", [PF.marta_direx, P.METAS], "perfil_divergente");
    });
  });

  it("permissões institucionais continuam: administração vê tudo da entidade e diretor tudo da unidade", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const heal = await visiveis();
      expect(heal).toEqual(expect.arrayContaining([P.METAS, P.MANUTENCAO, P.ESCALA, P.INVENTARIO, P.CUSTEIO]));
      expect(heal).not.toContain(P.REGULACAO);
      await quem(U.bianca);
      expect(await visiveis()).toEqual(expect.arrayContaining([P.METAS, P.REGULACAO]));
      expect(await visiveis()).not.toContain(P.UPAS);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("modelos de documento (versões e campos automáticos)", () => {
  const MODELO = "Em atenção ao {{numero_documento}} ({{nup}}), a {{area}} informa. {{responsavel}}, {{data}}.";

  it("institucional da administração e da área: cada um vê os seus e os da entidade", async () => {
    await cenario(async (quem) => {
      await quem(U.marta, PF.marta);
      const inst = (await um("select public.criar_modelo($1, 'despacho', 'Padrão', $2, true) as id", [PF.marta, MODELO])).id;
      // A administração sem área gere o institucional, mas não usa modelos numa minuta.
      expect((await q("select id from public.modelos($1, 'despacho')", [PF.marta])).length).toBe(0);
      expect(await q("select id, pode_gerir from public.modelos($1, null, true) where id = $2", [PF.marta, inst])).toEqual([{ id: inst, pode_gerir: true }]);
      // Os do seed (fictícios) também são da entidade.
      expect((await q("select id from public.modelos($1, null, true)", [PF.marta])).map((r) => r.id)).toEqual(
        expect.arrayContaining([MOD.ENCAMINHAMENTO, MOD.RESPOSTA]),
      );
      await quem(U.juliana);
      await recusa("select public.criar_modelo($1, 'despacho', 'X', 'texto', true)", [PF.juliana], "sem_permissao");
      const area = (await um("select public.criar_modelo($1, 'despacho', 'Da GEMOD', $2) as id", [PF.juliana, MODELO])).id;
      expect((await q("select id from public.modelos($1, 'despacho')", [PF.juliana])).map((r) => r.id)).toEqual([MOD.ENCAMINHAMENTO, inst, area]);
      expect((await q("select id from public.modelos($1, 'oficio_resposta')", [PF.juliana])).map((r) => r.id)).toEqual([MOD.RESPOSTA]);
      await quem(U.roberto);
      expect((await q("select id from public.modelos($1, 'despacho')", [PF.roberto])).map((r) => r.id)).toEqual([MOD.ENCAMINHAMENTO, inst]);
      await recusa("select public.alterar_modelo($1, $2, 'X', 'texto', 1)", [PF.roberto, area], "sem_permissao");
      // Outra entidade não vê nem altera.
      await quem(U.helena);
      expect((await q("select id from public.modelos($1, null, true)", [PF.helena])).length).toBe(0);
      await recusa("select public.alterar_modelo($1, $2, 'X', 'texto', 1)", [PF.helena, inst], "sem_permissao");
      await recusa("select * from public.versoes_do_modelo($1, $2)", [PF.helena, inst], "sem_permissao");
    });
  });

  it("lista fechada de campos automáticos", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      await recusa("select public.criar_modelo($1, 'despacho', 'Xa', 'Assina: {{quem_assina}}')", [PF.juliana], "variavel_invalida");
      await recusa("select public.criar_modelo($1, 'despacho', 'Xa', '{{ nup }} {{Nup}}')", [PF.juliana], "variavel_invalida");
      await recusa("select public.criar_modelo($1, 'oficio_recebido', 'Xa', 'texto')", [PF.juliana], "tipo_invalido");
      const todas = "{{nup}} {{orgao}} {{numero_documento}} {{assunto}} {{prazo}} {{unidade}} {{area}} {{responsavel}} {{ data }}";
      await um("select public.criar_modelo($1, 'oficio_resposta', 'Completo', $2)", [PF.juliana, todas]);
    });
  });

  it("alterar cria versão nova; versão antiga fica no histórico; edição concorrente é recusada", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.juliana);
      const id = (await um("select public.criar_modelo($1, 'despacho', 'V1', 'Texto um {{nup}}') as id", [PF.juliana])).id;
      expect((await um("select public.alterar_modelo($1, $2, 'V2', 'Texto dois {{nup}}', 1) as v", [PF.juliana, id])).v).toBe(2);
      // Quem abriu a versão 1 e grava depois é avisado.
      await recusa("select public.alterar_modelo($1, $2, 'V2b', 'Outro texto', 1)", [PF.juliana, id], "modelo_alterado");
      const versoes = await q("select versao, nome, texto, criado_nome from public.versoes_do_modelo($1, $2)", [PF.juliana, id]);
      expect(versoes).toEqual([
        { versao: 2, nome: "V2", texto: "Texto dois {{nup}}", criado_nome: "Juliana Costa" },
        { versao: 1, nome: "V1", texto: "Texto um {{nup}}", criado_nome: "Juliana Costa" },
      ]);
      // Sem leitura direta das tabelas; as versões são imutáveis.
      await falha("select * from modelo_documento", [], "42501");
      await expect(banco("update modelo_documento_versao set texto = 'mudou' where modelo_id = $1", [id])).rejects.toMatchObject({
        hint: "historico_imutavel",
      });
    });
  });

  it("aplicar preenche os campos; despacho guarda a versão usada e o próprio texto", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.juliana);
      const id = (await um("select public.criar_modelo($1, 'despacho', 'Padrão', $2) as id", [PF.juliana, MODELO])).id;
      const ap = await um("select versao_id, texto from public.aplicar_modelo($1, $2, $3)", [PF.juliana, P.METAS, id]);
      const nup = (await um("select nup from processo where id = $1", [P.METAS])).nup as string;
      expect(ap.texto).toContain(`(${nup})`);
      expect(ap.texto).toContain("a HMTJ/HEAL/GEMOD informa");
      expect(ap.texto).toContain("Juliana Costa, ");
      expect(ap.texto).not.toContain("{{");
      await recusa("select * from public.aplicar_modelo($1, $2, $3)", [PF.juliana, P.MANUTENCAO, id], "sem_permissao");

      const doc = (await um("select public.despachar($1, $2, $3, $4) as id", [PF.juliana, P.METAS, `${ap.texto} Ajustado.`, ap.versao_id])).id;
      // O modelo muda depois: o documento guarda a versão usada e o texto que foi assinado.
      await um("select public.alterar_modelo($1, $2, 'Novo', 'Outro {{nup}}', 1)", [PF.juliana, id]);
      const d = (await banco("select modelo_versao_id from documento where id = $1", [doc])).rows[0];
      expect(d.modelo_versao_id).toBe(ap.versao_id);
      expect((await um("select public.ler_documento($1, $2, $3) as t", [P.METAS, doc, PF.juliana])).t).toBe(`${ap.texto} Ajustado.`);

      // Minuta com versão antiga de modelo desativado continua valendo (o texto já foi preenchido).
      await um("select public.ativar_modelo($1, $2, false)", [PF.juliana, id]);
      await recusa("select * from public.aplicar_modelo($1, $2, $3)", [PF.juliana, P.METAS, id], "modelo_invalido");
      const r = await um("select public.salvar_rascunho($1, $2, 'despacho', 'Minuta', null, null, $3) as r", [PF.juliana, P.METAS, ap.versao_id]);
      expect((await banco("select modelo_versao_id from rascunho where id = $1", [r.r.id])).rows[0].modelo_versao_id).toBe(ap.versao_id);
    });
  });

  it("versão de modelo de outra área ou de outro tipo não entra no documento", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const id = (await um("select public.criar_modelo($1, 'despacho', 'Da GEMOD', 'Texto {{nup}}') as id", [PF.juliana])).id;
      const v = (await um("select versao_id from public.modelos($1, 'despacho') where id = $2", [PF.juliana, id])).versao_id;
      await quem(U.roberto);
      await recusa("select * from public.aplicar_modelo($1, $2, $3)", [PF.roberto, P.MANUTENCAO, id], "modelo_invalido");
      await recusa("select public.despachar($1, $2, 'Texto', $3)", [PF.roberto, P.MANUTENCAO, v], "modelo_invalido");
      // Modelo de ofício de resposta não vira despacho.
      await quem(U.juliana);
      const of = (await um("select public.criar_modelo($1, 'oficio_resposta', 'Resposta', 'Texto {{nup}}') as id", [PF.juliana])).id;
      const vo = (await um("select versao_id from public.modelos($1, 'oficio_resposta') where id = $2", [PF.juliana, of])).versao_id;
      await recusa("select public.despachar($1, $2, 'Texto', $3)", [PF.juliana, P.METAS, vo], "modelo_invalido");
      await recusa("select public.salvar_rascunho($1, $2, 'despacho', 'Minuta', null, null, $3)", [PF.juliana, P.METAS, vo], "modelo_invalido");
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("marcadores da área", () => {
  it("integridade por área: nome único, marcador de outra área recusado também pela chave composta", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.juliana);
      const m = (await um("select public.criar_marcador($1, 'Urgente', 'vermelho') as id", [PF.juliana])).id;
      await recusa("select public.criar_marcador($1, ' urgente ', 'azul')", [PF.juliana], "marcador_repetido");
      await falha("select public.criar_marcador($1, 'Outra', 'rosa')", [PF.juliana], "22P02"); // fora da paleta
      await quem(U.roberto);
      await recusa("select public.marcar($1, $2, $3)", [PF.roberto, P.MANUTENCAO, m], "sem_permissao");
      await recusa("select public.marcar($1, $2, $3)", [PF.roberto, P.METAS, m], "sem_permissao");
      expect(await q("select * from public.marcadores($1)", [PF.roberto])).toEqual([]);
      // A chave (marcador, área) impede marcação com marcador de outra área mesmo por fora das funções.
      await expect(
        banco("insert into processo_marcador (entidade_id, processo_id, area_id, marcador_id) values ($1, $2, $3, $4)", [
          ID.entidade.HMTJ, P.MANUTENCAO, A.HEAL_GEFIN, m,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      await quem(U.marta, PF.marta); // administração sem área: sem marcadores
      await recusa("select public.criar_marcador($1, 'Adm', 'azul')", [PF.marta], "sem_area");
    });
  });

  it("vários marcadores por processo, cada um uma vez; histórico guarda nome e cor do momento", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const a = (await um("select public.criar_marcador($1, 'Urgente', 'vermelho') as id", [PF.juliana])).id;
      const b = (await um("select public.criar_marcador($1, 'Aguardando', 'amarelo') as id", [PF.juliana])).id;
      await um("select public.marcar($1, $2, $3, 'ver hoje')", [PF.juliana, P.METAS, a]);
      await um("select public.marcar($1, $2, $3, 'ver hoje')", [PF.juliana, P.METAS, a]); // sem mudança: nada novo
      await um("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, b]);
      await um("select public.marcar($1, $2, $3, 'ver amanhã')", [PF.juliana, P.METAS, a]);
      // Uma linha por processo, marcadores agrupados (em ordem de nome).
      const linhas = await q("select processo_id, marcadores from public.marcacoes($1, $2)", [PF.juliana, [P.METAS]]);
      expect(linhas.length).toBe(1);
      expect(linhas[0].processo_id).toBe(P.METAS);
      expect((linhas[0].marcadores as Record<string, unknown>[]).map(({ nome, cor, texto }) => ({ nome, cor, texto }))).toEqual([
        { nome: "Aguardando", cor: "amarelo", texto: null },
        { nome: "Urgente", cor: "vermelho", texto: "ver amanhã" },
      ]);
      expect((await q("select nome, em_uso from public.marcadores($1)", [PF.juliana]))).toEqual([
        { nome: "Aguardando", em_uso: 1 },
        { nome: "Urgente", em_uso: 1 },
      ]);
      // Renomear e desativar: o histórico continua com o nome antigo; as marcações atuais saem.
      await um("select public.alterar_marcador($1, $2, 'Prioridade', 'roxo')", [PF.juliana, a]);
      await um("select public.ativar_marcador($1, $2, false)", [PF.juliana, a]);
      await recusa("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, a], "marcador_inativo");
      expect((await q("select m->>'nome' as nome from public.marcacoes($1, $2), jsonb_array_elements(marcadores) m", [PF.juliana, [P.METAS]])).map((r) => r.nome)).toEqual(["Aguardando"]);
      expect((await q("select nome, ativo from public.marcadores($1, true)", [PF.juliana]))).toEqual([
        { nome: "Aguardando", ativo: true },
        { nome: "Prioridade", ativo: false },
      ]);
      await um("select public.desmarcar($1, $2, $3)", [PF.juliana, P.METAS, b]);
      const hist = await q("select evento, nome, cor, texto from public.historico_marcadores($1, $2)", [PF.juliana, P.METAS]);
      expect(hist).toEqual([
        { evento: "desmarcado", nome: "Aguardando", cor: "amarelo", texto: null },
        { evento: "marcador_desativado", nome: "Prioridade", cor: "roxo", texto: "ver amanhã" },
        { evento: "texto_alterado", nome: "Urgente", cor: "vermelho", texto: "ver amanhã" },
        { evento: "marcado", nome: "Aguardando", cor: "amarelo", texto: null },
        { evento: "marcado", nome: "Urgente", cor: "vermelho", texto: "ver hoje" },
      ]);
      // Reativar volta a permitir marcar.
      await um("select public.ativar_marcador($1, $2, true)", [PF.juliana, a]);
      await um("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, a]);
    });
  });

  it("marcações e histórico ficam restritos à área", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.juliana);
      const a = (await um("select public.criar_marcador($1, 'Urgente', 'vermelho') as id", [PF.juliana])).id;
      await um("select public.marcar($1, $2, $3)", [PF.juliana, P.METAS, a]);
      await quem(U.carlos); // diretoria vê o processo, mas não os marcadores da GEMOD
      expect(await q("select * from public.marcacoes($1, $2)", [PF.carlos, [P.METAS]])).toEqual([]);
      expect(await q("select * from public.historico_marcadores($1, $2)", [PF.carlos, P.METAS])).toEqual([]);
      await quem(U.bianca);
      expect(await q("select * from public.marcacoes($1, $2)", [PF.bianca, [P.METAS]])).toEqual([]);
      await recusa("select * from public.historico_marcadores($1, $2)", [PF.bianca, P.METAS], "sem_area");
      await falha("select * from processo_marcador", [], "42501");
      await expect(banco("delete from marcador_evento")).rejects.toMatchObject({ hint: "historico_imutavel" });
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("anotação da área", () => {
  it("uma por área e processo, com versão; edição concorrente e remoção conferem a versão", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const n1 = (await um("select public.salvar_anotacao($1, $2, 'Ligar para a SES', true) as r", [PF.juliana, P.METAS])).r;
      expect(n1.versao).toBe(1);
      // Outra aba abriu sem anotação e tenta criar de novo.
      await recusa("select public.salvar_anotacao($1, $2, 'Outra')", [PF.juliana, P.METAS], "anotacao_alterada");
      const n2 = (await um("select public.salvar_anotacao($1, $2, 'Ligado; aguardar', false, $3, 1) as r", [PF.juliana, P.METAS, n1.id])).r;
      expect(n2).toEqual({ id: n1.id, versao: 2 });
      await recusa("select public.salvar_anotacao($1, $2, 'Velha', false, $3, 1)", [PF.juliana, P.METAS, n1.id], "anotacao_alterada");
      expect(await q("select texto, prioridade, versao, criado_nome, atualizado_nome from public.anotacoes($1, $2)", [PF.juliana, [P.METAS]])).toEqual([
        { texto: "Ligado; aguardar", prioridade: false, versao: 2, criado_nome: "Juliana Costa", atualizado_nome: "Juliana Costa" },
      ]);
      await recusa("select public.remover_anotacao($1, $2, 1)", [PF.juliana, n1.id], "anotacao_alterada");
      await um("select public.remover_anotacao($1, $2, 2)", [PF.juliana, n1.id]);
      expect(await q("select * from public.anotacoes($1, $2)", [PF.juliana, [P.METAS]])).toEqual([]);
      // Removida em outra aba: gravar a versão antiga avisa.
      await recusa("select public.salvar_anotacao($1, $2, 'x', false, $3, 2)", [PF.juliana, P.METAS, n1.id], "anotacao_alterada");
    });
  });

  it("nunca no andamento, nem para outras áreas, administração sem área ou monitor", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const antes = (await um("select count(*)::int as n from andamento where processo_id = $1", [P.METAS])).n;
      const n = (await um("select public.salvar_anotacao($1, $2, 'Recado interno') as r", [PF.juliana, P.METAS])).r;
      expect((await um("select count(*)::int as n from andamento where processo_id = $1", [P.METAS])).n).toBe(antes);
      await falha("select * from anotacao", [], "42501");
      for (const [usuario, perfil] of [[U.carlos, PF.carlos], [U.marta, PF.marta], [U.bianca, PF.bianca]] as const) {
        await quem(usuario, perfil);
        expect(await q("select * from public.anotacoes($1, $2)", [perfil, [P.METAS]])).toEqual([]);
      }
      await quem(U.carlos);
      await recusa("select public.remover_anotacao($1, $2, 1)", [PF.carlos, n.id], "sem_permissao");
      await quem(U.roberto);
      await recusa("select public.salvar_anotacao($1, $2, 'x')", [PF.roberto, P.METAS], "sem_permissao");
    });
  });

  it("continua quando o processo sai da área e volta", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.juliana);
      await um("select public.salvar_anotacao($1, $2, 'Guardar')", [PF.juliana, P.METAS]);
      await um("select public.concluir_na_area($1, $2)", [PF.juliana, P.METAS]);
      expect((await q("select texto from public.anotacoes($1, $2)", [PF.juliana, [P.METAS]])).map((r) => r.texto)).toEqual(["Guardar"]);
      // Reaberto na área: a anotação está lá.
      await banco("update processo_area set aberta = true, fechada_em = null where processo_id = $1 and area_id = $2", [P.METAS, A.HEAL_GEMOD]);
      expect((await q("select texto from public.anotacoes($1, $2)", [PF.juliana, [P.METAS]])).map((r) => r.texto)).toEqual(["Guardar"]);
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("relacionar processos", () => {
  const andamentos = async (processo: string, acao: string) =>
    (await q("select detalhe from andamento where processo_id = $1 and acao = $2 order by criado_em, ordem", [processo, acao])).map(
      (r) => r.detalhe as { nup: string },
    );

  it("registra nos dois processos, sem duplicata invertida, e permite relacionar de novo depois de desfazer", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.carlos); // diretoria da HEAL: vê todos os da unidade; MANUTENCAO e INVENTARIO abertos na DIR
      const nups = Object.fromEntries((await q("select id, nup from processo")).map((r) => [r.id, r.nup]));
      const r1 = (await um("select public.relacionar($1, $2, $3) as id", [PF.carlos, P.MANUTENCAO, P.INVENTARIO])).id;
      expect(await andamentos(P.MANUTENCAO, "relacionado")).toEqual([{ nup: nups[P.INVENTARIO] }]);
      expect(await andamentos(P.INVENTARIO, "relacionado")).toEqual([{ nup: nups[P.MANUTENCAO] }]);
      await recusa("select public.relacionar($1, $2, $3)", [PF.carlos, P.INVENTARIO, P.MANUTENCAO], "ja_relacionado");
      await recusa("select public.relacionar($1, $2, $2)", [PF.carlos, P.MANUTENCAO], "relacionamento_invalido");
      expect((await q("select outro_id, com_acesso from public.relacionados($1, $2)", [PF.carlos, P.INVENTARIO]))).toEqual([
        { outro_id: P.MANUTENCAO, com_acesso: true },
      ]);

      await um("select public.desfazer_relacionamento($1, $2)", [PF.carlos, r1]);
      await recusa("select public.desfazer_relacionamento($1, $2)", [PF.carlos, r1], "relacionamento_desfeito");
      expect((await andamentos(P.MANUTENCAO, "relacionamento_desfeito")).length).toBe(1);
      expect((await andamentos(P.INVENTARIO, "relacionamento_desfeito")).length).toBe(1);
      expect(await q("select * from public.relacionados($1, $2)", [PF.carlos, P.MANUTENCAO])).toEqual([]);
      const r2 = (await um("select public.relacionar($1, $2, $3) as id", [PF.carlos, P.INVENTARIO, P.MANUTENCAO])).id;
      expect(r2).not.toBe(r1);
      // O vínculo antigo fica registrado; não se apaga nem se altera, só se desfaz uma vez.
      const pares = await banco("select id, desfeito_em is not null as desfeito from processo_relacionado order by criado_em, desfeito_em nulls last");
      expect(pares.rows).toEqual([{ id: r1, desfeito: true }, { id: r2, desfeito: false }]);
      await expect(banco("delete from processo_relacionado where id = $1", [r1])).rejects.toMatchObject({ hint: "registro_imutavel" });
      await expect(banco("update processo_relacionado set desfeito_em = null, desfeito_area_id = null where id = $1", [r1])).rejects.toMatchObject({
        hint: "registro_imutavel",
      });
      await falha("select * from processo_relacionado", [], "42501");
    });
  });

  it("exige ver os dois processos e ter o de origem aberto na área", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      // METAS passou pela DIR (ciência), mas a linha está fechada.
      await recusa("select public.relacionar($1, $2, $3)", [PF.carlos, P.METAS, P.MANUTENCAO], "nao_aberto_na_area");
      await recusa("select public.relacionar($1, $2, $3)", [PF.carlos, P.MANUTENCAO, P.REGULACAO], "sem_permissao"); // HCRI
      await recusa("select public.relacionar($1, $2, $3)", [PF.carlos, P.MANUTENCAO, P.FAUR], "sem_permissao"); // outra entidade
      await quem(U.roberto); // GEFIN não vê METAS
      await recusa("select public.relacionar($1, $2, $3)", [PF.roberto, P.MANUTENCAO, P.METAS], "sem_permissao");
      expect((await um("select public.processo_por_nup($1, (select nup from processo where id = $2)) as id", [PF.roberto, P.CUSTEIO])).id).toBe(P.CUSTEIO);
      await quem(U.marta, PF.marta); // administração sem área consulta, não relaciona
      await recusa("select public.relacionar($1, $2, $3)", [PF.marta, P.MANUTENCAO, P.METAS], "sem_area");
      await quem(U.bianca);
      await recusa("select public.relacionar($1, $2, $3)", [PF.bianca, P.MANUTENCAO, P.METAS], "sem_area");
    });
  });

  it("quem não vê o outro processo só enxerga o NUP e não desfaz o vínculo", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.carlos);
      const nupMetas = (await um("select nup from processo where id = $1", [P.METAS])).nup;
      const r = (await um("select public.relacionar($1, $2, $3) as id", [PF.carlos, P.MANUTENCAO, P.METAS])).id;
      await quem(U.roberto);
      // Linha inteira: sem acesso, nada além do NUP (nem id do vínculo, id do processo, data ou área).
      expect(await q("select * from public.relacionados($1, $2)", [PF.roberto, P.MANUTENCAO])).toEqual([
        { id: null, outro_id: null, nup: nupMetas, com_acesso: false, assunto: null, concluido_em: null, prazo: null, criado_em: null, area_caminho: null },
      ]);
      // Quem relacionou e vê os dois continua vendo tudo.
      await quem(U.carlos);
      expect(await um("select * from public.relacionados($1, $2)", [PF.carlos, P.MANUTENCAO])).toMatchObject({
        id: r, outro_id: P.METAS, com_acesso: true, area_caminho: expect.stringContaining("HEAL"),
      });
      await quem(U.roberto);
      expect((await um("select public.processo_por_nup($1, $2) as id", [PF.roberto, nupMetas])).id).toBeNull();
      // O andamento do processo que Roberto vê registra o evento (data, autor e área: auditoria do
      // próprio processo) e o NUP do outro, mas nenhum identificador do vínculo ou do outro processo.
      const evento = await um("select detalhe from andamento where processo_id = $1 and acao = 'relacionado'", [P.MANUTENCAO]);
      expect(evento.detalhe).toEqual({ nup: nupMetas });
      expect(JSON.stringify(evento.detalhe)).not.toContain(r);
      expect(JSON.stringify(evento.detalhe)).not.toContain(P.METAS);
      await recusa("select public.desfazer_relacionamento($1, $2)", [PF.roberto, r], "sem_permissao");
      await recusa("select * from public.relacionados($1, $2)", [PF.roberto, P.METAS], "sem_permissao");
      // Restrições da tabela: mesma entidade e par ordenado.
      await expect(
        banco("insert into processo_relacionado (entidade_id, processo_a, processo_b, criado_area_id) values ($1, $2, $3, $4)", [
          ID.entidade.HMTJ, P.METAS, P.FAUR, A.HEAL_DIR,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        banco("insert into processo_relacionado (entidade_id, processo_a, processo_b, criado_area_id) values ($1, $2, $3, $4)", [
          ID.entidade.HMTJ, P.MANUTENCAO, P.METAS, A.HEAL_DIR,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      // Dois vínculos ativos do mesmo par (corrida entre duas pessoas) esbarram no índice único.
      await expect(
        banco("insert into processo_relacionado (entidade_id, processo_a, processo_b, criado_area_id) values ($1, $2, $3, $4)", [
          ID.entidade.HMTJ, P.METAS, P.MANUTENCAO, A.HEAL_DIR,
        ]),
      ).rejects.toMatchObject({ code: "23505" });
    });
  });
});

// ------------------------------------------------------------------------------------------------
describe("acompanhamento especial", () => {
  it("grupos da área: renomear, desativar e manter as associações", async () => {
    await cenario(async (quem, banco) => {
      await quem(U.juliana);
      const g = (await um("select public.criar_grupo_acompanhamento($1, 'Auditoria') as id", [PF.juliana])).id;
      await recusa("select public.criar_grupo_acompanhamento($1, 'auditoria')", [PF.juliana], "grupo_repetido");
      await um("select public.acompanhar($1, $2, $3, 'TCE pediu')", [PF.juliana, P.METAS, g]);
      await um("select public.acompanhar($1, $2, $3, 'TCE pediu de novo')", [PF.juliana, P.METAS, g]); // atualiza, não duplica
      await um("select public.alterar_grupo_acompanhamento($1, $2, 'Auditoria TCE', false)", [PF.juliana, g]);
      expect(await q("select grupo_nome, grupo_ativo, observacao from public.acompanhamentos($1)", [PF.juliana])).toEqual([
        { grupo_nome: "Auditoria TCE", grupo_ativo: false, observacao: "TCE pediu de novo" },
      ]);
      await recusa("select public.acompanhar($1, $2, $3)", [PF.juliana, P.METAS, g], "grupo_inativo");
      await quem(U.roberto);
      await recusa("select public.acompanhar($1, $2, $3)", [PF.roberto, P.MANUTENCAO, g], "sem_permissao");
      expect(await q("select * from public.grupos_acompanhamento($1)", [PF.roberto])).toEqual([]);
      await expect(
        banco("insert into acompanhamento (entidade_id, area_id, processo_id, grupo_id) values ($1, $2, $3, $4)", [
          ID.entidade.HMTJ, A.HEAL_GEFIN, P.MANUTENCAO, g,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      await falha("select * from acompanhamento", [], "42501");
    });
  });

  it("não amplia acesso: some (inclusive da contagem) quando a área deixa de ver o processo", async () => {
    await cenario(async (quem, banco) => {
      // A GEMOD passa a ver MANUTENCAO só por um retorno programado pendente.
      const { rows } = await banco(
        "insert into retorno_programado (entidade_id, processo_id, area_origem_id, area_destino_id, data) values ($1, $2, $3, $4, privado.hoje() + 3) returning id",
        [ID.entidade.HMTJ, P.MANUTENCAO, A.HEAL_DIR, A.HEAL_GEMOD],
      );
      await quem(U.juliana);
      expect(await visiveis()).toEqual(expect.arrayContaining([P.MANUTENCAO]));
      await um("select public.acompanhar($1, $2)", [PF.juliana, P.MANUTENCAO]);
      await um("select public.salvar_anotacao($1, $2, 'Seguir')", [PF.juliana, P.MANUTENCAO]);
      const m = (await um("select public.criar_marcador($1, 'Seguir', 'azul') as id", [PF.juliana])).id;
      await um("select public.marcar($1, $2, $3)", [PF.juliana, P.MANUTENCAO, m]);
      const linha = await um("select abertas, retornos from public.acompanhamentos($1, $2)", [PF.juliana, P.MANUTENCAO]);
      expect(linha.retornos).toBe(2);
      expect(linha.abertas).toEqual(expect.arrayContaining(["HMTJ/HEAL/GEFIN"]));
      expect((await q("select * from public.acompanhamentos($1)", [PF.juliana])).length).toBe(1);

      await banco("update retorno_programado set situacao = 'cancelado', encerrado_em = now() where id = $1", [rows[0].id]);
      expect(await visiveis()).not.toContain(P.MANUTENCAO);
      expect(await q("select * from public.acompanhamentos($1)", [PF.juliana])).toEqual([]);
      expect(await q("select * from public.anotacoes($1, $2)", [PF.juliana, [P.MANUTENCAO]])).toEqual([]);
      expect(await q("select * from public.marcacoes($1, $2)", [PF.juliana, [P.MANUTENCAO]])).toEqual([]);
      expect((await um("select public.contar_anotacoes_prioritarias($1) as n", [PF.juliana])).n).toBe(0);
      expect((await um("select em_uso from public.marcadores($1)", [PF.juliana])).em_uso).toBe(0);
      await recusa("select public.acompanhar($1, $2)", [PF.juliana, P.MANUTENCAO], "sem_permissao");
      // O registro continua guardado (se o acesso voltar, reaparece), e a área pode deixar de acompanhar.
      await um("select public.deixar_de_acompanhar($1, $2)", [PF.juliana, P.MANUTENCAO]);
      expect((await banco("select count(*)::int as n from acompanhamento where processo_id = $1", [P.MANUTENCAO])).rows[0].n).toBe(0);
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Revisão do PR #5: o perfil passado à função precisa ser o perfil em uso (cabeçalho), em leitura
// e escrita, inclusive quando é um perfil da própria pessoa.
describe("perfil passado às funções = perfil em uso", () => {
  const chamadas: [string, (perfil: string) => unknown[]][] = [
    ["select public.ler_documento($2, $3, $1)", (p) => [p, P.METAS, ID.documento.OFICIO_METAS]],
    ["select * from public.minutas($1, $2)", (p) => [p, P.METAS]],
    ["select * from public.modelos($1)", (p) => [p]],
    ["select public.aplicar_modelo($1, $2, $3)", (p) => [p, P.METAS, MOD.ENCAMINHAMENTO]],
    ["select * from public.relacionados($1, $2)", (p) => [p, P.METAS]],
    ["select public.processo_por_nup($1, (select nup from processo where id = $2))", (p) => [p, P.METAS]],
    ["select public.relacionar($1, $2, $3)", (p) => [p, P.METAS, P.ESCALA]],
    ["select * from public.anotacoes($1, $2)", (p) => [p, [P.METAS]]],
    ["select public.salvar_anotacao($1, $2, 'Recado')", (p) => [p, P.METAS]],
    ["select * from public.marcadores($1)", (p) => [p]],
    ["select * from public.marcacoes($1, $2)", (p) => [p, [P.METAS]]],
    ["select * from public.acompanhamentos($1)", (p) => [p]],
    ["select public.despachar($1, $2, 'Texto do despacho')", (p) => [p, P.METAS]],
  ];

  it("quem tem dois perfis e não informa o perfil em uso é recusado em todas as funções", async () => {
    await cenario(async (quem, banco) => {
      const outro = await novoPerfil(banco, U.juliana, ID.entidade.HMTJ, ID.unidade.HEAL, A.HEAL_GEFIN, "Juliana Costa");
      await quem(U.juliana, null);
      for (const [sql, params] of chamadas) await recusa(sql, params(PF.juliana), "perfil_nao_selecionado");
      // Com o outro perfil no cabeçalho, usar o da GEMOD é ação em área que não a selecionada.
      await quem(U.juliana, outro);
      for (const [sql, params] of chamadas) await recusa(sql, params(PF.juliana), "perfil_divergente");
      // Com o perfil certo no cabeçalho, funciona.
      await quem(U.juliana, PF.juliana);
      expect(await q("select * from public.minutas($1, $2)", [PF.juliana, P.METAS])).toEqual([]);
      expect((await um("select public.ler_documento($2, $3, $1) as d", [PF.juliana, P.METAS, ID.documento.OFICIO_METAS])).d).toBeTruthy();
    });
  });

  it("administração com dois perfis (Marta) sem cabeçalho não lê documento nem busca NUP com o próprio perfil", async () => {
    await cenario(async (quem) => {
      await quem(U.marta, null);
      await recusa("select public.ler_documento($2, $3, $1)", [PF.marta, P.METAS, ID.documento.OFICIO_METAS], "perfil_nao_selecionado");
      await recusa("select public.processo_por_nup($1, 'LIA-2026.000412')", [PF.marta], "perfil_nao_selecionado");
      await recusa("select * from public.modelos($1)", [PF.marta_direx], "perfil_nao_selecionado");
      await quem(U.marta, PF.marta_direx);
      await recusa("select public.ler_documento($2, $3, $1)", [PF.marta, P.METAS, ID.documento.OFICIO_METAS], "perfil_divergente");
    });
  });

  it("quem tem um perfil só continua funcionando sem cabeçalho", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto, null);
      expect(await q("select * from public.relacionados($1, $2)", [PF.roberto, P.MANUTENCAO])).toEqual([]);
      expect(await q("select * from public.anotacoes($1, $2)", [PF.roberto, [P.MANUTENCAO]])).toEqual([]);
    });
  });
});

// ------------------------------------------------------------------------------------------------
// Revisão do PR #5: listas acima do limite de 1.000 linhas do PostgREST se paginam no banco.
// Insere mais de 1.000 registros: no runner do CI leva de 3 a 5 s; margem própria para não falhar por lentidão.
describe("listas grandes (mais de 1.000 registros)", { timeout: 20_000 }, () => {
  const N = 1105;
  /** N processos da HEAL abertos na GEMOD (recebidos), com NUP LIA-2099.000001… */
  async function muitos(banco: Banco) {
    await banco(
      `insert into processo (id, entidade_id, nup, tipo, assunto, orgao_id, unidade_id, recebido_em, prazo, prazo_tipo, prazo_dias)
       select ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, 'LIA-2099.' || lpad(n::text, 6, '0'),
              'Solicitação de informações', 'Demanda fictícia ' || n, $2, $3, current_date, current_date + 10, 'corridos', 10
       from generate_series(1, $4::int) n`,
      [ID.entidade.HMTJ, ID.orgao.GEMOD, ID.unidade.HEAL, N],
    );
    await banco(
      `insert into processo_area (processo_id, entidade_id, area_id, papel)
       select ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $1, $2, 'providencias' from generate_series(1, $3::int) n`,
      [ID.entidade.HMTJ, A.HEAL_GEMOD, N],
    );
  }
  const idDe = (n: number) => `7e000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  it("Controle filtrado por marcador conta e pagina no banco até a última página", async () => {
    await cenario(async (quem, banco) => {
      await muitos(banco);
      await quem(U.juliana);
      const m = (await um("select public.criar_marcador($1, 'Lote', 'azul') as id", [PF.juliana])).id;
      await banco(
        `insert into processo_marcador (entidade_id, processo_id, area_id, marcador_id, marcado_por)
         select $1, ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $2, $3, $4 from generate_series(1, $5::int) n`,
        [ID.entidade.HMTJ, A.HEAL_GEMOD, m, U.juliana, N],
      );
      // Um processo da área sem o marcador não entra.
      const total = (await um("select count(*)::int as n from public.controle_com_marcador($1, $2) where area_id = $3", [PF.juliana, m, A.HEAL_GEMOD])).n;
      expect(total).toBe(N);
      // Última página (50 por página, como o app), na ordem do app: recebida_em desc nulls first, nup.
      const ultima = await q(
        "select nup from public.controle_com_marcador($1, $2) where area_id = $3 order by recebida_em desc nulls first, nup offset $4 limit 50",
        [PF.juliana, m, A.HEAL_GEMOD, Math.floor((N - 1) / 50) * 50],
      );
      expect(ultima.map((r) => r.nup)).toEqual(Array.from({ length: N % 50 }, (_, i) => `LIA-2099.${String(N - (N % 50) + i + 1).padStart(6, "0")}`));
      // Marcador de outra área não filtra nada para quem não é da área (nem revela a lista).
      await quem(U.roberto);
      expect((await um("select count(*)::int as n from public.controle_com_marcador($1, $2)", [PF.roberto, m])).n).toBe(0);
    });
  });

  it("marcações e anotações vêm só dos processos pedidos (a página), no máximo 200", async () => {
    await cenario(async (quem, banco) => {
      await muitos(banco);
      await quem(U.juliana);
      const m = (await um("select public.criar_marcador($1, 'Lote', 'azul') as id", [PF.juliana])).id;
      await banco(
        `insert into processo_marcador (entidade_id, processo_id, area_id, marcador_id, marcado_por)
         select $1, ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $2, $3, $4 from generate_series(1, $5::int) n`,
        [ID.entidade.HMTJ, A.HEAL_GEMOD, m, U.juliana, N],
      );
      await banco(
        `insert into anotacao (entidade_id, processo_id, area_id, texto, prioridade, criado_nome, atualizado_nome)
         select $1, ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $2, 'Nota ' || n, n % 2 = 0, 'Juliana Costa', 'Juliana Costa'
         from generate_series(1, $3::int) n`,
        [ID.entidade.HMTJ, A.HEAL_GEMOD, N],
      );
      const pagina = [idDe(N), idDe(N - 1)];
      expect((await q("select processo_id from public.marcacoes($1, $2) order by processo_id", [PF.juliana, pagina])).map((r) => r.processo_id)).toEqual(
        [...pagina].sort(),
      );
      expect((await q("select texto from public.anotacoes($1, $2) order by texto", [PF.juliana, pagina])).map((r) => r.texto)).toEqual([
        `Nota ${N - 1}`,
        `Nota ${N}`,
      ]);
      const grande = Array.from({ length: 201 }, (_, i) => idDe(i + 1));
      await recusa("select * from public.marcacoes($1, $2)", [PF.juliana, grande], "lista_grande");
      await recusa("select * from public.anotacoes($1, $2)", [PF.juliana, grande], "lista_grande");
      // O alerta conta todas as prioritárias da área no banco (não só as de uma página).
      expect((await um("select public.contar_anotacoes_prioritarias($1) as n", [PF.juliana])).n).toBe(Math.floor(N / 2));
    });
  });

  it("página cheia com muitos marcadores por processo: nenhum marcador some no limite da API", async () => {
    await cenario(async (quem, banco) => {
      await muitos(banco);
      await quem(U.juliana);
      const marcadores: string[] = [];
      for (let i = 1; i <= 11; i++) {
        marcadores.push((await um("select public.criar_marcador($1, $2, 'azul') as id", [PF.juliana, `Lote ${String(i).padStart(2, "0")}`])).id);
      }
      // 100 processos na tela (duas colunas de 50) × 11 marcadores = 1.100 marcações.
      await banco(
        `insert into processo_marcador (entidade_id, processo_id, area_id, marcador_id, marcado_por)
         select $1, ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $2, m, $3
         from generate_series(1, 100) n, unnest($4::uuid[]) m`,
        [ID.entidade.HMTJ, A.HEAL_GEMOD, U.juliana, marcadores],
      );
      const pagina = Array.from({ length: 100 }, (_, i) => idDe(i + 1));
      // Simula o max_rows de 1.000 do PostgREST sobre o resultado da função.
      const linhas = await q("select processo_id, marcadores from public.marcacoes($1, $2) limit 1000", [PF.juliana, pagina]);
      expect(linhas.length).toBe(100);
      const todas = linhas.flatMap((l) => (l.marcadores as { marcador_id: string }[]).map((m) => m.marcador_id));
      expect(todas.length).toBe(1100);
      expect(new Set(todas).size).toBe(11);
      expect(linhas.every((l) => (l.marcadores as unknown[]).length === 11)).toBe(true);
    });
  });

  it("acompanhamento especial pagina no banco até a última página, em ordem estável", async () => {
    await cenario(async (quem, banco) => {
      await muitos(banco);
      await banco(
        `insert into acompanhamento (entidade_id, area_id, processo_id, criado_por)
         select $1, $2, ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, $3 from generate_series(1, $4::int) n`,
        [ID.entidade.HMTJ, A.HEAL_GEMOD, U.juliana, N],
      );
      await quem(U.juliana);
      expect((await um("select count(*)::int as n from public.acompanhamentos($1)", [PF.juliana])).n).toBe(N);
      const ultima = await q(
        "select nup from public.acompanhamentos($1) order by grupo_nome nulls first, prazo nulls last, nup, processo_id offset $2 limit 50",
        [PF.juliana, Math.floor((N - 1) / 50) * 50],
      );
      expect(ultima.length).toBe(N % 50);
      expect(ultima.at(-1)?.nup).toBe(`LIA-2099.${String(N).padStart(6, "0")}`);
    });
  });
});
