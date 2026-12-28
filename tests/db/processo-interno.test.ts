import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Mega pacote (decisões do Rafael, 27/12/2026): processo interno sem órgão nem número, prazo
// opcional; número do processo no ente como principal (LIA por trás); ofício que cai num processo
// existente (juntada) e sugestão do processo sem IA; protocolo por Unidade; Ente Público com
// organograma e Unidade vinculada. Dados fictícios; tudo numa transação desfeita.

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
const HCRI_DIR_USUARIO = "50000000-0000-4000-8000-000000000013"; // diretor do HCRI (seed, fictício)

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

const INICIAR = "select public.iniciar_processo($1, $2, 'Solicitação de informações', 'Compra de insumos fictícios', null, $3, $4, $5, null) as id";
const SIMULAR = `select public.simular_mensagem($1, $2, $3, 'Remetente Fictício', 'remetente@orgao.liame.test', 'Ofício fictício',
  $4, $5, $6) as id`;
const AUTUAR_MSG = `select public.autuar_mensagem($1, $2, $3, null, 'Solicitação de informações', 'Assunto da mensagem', null,
  null, 'corridos', 10, null, $4::uuid[], null) as id`;

describe("processo interno", () => {
  it("nasce na área de quem cria, sem órgão nem número, com prazo opcional; o LIA continua", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const id = (await c.query(INICIAR, [PF.juliana, HEAL, null, null, null])).rows[0].id as string;
      const p = (await dono("select nup, orgao_id, numero_documento, prazo, prazo_tipo, numero_ente from processo where id = $1", [id]))[0];
      expect(p).toMatchObject({ orgao_id: null, numero_documento: null, prazo: null, prazo_tipo: null, numero_ente: null });
      expect(p.nup).toMatch(/^LIA-\d{4}\.\d{6}$/);
      // Na caixa de quem criou (Gerados), aberto para providências; nenhuma outra área recebeu.
      const areas = await dono("select area_id, papel, aberta, origem from processo_area where processo_id = $1", [id]);
      expect(areas).toEqual([{ area_id: A.HEAL_GEMOD, papel: "providencias", aberta: true, origem: "gerado" }]);
      // Sem órgão, o processo aparece nas visões (junção com órgão é opcional) e o número é o LIA.
      const v = (await c.query("select numero, orgao_sigla from vw_controle where id = $1 and area_id = $2", [id, A.HEAL_GEMOD])).rows[0];
      expect(v).toEqual({ numero: p.nup, orgao_sigla: null });
      // Com prazo: em dias ou data fixa.
      const comPrazo = (await c.query(INICIAR, [PF.juliana, HEAL, "corridos", 5, null])).rows[0].id;
      expect((await dono("select prazo_dias, prazo is not null as tem from processo where id = $1", [comPrazo]))[0]).toEqual({ prazo_dias: 5, tem: true });
      await recusa(INICIAR, [PF.juliana, HEAL, "corridos", 0, null], "prazo_invalido");
      await recusa(INICIAR, [PF.juliana, HEAL, "data_fixa", null, "2000-01-01"], "prazo_invalido");
      // Só na própria unidade.
      await recusa(INICIAR, [PF.juliana, ID.unidade.HCRI, null, null, null], "sem_permissao");
    });
  });

  it("número do processo no ente: vira o número principal, uma vez só, sem repetir na entidade", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const id = (await c.query(INICIAR, [PF.juliana, HEAL, null, null, null])).rows[0].id as string;
      const outro = (await c.query(INICIAR, [PF.juliana, HEAL, null, null, null])).rows[0].id as string;
      await c.query("select public.definir_numero_ente($1, $2, ' 00001-00000001/2027-11 ')", [PF.juliana, id]);
      expect((await c.query("select numero, numero_ente from vw_processo where id = $1", [id])).rows[0]).toEqual({
        numero: "00001-00000001/2027-11",
        numero_ente: "00001-00000001/2027-11",
      });
      await c.query("select public.definir_numero_ente($1, $2, '00001-00000001/2027-11')", [PF.juliana, id]); // o mesmo: nada muda
      await recusa("select public.definir_numero_ente($1, $2, '00002-00000002/2027-11')", [PF.juliana, id], "numero_ente_definido");
      await recusa("select public.definir_numero_ente($1, $2, '00001-00000001/2027-11')", [PF.juliana, outro], "processo_ente_existe");
      const hist = await dono("select acao::text, detalhe ->> 'numero' as n from andamento where processo_id = $1 and acao = 'numero_ente_definido'", [id]);
      expect(hist).toEqual([{ acao: "numero_ente_definido", n: "00001-00000001/2027-11" }]);
    });
  });
});

describe("ofício do ente: novo processo ou juntada", () => {
  it("iniciar a partir do ofício grava o número do ente; outro ofício com o mesmo número é recusado e vai para a juntada", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const m1 = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, "Ofício nº 10/2027", "Texto fictício do primeiro ofício.", "00009-00000009/2027-11"])).rows[0].id;
      const m2 = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, "Ofício nº 11/2027", "Texto fictício do segundo ofício.", "00009-00000009/2027-11"])).rows[0].id;
      // I7 do PR #35: ofício para a HEAL fica na HEAL. Protocolo da HEAL vazio: a Diretoria da HEAL trata.
      await quem(U.carlos);
      const id = (await c.query(AUTUAR_MSG, [PF.carlos, m1, HEAL, [A.HEAL_GEMOD]])).rows[0].id as string;
      const p = (await dono("select numero_ente, numero_documento, orgao_id from processo where id = $1", [id]))[0];
      expect(p).toEqual({ numero_ente: "00009-00000009/2027-11", numero_documento: "Ofício nº 10/2027", orgao_id: ID.orgao.SUPLAN });
      await recusa(AUTUAR_MSG, [PF.carlos, m2, HEAL, [A.HEAL_GEMOD]], "processo_ente_existe");
      // A sugestão encontra o processo pelo número do ente.
      const sug = (await c.query("select id, motivo from public.processos_para_juntar($1, $2)", [PF.carlos, m2])).rows;
      expect(sug).toEqual([{ id, motivo: "numero_ente" }]);
    });
  });

  it("juntada: documento entra nos autos, processo reabre no protocolo (mesmo concluído), quem já participou lê", async () => {
    await cenario(async (quem) => {
      await quem(U.juliana);
      const id = (await c.query(INICIAR, [PF.juliana, HEAL, null, null, null])).rows[0].id as string;
      const nup = (await dono("select nup from processo where id = $1", [id]))[0].nup as string;
      // Caso II: a resposta do ente cita o nosso número LIA (do rodapé) e traz o número do processo que o ente abriu.
      await quem(U.marta);
      const m = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, "Ofício nº 12/2027",
        `Em resposta ao ofício do processo ${nup}, encaminhamos as informações fictícias.`, "00010-00000010/2027-11"])).rows[0].id;
      await dono("update processo_area set aberta = false, fechada_em = now() where processo_id = $1", [id]);
      await dono("update processo set concluido_em = current_date where id = $1", [id]);
      await quem(U.carlos);
      expect((await c.query("select id, motivo from public.processos_para_juntar($1, $2)", [PF.carlos, m])).rows).toEqual([{ id, motivo: "nup_no_texto" }]);
      expect((await c.query("select public.juntar_mensagem($1, $2, $3) as r", [PF.carlos, m, id])).rows[0].r).toBe(id);
      const depois = (await dono("select concluido_em, numero_ente from processo where id = $1", [id]))[0];
      expect(depois).toEqual({ concluido_em: null, numero_ente: "00010-00000010/2027-11" });
      expect(await dono("select aberta, papel from processo_area where processo_id = $1 and area_id = $2", [id, A.HEAL_DIR])).toEqual([
        { aberta: true, papel: "providencias" },
      ]);
      expect(await dono("select situacao, juntada, processo_id from mensagem_entrada where id = $1", [m])).toEqual([
        { situacao: "iniciada", juntada: true, processo_id: id },
      ]);
      // Juliana já participou e não está com o processo aberto: lê o documento juntado e pode reabrir.
      await quem(U.juliana);
      const docs = (await c.query("select titulo from documento where processo_id = $1 and tipo = 'oficio_recebido'", [id])).rows;
      expect(docs).toEqual([{ titulo: "Ofício nº 12/2027" }]);
      await c.query("select public.reabrir($1, $2)", [PF.juliana, id]);
      // Mensagem já tratada não junta de novo.
      await quem(U.carlos);
      await recusa("select public.juntar_mensagem($1, $2, $3)", [PF.carlos, m, id], "mensagem_ja_tratada");
    });
  });

  it("juntada só em processo da mesma entidade; área sem protocolo não junta", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const m = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, null, "Texto fictício de um ofício qualquer.", null])).rows[0].id;
      const daFaur = (await dono("select id from processo where entidade_id = $1 limit 1", [ID.entidade.FAUR]))[0]?.id;
      await quem(U.carlos);
      if (daFaur) await recusa("select public.juntar_mensagem($1, $2, $3)", [PF.carlos, m, daFaur], "processo_invalido");
      await quem(U.juliana);
      const meu = (await c.query(INICIAR, [PF.juliana, HEAL, null, null, null])).rows[0].id;
      await recusa("select public.juntar_mensagem($1, $2, $3)", [PF.juliana, m, meu], "sem_permissao");
    });
  });
});

describe("protocolo por Unidade", () => {
  it("o protocolo da Unidade vê e trata só as mensagens dela; o Corporativo fica com as demais", async () => {
    await cenario(async (quem) => {
      await quem(U.marta);
      const paraHeal = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, null, "Texto fictício para a HEAL.", null])).rows[0].id;
      const paraHcri = (await c.query(SIMULAR, [HMTJ, ID.unidade.HCRI, ID.orgao.SUPLAN, null, "Texto fictício para o HCRI.", null])).rows[0].id;
      // Só pela função; área de outra unidade é recusada.
      await recusa("update unidade set caixa_protocolo_id = $2 where id = $1", [HEAL, A.HEAL_GEMOD], "sem_permissao");
      await recusa("select public.definir_protocolo_unidade($1, $2)", [HEAL, A.HCRI_GEMOD], "caixa_protocolo_unidade");
      expect((await c.query("select public.definir_protocolo_unidade($1, $2) as r", [HEAL, A.HEAL_GEMOD])).rows[0].r).toEqual({ ok: true });

      const lista = async () => ((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e?.itens ?? []).map((i: { id: string }) => i.id).sort();
      await quem(U.juliana); // GEMOD da HEAL: agora protocolo da HEAL
      expect(await lista()).toEqual([paraHeal]);
      expect((await c.query("select public.entrada_novas($1) as n", [HMTJ])).rows[0].n).toBe(1);
      await recusa("select public.abrir_mensagem($1, $2)", [HMTJ, paraHcri], "mensagem_invalida");
      await recusa("select public.marcar_nao_processo($1, $2, 'duplicada')", [PF.juliana, paraHcri], "sem_permissao");
      await c.query("select public.abrir_mensagem($1, $2)", [HMTJ, paraHeal]);
      // I7 do PR #35: o ofício do HCRI fica no HCRI (Protocolo vazio: a Diretoria do HCRI), nunca no
      // protocolo do Corporativo; a Diretoria Executiva não vê nenhum dos dois; a administração vê os dois.
      await quem(HCRI_DIR_USUARIO);
      expect(await lista()).toEqual([paraHcri]);
      await quem(U.marta, PF.marta_direx);
      expect(await lista()).toEqual([]);
      await quem(U.marta);
      expect(await lista()).toEqual([paraHeal, paraHcri].sort());
    });
  });
});

describe("I7 do PR #35: Diretoria e Protocolo em toda Unidade", () => {
  const protocoloDe = async (unidade: string | null) =>
    (await dono("select privado.protocolo_da_unidade($1, $2) as a", [HMTJ, unidade]))[0].a as string | null;
  const caixaProtocolo = async (unidade: string) => (await dono("select caixa_protocolo_id as a from unidade where id = $1", [unidade]))[0].a as string;

  it("toda Unidade e o Corporativo têm Diretoria e Protocolo, sem configurar à mão; criada pela administração ou pela equipe também; sem duplicar", async () => {
    await cenario(async (quem) => {
      const conferir = async (unidade: string) => {
        const caixas = await dono(
          `select a.e_diretoria as diretoria, a.id = u.caixa_protocolo_id as protocolo, a.nome
             from area a join unidade u on u.id = a.unidade_id
            where a.unidade_id = $1 and a.ativa and (a.e_diretoria or a.id = u.caixa_protocolo_id)
            order by a.e_diretoria desc`,
          [unidade],
        );
        expect(caixas).toEqual([
          { diretoria: true, protocolo: false, nome: expect.any(String) },
          { diretoria: false, protocolo: true, nome: "Protocolo" },
        ]);
      };
      for (const u of [ID.unidade.HEAL, ID.unidade.HCRI, ID.unidade.UPAN, ID.unidade.UPAS]) await conferir(u);
      const corp = await dono("select a.sigla, a.nome, a.unidade_id from entidade e join area a on a.id = e.caixa_protocolo_id where e.id = $1", [HMTJ]);
      expect(corp).toEqual([{ sigla: "PROTOCOLO", nome: "Protocolo", unidade_id: null }]);

      await quem(U.marta); // administração da entidade
      const pelaAdm = (await c.query("select public.criar_unidade($1, 'HNVA', 'Hospital novo fictício') as r", [HMTJ])).rows[0].r.id as string;
      await conferir(pelaAdm);
      await quem(EQUIPE, null, "aal2"); // equipe Liame (funil)
      const pelaEquipe = (await c.query("select public.criar_unidade($1, 'HNVB', 'Outro hospital fictício') as r", [HMTJ])).rows[0].r.id as string;
      await conferir(pelaEquipe);
      // Sem duplicar: chamar de novo devolve o mesmo Protocolo.
      expect((await dono("select privado.garantir_protocolo($1, $2) as a", [HMTJ, ID.unidade.HEAL]))[0].a).toBe(await caixaProtocolo(ID.unidade.HEAL));
      expect((await dono("select count(*)::int as n from area where unidade_id = $1 and nome = 'Protocolo'", [ID.unidade.HEAL]))[0].n).toBe(1);
    });
  });

  it("encaminhamento: Protocolo da Unidade; vazio, Diretoria da Unidade; vazia também, caixa máxima; nunca o protocolo do Corporativo; volta ao Protocolo quando tem alguém", async () => {
    await cenario(async (quem) => {
      const protHeal = await caixaProtocolo(ID.unidade.HEAL);
      const protCorp = (await dono("select caixa_protocolo_id as a from entidade where id = $1", [HMTJ]))[0].a as string;
      // Ofício para a entidade (HMTJ): protocolo do Corporativo (vazio, sobe para a Diretoria Executiva).
      expect(await protocoloDe(null)).toBe(A.DIREX);
      // Ofício para a HEAL: Protocolo da HEAL vazio → Diretoria da HEAL.
      expect(await protocoloDe(HEAL)).toBe(A.HEAL_DIR);
      // Roberto passa a atuar no Protocolo da HEAL: os ofícios seguintes vão para ele.
      const pr = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto no protocolo') returning id",
        [U.roberto, HMTJ, HEAL, protHeal]))[0].id as string;
      expect(await protocoloDe(HEAL)).toBe(protHeal);
      await quem(U.marta);
      const paraHeal = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, null, "Texto fictício para a HEAL.", null])).rows[0].id;
      const paraHmtj = (await c.query(SIMULAR, [HMTJ, null, ID.orgao.SUPLAN, null, "Texto fictício para a HMTJ.", null])).rows[0].id;
      const lista = async () => ((await c.query("select public.entrada($1) as e", [HMTJ])).rows[0].e?.itens ?? []).map((i: { id: string }) => i.id).sort();
      await quem(U.roberto, pr);
      expect(await lista()).toEqual([paraHeal]);
      await quem(U.carlos); // a Diretoria da HEAL não trata mais: o Protocolo tem alguém
      expect(await lista()).toEqual([]);
      await quem(U.marta, PF.marta_direx);
      expect(await lista()).toEqual([paraHmtj]);
      // Protocolo e Diretoria da HEAL sem ninguém: caixa máxima (regra existente), não o protocolo do Corporativo.
      await dono("update perfil set ativo = false where id in ($1, $2)", [pr, PF.carlos]);
      const r = (await dono("select motivo, efetiva from privado.resolver_caixas($1, array[$2]::uuid[])", [HMTJ, protHeal]))[0];
      expect(r.motivo).toBe("caixa_maxima");
      expect(await protocoloDe(HEAL)).toBe(r.efetiva);
      expect(await protocoloDe(HEAL)).not.toBe(protCorp);
    });
  });

  it("I5 da reauditoria: Protocolo ligado a uma gerência, vazio, vai direto à Diretoria (não passa pela gerência)", async () => {
    await cenario(async () => {
      const protHeal = await caixaProtocolo(ID.unidade.HEAL);
      // GEMOD tem gente (Juliana); a Diretoria da HEAL tem o Carlos.
      await dono("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEMOD, protHeal]);
      expect(await protocoloDe(ID.unidade.HEAL)).toBe(A.HEAL_DIR);
      expect(await protocoloDe(ID.unidade.HEAL)).not.toBe(A.HEAL_GEMOD);
    });
  });

  it("I3 da 2ª reauditoria: sem Diretoria ativa (reorganização), Protocolo vazio vai à caixa máxima, não à gerência acima dele", async () => {
    await cenario(async () => {
      const protHeal = await caixaProtocolo(ID.unidade.HEAL);
      await dono("update area set ligada_a_id = $1 where id = $2", [A.HEAL_GEMOD, protHeal]);
      // A Diretoria antiga sai (sem pessoas, desativada) e a nova ainda não existe.
      await dono("update perfil set ativo = false where area_id = $1", [A.HEAL_DIR]);
      // (A trava de processos abertos na área é desligada só para montar este estado intermediário.)
      await dono("set local session_replication_role = replica");
      await dono("update area set ativa = false where id = $1", [A.HEAL_DIR]);
      await dono("set local session_replication_role = origin");
      // A caixa máxima da HEAL passa a ser a Diretoria Executiva (Marta), como num organograma em troca.
      await dono("update unidade set caixa_maxima_id = $1 where id = $2", [A.DIREX, ID.unidade.HEAL]);
      expect(await protocoloDe(ID.unidade.HEAL)).toBe(A.DIREX);
      expect(await protocoloDe(ID.unidade.HEAL)).not.toBe(A.HEAL_GEMOD);
      // Ninguém em nenhum dos três degraus: sem destino (nulo), como antes.
      await dono("update perfil set ativo = false where area_id = $1", [A.DIREX]);
      expect(await protocoloDe(ID.unidade.HEAL)).toBeNull();
    });
  });

  it("juntada respeita a permissão: o protocolo da HEAL não acha nem junta processo do HCRI pelo número; acha os da HEAL; a administração acha todos", async () => {
    await cenario(async (quem) => {
      const protHeal = await caixaProtocolo(ID.unidade.HEAL);
      const pr = (await dono("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto no protocolo') returning id",
        [U.roberto, HMTJ, HEAL, protHeal]))[0].id as string;
      const nups = Object.fromEntries((await dono("select id, nup from processo where id in ($1, $2)", [ID.processo.REGULACAO, ID.processo.METAS])).map((x) => [x.id, x.nup]));
      const doHcri = nups[ID.processo.REGULACAO] as string;
      const daHeal = nups[ID.processo.METAS] as string;
      await quem(U.marta);
      const m = (await c.query(SIMULAR, [HMTJ, HEAL, ID.orgao.SUPLAN, null, `Ofício fictício que cita ${doHcri} e ${daHeal}.`, null])).rows[0].id;
      await quem(U.roberto, pr);
      expect((await c.query("select id from public.processos_para_juntar($1, $2)", [pr, m])).rows).toEqual([{ id: ID.processo.METAS }]);
      expect((await c.query("select id from public.buscar_processo_por_numero($1, $2)", [pr, doHcri])).rows).toEqual([]);
      expect((await c.query("select id from public.buscar_processo_por_numero($1, $2)", [pr, daHeal])).rows).toEqual([{ id: ID.processo.METAS }]);
      await recusa("select public.juntar_mensagem($1, $2, $3)", [pr, m, ID.processo.REGULACAO], "processo_invalido");
      expect(await dono("select count(*)::int as n from processo_area where processo_id = $1 and area_id = $2", [ID.processo.REGULACAO, protHeal])).toEqual([{ n: 0 }]);
      expect((await c.query("select public.juntar_mensagem($1, $2, $3) as r", [pr, m, ID.processo.METAS])).rows[0].r).toBe(ID.processo.METAS);
      await quem(U.marta);
      expect((await c.query("select id from public.buscar_processo_por_numero($1, $2)", [PF.marta, doHcri])).rows).toEqual([{ id: ID.processo.REGULACAO }]);
    });
  });

  it("a tramitação entre Unidades autorizadas continua: a HEAL encaminha ao HCRI", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      await c.query("select public.tramitar($1, $2, $3, null, false, null)", [PF.carlos, ID.processo.INVENTARIO, [A.HCRI_GEMOD]]);
      expect(await dono("select aberta from processo_area where processo_id = $1 and area_id = $2", [ID.processo.INVENTARIO, A.HCRI_GEMOD])).toEqual([{ aberta: true }]);
    });
  });
});

describe("Ente Público e organograma", () => {
  it("equipe Liame cadastra (com segundo fator); importa a lista; Unidade vinculada mostra os setores com caminho", async () => {
    await cenario(async (quem) => {
      await quem(EQUIPE, null, "aal1");
      await recusa("select public.salvar_ente(null, 'SESX', 'Secretaria Fictícia de Saúde')", [], "sem_permissao");
      await quem(EQUIPE, null, "aal2");
      const ente = (await c.query("select public.salvar_ente(null, ' sesx ', 'Secretaria Fictícia de Saúde') as id")).rows[0].id as string;
      const r = (await c.query("select public.importar_setores_ente($1, $2::jsonb) as r", [ente, JSON.stringify([
        { sigla: "GAB", nome: "Gabinete" },
        { sigla: "SUPLAN", nome: "Superintendência de Planejamento", superior: "GAB" },
        { sigla: "COFIN", nome: "Coordenação de Finanças", superior: "SUPLAN" },
      ])])).rows[0].r;
      expect(r).toEqual({ ok: true, novos: 3, atualizados: 0 });
      // Importar de novo atualiza, não duplica; superior desconhecido é recusado.
      expect((await c.query("select public.importar_setores_ente($1, $2::jsonb) as r", [ente, JSON.stringify([{ sigla: "cofin", nome: "Coordenação Financeira", superior: "SUPLAN" }])])).rows[0].r)
        .toEqual({ ok: true, novos: 0, atualizados: 1 });
      await recusa("select public.importar_setores_ente($1, $2::jsonb)", [ente, JSON.stringify([{ sigla: "X1", nome: "Setor X", superior: "NAOEXISTE" }])], "lista_invalida");
      // Sem ciclo.
      const gab = (await c.query("select id from ente_setor where ente_id = $1 and sigla = 'GAB'", [ente])).rows[0].id;
      const cofin = (await c.query("select id from ente_setor where ente_id = $1 and sigla = 'COFIN'", [ente])).rows[0].id;
      await recusa("select public.salvar_setor_ente($1, $2, $3, 'GAB', 'Gabinete')", [gab, ente, cofin], "destino_invalido");

      // A administração vincula a Unidade; a área não.
      await quem(U.juliana);
      expect((await c.query("select public.definir_ente_unidade($1, $2) as r", [HEAL, ente])).rows[0].r).toMatchObject({ ok: false });
      await expect(tenta("insert into ente_publico (sigla, nome) values ('OUTRO', 'Direto')")).rejects.toMatchObject({ code: "42501" });
      await quem(U.marta);
      expect((await c.query("select public.definir_ente_unidade($1, $2) as r", [HEAL, ente])).rows[0].r).toEqual({ ok: true });
      await quem(U.juliana);
      const setores = (await c.query("select sigla, caminho from public.setores_do_ente($1)", [HEAL])).rows;
      expect(setores).toEqual([
        { sigla: "GAB", caminho: "GAB" },
        { sigla: "SUPLAN", caminho: "GAB/SUPLAN" },
        { sigla: "COFIN", caminho: "GAB/SUPLAN/COFIN" },
      ]);
      // Unidade de outra entidade: nada.
      await quem(U.helena);
      expect((await c.query("select * from public.setores_do_ente($1)", [HEAL])).rows).toEqual([]);
      // Criar unidade já vinculada.
      await quem(U.marta);
      const nova = (await c.query("select public.criar_unidade($1, 'UPAX', 'UPA Fictícia', $2) as r", [HMTJ, ente])).rows[0].r;
      expect((await dono("select ente_id from unidade where id = $1", [nova.id]))[0].ente_id).toBe(ente);
    });
  });
});
