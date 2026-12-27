import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Documentos (docs/PLANO-documentos.md e decisões P1–P5): várias minutas por área com Assunto e
// Para; assinatura com a senha de novo; bloco que libera o envio só com todos; leitura da minuta
// só para quem foi chamado, registrada; enviar só assinado; ofício com a assinatura da diretoria;
// concluir separado do envio; numeração 1.1. no texto derivado. Dados fictícios; tudo desfeito.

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
const HEAL = ID.unidade.HEAL;
const SESF_COFIN = "81000000-0000-4000-8000-000000000003"; // seed: setor do ente fictício das unidades da HMTJ

type Quem = (usuario: string, opcoes?: { senha?: "agora" | "antiga" }) => Promise<void>;
async function cenario(fn: (quem: Quem) => Promise<void>) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await fn(async (usuario, opcoes = {}) => {
      const agora = Math.floor(Date.now() / 1000);
      const amr = opcoes.senha ? [{ method: "password", timestamp: opcoes.senha === "agora" ? agora : agora - 3600 }] : undefined;
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated", aal: "aal1", amr })]);
      await emUso(c, PERFIL_PADRAO[usuario] ?? null);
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

const INICIAR = "select public.iniciar_processo($1, $2, 'Solicitação de informações', 'Assunto fictício', null, null, null, null, null) as id";
const SALVAR = `select public.salvar_minuta_formatada($1, $2, $3, $4, $5, $6, null, null, null, true, $7, $8, $9) as r`;
const doc = (texto: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: texto }] }] });

async function salvar(perfil: string, processo: string, tipo: string, texto: string, dados: { assunto?: string; setor?: string; areas?: string[] } = {}, id: string | null = null, versao: number | null = null) {
  const r = await c.query(SALVAR, [perfil, processo, tipo, JSON.stringify(doc(texto)), id, versao, dados.assunto ?? null, dados.setor ?? null, dados.areas ?? null]);
  return r.rows[0].r as { id: string; versao: number };
}
const versao = async (id: string) => (await dono("select versao from rascunho where id = $1", [id]))[0]?.versao as number;

describe("minutas: várias por área, com Assunto e Para", () => {
  it("duas minutas de despacho na mesma área, cada uma com seus destinos; Para conferido", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const a = await salvar(PF.roberto, p, "despacho", "Primeiro despacho fictício", { assunto: "Pedido A", areas: [A.HEAL_GEMOD] });
      const b = await salvar(PF.roberto, p, "despacho", "Segundo despacho fictício", { assunto: "Pedido B", areas: [A.HEAL_GEPES, A.HEAL_GAS] });
      expect(a.id).not.toBe(b.id);
      const lista = (await c.query("select id, assunto, para_areas, situacao from public.minutas($1, $2)", [PF.roberto, p])).rows;
      expect(lista).toEqual([
        { id: a.id, assunto: "Pedido A", para_areas: [A.HEAL_GEMOD], situacao: "minuta" },
        { id: b.id, assunto: "Pedido B", para_areas: [A.HEAL_GAS, A.HEAL_GEPES].sort(), situacao: "minuta" },
      ]);
      // Despacho não vai ao ente; ofício não vai a áreas; área inexistente é recusada.
      await recusa(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Texto")), a.id, a.versao, "X", SESF_COFIN, null], "destino_invalido");
      await recusa(SALVAR, [PF.roberto, p, "oficio", JSON.stringify(doc("Texto")), null, null, "X", null, [A.HEAL_GEMOD]], "destino_invalido");
      await recusa(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Texto")), a.id, a.versao, "X", null, ["3fffffff-0000-4000-8000-000000000000"]], "destino_invalido");
      // Outra pessoa de outra área não vê as minutas da GEFIN.
      await quem(U.juliana);
      expect((await c.query("select count(*)::int as n from public.minutas($1, $2)", [PF.juliana, p])).rows[0].n).toBe(0);
    });
  });
});

describe("assinatura e envio", () => {
  it("assinar pede a senha de novo; assinada não se edita; enviar despacho tramita às áreas do Para", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m = await salvar(PF.roberto, p, "despacho", "Encaminho para análise fictícia.", { areas: [A.HEAL_GEMOD] });
      const ASSINAR = "select public.assinar_minuta($1, $2, $3) as r";
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao], "senha_necessaria");
      await quem(U.roberto, { senha: "antiga" });
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao], "senha_necessaria");
      await quem(U.roberto, { senha: "agora" });
      // Falta o Assunto: a tela mostra o que falta.
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao], "falta_assunto");
      const m2 = await salvar(PF.roberto, p, "despacho", "Encaminho para análise fictícia.", { assunto: "Análise", areas: [A.HEAL_GEMOD] }, m.id, m.versao);
      const enviar = "select public.enviar_minuta($1, $2, $3, false) as id";
      await recusa(enviar, [PF.roberto, m.id, m2.versao], "sem_assinatura");
      const r = (await c.query(ASSINAR, [PF.roberto, m.id, m2.versao])).rows[0].r;
      expect(r.situacao).toBe("assinado");
      await recusa(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Mudança depois")), m.id, r.versao, "Análise", null, [A.HEAL_GEMOD]], "minuta_em_assinatura");
      const id = (await c.query(enviar, [PF.roberto, m.id, r.versao])).rows[0].id as string;
      const [d] = await dono("select tipo, titulo, texto from documento where id = $1", [id]);
      expect(d).toMatchObject({ tipo: "despacho", texto: "Encaminho para análise fictícia." });
      expect(d.titulo).toMatch(/^Despacho nº \d{3}\/\d{4} · Análise$/);
      expect(await dono("select count(*)::int as n from rascunho where id = $1", [m.id])).toEqual([{ n: 0 }]);
      expect(await dono("select documento_id from assinatura where documento_id = $1", [id])).toHaveLength(1);
      // Encaminhado à GEMOD; fechado na GEFIN (sem "manter aberto").
      const linhas = await dono("select area_id, aberta from processo_area where processo_id = $1 order by area_id", [p]);
      expect(linhas).toEqual(expect.arrayContaining([{ area_id: A.HEAL_GEMOD, aberta: true }, { area_id: A.HEAL_GEFIN, aberta: false }]));
    });
  });

  it("bloco: libera o envio só quando todos assinam; leitura só para os chamados, registrada; cancelar guarda as assinaturas", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m = await salvar(PF.roberto, p, "despacho", "Despacho do bloco fictício.", { assunto: "Bloco", areas: [A.HEAL_GEMOD] });
      await recusa("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, [PF.helena]], "pessoa_indisponivel");
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, [PF.juliana, PF.carlos]]);
      const v1 = await versao(m.id);
      // Em assinatura: ninguém edita.
      await recusa(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Outra coisa")), m.id, v1, "Bloco", null, [A.HEAL_GEMOD]], "minuta_em_assinatura");
      // Juliana foi chamada: lê (com registro) e assina.
      await quem(U.juliana, { senha: "agora" });
      const pend = (await c.query("select rascunho_id, assunto from public.assinaturas_pendentes($1)", [PF.juliana])).rows;
      expect(pend).toEqual([{ rascunho_id: m.id, assunto: "Bloco" }]);
      const lida = (await c.query("select public.minuta_para_assinar($1, $2) as m", [PF.juliana, m.id])).rows[0].m;
      expect(lida).toMatchObject({ texto: "Despacho do bloco fictício.", assunto: "Bloco", situacao: "aguardando_assinatura" });
      expect(await dono("select count(*)::int as n from acesso_minuta where rascunho_id = $1", [m.id])).toEqual([{ n: 1 }]);
      await c.query("select public.assinar_minuta($1, $2, $3)", [PF.juliana, m.id, v1]);
      // Quem não foi chamado não lê, nem de outra entidade.
      await quem(U.cofin);
      await recusa("select public.minuta_para_assinar($1, $2)", [PF.cofin, m.id], "sem_permissao");
      await quem(U.helena);
      await recusa("select public.minuta_para_assinar($1, $2)", [PF.helena, m.id], "sem_permissao");
      // Falta o Carlos: não envia.
      await quem(U.roberto);
      await recusa("select public.enviar_minuta($1, $2, $3)", [PF.roberto, m.id, v1], "sem_assinatura");
      await quem(U.carlos, { senha: "agora" });
      const r = (await c.query("select public.assinar_minuta($1, $2, $3) as r", [PF.carlos, m.id, v1])).rows[0].r;
      expect(r.situacao).toBe("assinado");
      // Cancelar para editar: volta a Minuta; as assinaturas ficam guardadas (canceladas).
      await quem(U.roberto);
      await c.query("select public.cancelar_assinatura($1, $2, $3)", [PF.roberto, m.id, r.versao]);
      expect(await dono("select count(*)::int as n, count(cancelada_em)::int as canceladas, count(conteudo_assinado)::int as guardadas from assinatura where rascunho_id = $1", [m.id]))
        .toEqual([{ n: 2, canceladas: 2, guardadas: 2 }]);
      expect((await c.query("select situacao, assinaturas from public.minutas($1, $2)", [PF.roberto, p])).rows).toEqual([{ situacao: "minuta", assinaturas: [] }]);
    });
  });

  it("ofício ao ente: qualquer área escreve; envia só com a assinatura da diretoria; não conclui o processo", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto, { senha: "agora" });
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      // Setor de outro ente é recusado.
      const [outro] = await dono("insert into ente_publico (sigla, nome) values ('OUTRO', 'Outro ente fictício') returning id");
      const [setorOutro] = await dono("insert into ente_setor (ente_id, sigla, nome) values ($1, 'GAB', 'Gabinete') returning id", [outro.id]);
      await recusa(SALVAR, [PF.roberto, p, "oficio", JSON.stringify(doc("Senhores, informamos.")), null, null, "Informações", setorOutro.id, null], "destino_invalido");
      const m = await salvar(PF.roberto, p, "oficio", "Senhores, informamos o andamento fictício.", { assunto: "Informações", setor: SESF_COFIN });
      const r = (await c.query("select public.assinar_minuta($1, $2, $3) as r", [PF.roberto, m.id, m.versao])).rows[0].r;
      await recusa("select public.enviar_minuta($1, $2, $3)", [PF.roberto, m.id, r.versao], "falta_assinatura_diretoria");
      await c.query("select public.cancelar_assinatura($1, $2, $3)", [PF.roberto, m.id, r.versao]);
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, await versao(m.id), [PF.carlos]]);
      await quem(U.carlos, { senha: "agora" });
      const r2 = (await c.query("select public.assinar_minuta($1, $2, $3) as r", [PF.carlos, m.id, await versao(m.id)])).rows[0].r;
      await quem(U.roberto);
      const id = (await c.query("select public.enviar_minuta($1, $2, $3) as id", [PF.roberto, m.id, r2.versao])).rows[0].id;
      const [d] = await dono("select tipo, titulo from documento where id = $1", [id]);
      expect(d.tipo).toBe("oficio");
      expect(d.titulo).toMatch(/^Ofício nº \d{3}\/\d{4} · Informações$/);
      const [andamento] = await dono("select detalhe from andamento where processo_id = $1 and acao = 'oficio_enviado'", [p]);
      expect(andamento.detalhe).toMatchObject({ documento_id: id, ente: "SESF", setor: "COFIN" });
      expect(await dono("select concluido_em from processo where id = $1", [p])).toEqual([{ concluido_em: null }]);
    });
  });

  it("concluir o processo é ato da diretoria, separado do envio", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const daGefin = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      await recusa("select public.concluir_processo($1, $2)", [PF.roberto, daGefin], "so_diretoria_responde");
      await quem(U.carlos);
      const p = (await c.query(INICIAR, [PF.carlos, HEAL])).rows[0].id as string;
      await c.query("select public.concluir_processo($1, $2)", [PF.carlos, p]);
      const [proc] = await dono("select concluido_em is not null as concluido from processo where id = $1", [p]);
      expect(proc.concluido).toBe(true);
      expect(await dono("select count(*)::int as n from processo_area where processo_id = $1 and aberta", [p])).toEqual([{ n: 0 }]);
    });
  });
});

describe("conteúdo: numeração 1.1. e alinhamento", () => {
  it("lista numerada dentro de item numerado continua o número (1.1., 1.1.1.); alínea começa de novo", async () => {
    const item = (texto: string, ...filhos: object[]) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: texto }] }, ...filhos] });
    const lista = (...itens: object[]) => ({ type: "orderedList", attrs: { start: 1, type: null }, content: itens });
    const conteudo = {
      type: "doc",
      content: [
        lista(
          item("Objeto", lista(item("Escopo", lista(item("Detalhe"))), item("Prazo"))),
          item("Valores", { type: "orderedList", attrs: { type: "a" }, content: [item("Custeio")] }),
        ),
      ],
    };
    const [r] = await dono("select privado.texto_do_conteudo($1) as t, privado.conteudo_valido($1) as ok", [JSON.stringify(conteudo)]);
    expect(r.ok).toBe(true);
    expect(r.t).toBe(["1. Objeto", "   1.1. Escopo", "      1.1.1. Detalhe", "   1.2. Prazo", "2. Valores", "   a) Custeio"].join("\n"));
  });

  it("alinhamento de parágrafo e de seção: só os valores conhecidos", async () => {
    const com = (attrs: object) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", attrs, content: [{ type: "text", text: "x" }] }] });
    const valido = async (s: string) => (await dono("select privado.conteudo_valido($1) as ok", [s]))[0].ok;
    expect(await valido(com({ textAlign: "center" }))).toBe(true);
    expect(await valido(com({ textAlign: "justify" }))).toBe(true);
    expect(await valido(com({ textAlign: null }))).toBe(true);
    expect(await valido(com({ textAlign: "meio" }))).toBe(false);
    expect(await valido(com({ cor: "red" }))).toBe(false);
    const secao = JSON.stringify({ type: "doc", content: [{ type: "heading", attrs: { level: 2, textAlign: "right" }, content: [{ type: "text", text: "x" }] }] });
    expect(await valido(secao)).toBe(true);
  });
});
