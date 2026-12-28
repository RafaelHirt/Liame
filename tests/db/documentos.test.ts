import { randomUUID } from "node:crypto";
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

type Quem = (usuario: string, opcoes?: { senha?: "agora" | "antiga"; sessao?: string }) => Promise<void>;
async function cenario(fn: (quem: Quem) => Promise<void>) {
  await c.query("begin");
  try {
    await c.query("set local role authenticated");
    await fn(async (usuario, opcoes = {}) => {
      const agora = Math.floor(Date.now() / 1000);
      const amr = opcoes.senha ? [{ method: "password", timestamp: opcoes.senha === "agora" ? agora : agora - 3600 }] : undefined;
      // Sessão do Auth de verdade (o banco recusa token de sessão inexistente).
      const sessao = opcoes.sessao ?? randomUUID();
      await c.query("reset role");
      await c.query("insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ($1, $2, now(), now(), 'aal1') on conflict (id) do nothing", [sessao, usuario]);
      await c.query("set local role authenticated");
      const claims = { sub: usuario, role: "authenticated", aal: "aal1", amr, session_id: sessao };
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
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

// Assinar como o app faz (B1): pede a confirmação com a sessão em uso, digita a senha (sessão
// nova, senha agora) e assina com o código de uso único.
async function preparar(quem: Quem, usuario: string, perfil: string, rascunho: string, versaoVista: number) {
  await quem(usuario, { sessao: randomUUID() });
  return (await c.query("select public.preparar_assinatura($1, $2, $3) as c", [perfil, rascunho, versaoVista])).rows[0].c as string;
}
async function assinar(quem: Quem, usuario: string, perfil: string, rascunho: string, versaoVista: number) {
  const codigo = await preparar(quem, usuario, perfil, rascunho, versaoVista);
  await quem(usuario, { senha: "agora", sessao: randomUUID() });
  return (await c.query(ASSINAR, [perfil, rascunho, versaoVista, codigo])).rows[0].r as { situacao: string; versao: number };
}
const ASSINAR = "select public.assinar_minuta($1, $2, $3, $4) as r";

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
      // Falta o Assunto: a tela mostra o que falta (antes de gastar a confirmação).
      const cod0 = await preparar(quem, U.roberto, PF.roberto, m.id, m.versao);
      await quem(U.roberto, { senha: "agora" });
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao, cod0], "falta_assunto");
      await quem(U.roberto);
      const m2 = await salvar(PF.roberto, p, "despacho", "Encaminho para análise fictícia.", { assunto: "Análise", areas: [A.HEAL_GEMOD] }, m.id, m.versao);
      const enviar = "select public.enviar_minuta($1, $2, $3, false) as id";
      await recusa(enviar, [PF.roberto, m.id, m2.versao], "sem_assinatura");
      await recusa(ASSINAR, [PF.roberto, m.id, m2.versao, null], "senha_necessaria");
      const r = await assinar(quem, U.roberto, PF.roberto, m.id, m2.versao);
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
      await quem(U.juliana);
      const pend = (await c.query("select rascunho_id, assunto from public.assinaturas_pendentes($1)", [PF.juliana])).rows;
      expect(pend).toEqual([{ rascunho_id: m.id, assunto: "Bloco" }]);
      const lida = (await c.query("select public.minuta_para_assinar($1, $2) as m", [PF.juliana, m.id])).rows[0].m;
      expect(lida).toMatchObject({ texto: "Despacho do bloco fictício.", assunto: "Bloco", situacao: "aguardando_assinatura" });
      expect(await dono("select count(*)::int as n from acesso_minuta where rascunho_id = $1", [m.id])).toEqual([{ n: 1 }]);
      await assinar(quem, U.juliana, PF.juliana, m.id, v1);
      // Quem não foi chamado não lê, nem de outra entidade.
      await quem(U.cofin);
      await recusa("select public.minuta_para_assinar($1, $2)", [PF.cofin, m.id], "sem_permissao");
      await quem(U.helena);
      await recusa("select public.minuta_para_assinar($1, $2)", [PF.helena, m.id], "sem_permissao");
      // Falta o Carlos: não envia.
      await quem(U.roberto);
      await recusa("select public.enviar_minuta($1, $2, $3)", [PF.roberto, m.id, v1], "sem_assinatura");
      const r = await assinar(quem, U.carlos, PF.carlos, m.id, v1);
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
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      // Setor de outro ente é recusado.
      const [outro] = await dono("insert into ente_publico (sigla, nome) values ('OUTRO', 'Outro ente fictício') returning id");
      const [setorOutro] = await dono("insert into ente_setor (ente_id, sigla, nome) values ($1, 'GAB', 'Gabinete') returning id", [outro.id]);
      await recusa(SALVAR, [PF.roberto, p, "oficio", JSON.stringify(doc("Senhores, informamos.")), null, null, "Informações", setorOutro.id, null], "destino_invalido");
      const m = await salvar(PF.roberto, p, "oficio", "Senhores, informamos o andamento fictício.", { assunto: "Informações", setor: SESF_COFIN });
      const r = await assinar(quem, U.roberto, PF.roberto, m.id, m.versao);
      await quem(U.roberto);
      await recusa("select public.enviar_minuta($1, $2, $3)", [PF.roberto, m.id, r.versao], "falta_assinatura_diretoria");
      await c.query("select public.cancelar_assinatura($1, $2, $3)", [PF.roberto, m.id, r.versao]);
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, await versao(m.id), [PF.carlos]]);
      const r2 = await assinar(quem, U.carlos, PF.carlos, m.id, await versao(m.id));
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

describe("auditoria do PR #35: assinatura, lotação, salvamento e exclusão", () => {
  it("B1: assinar exige confirmação nova da senha, de uso único, presa à pessoa, perfil, minuta e versão", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m = await salvar(PF.roberto, p, "despacho", "Despacho fictício para assinar.", { assunto: "Confirmação", areas: [A.HEAL_GEMOD] });
      // Pedido feito numa sessão; a MESMA sessão, mesmo com senha recente (ex.: acabou de entrar), não assina.
      const sessaoDoLogin = randomUUID();
      await quem(U.roberto, { sessao: sessaoDoLogin, senha: "agora" });
      const cod = (await c.query("select public.preparar_assinatura($1, $2, $3) as c", [PF.roberto, m.id, m.versao])).rows[0].c as string;
      expect(cod).toMatch(/^[0-9a-f]{64}$/);
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao, cod], "senha_necessaria");
      // Sessão nova, mas com a senha digitada ANTES do pedido: não vale.
      await quem(U.roberto, { senha: "antiga" });
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao, cod], "senha_necessaria");
      // Código de outra versão, de outra pessoa ou inventado: não vale.
      await quem(U.roberto, { senha: "agora" });
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao + 1, cod], "minuta_alterada");
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao, "0".repeat(64)], "senha_necessaria");
      // O banco guarda só o hash do código.
      expect(await dono("select count(*)::int as n from confirmacao_assinatura where codigo_hash = $1", [cod])).toEqual([{ n: 0 }]);
      // Vencido (mais de 5 minutos): não vale.
      await dono("update confirmacao_assinatura set criada_em = now() - interval '6 minutes' where rascunho_id = $1", [m.id]);
      await recusa(ASSINAR, [PF.roberto, m.id, m.versao, cod], "senha_necessaria");
      // Confirmação nova: assina; o código fica usado e não serve de novo.
      const r = await assinar(quem, U.roberto, PF.roberto, m.id, m.versao);
      expect(r.situacao).toBe("assinado");
      const [usada] = await dono("select count(*) filter (where usada_em is not null)::int as usadas from confirmacao_assinatura where rascunho_id = $1", [m.id]);
      expect(usada.usadas).toBe(1);
      await quem(U.roberto);
      const v = await c.query("select public.cancelar_assinatura($1, $2, $3) as v", [PF.roberto, m.id, r.versao]);
      const [jaUsado] = await dono("select codigo_hash from confirmacao_assinatura where rascunho_id = $1 and usada_em is not null", [m.id]);
      expect(jaUsado.codigo_hash).toMatch(/^[0-9a-f]{64}$/);
      // Código usado com a versão nova: recusado (é de outra versão e já foi usado).
      const codUsado = await preparar(quem, U.roberto, PF.roberto, m.id, v.rows[0].v);
      await quem(U.roberto, { senha: "agora" });
      await c.query(ASSINAR, [PF.roberto, m.id, v.rows[0].v, codUsado]);
      await quem(U.roberto);
      await c.query("select public.cancelar_assinatura($1, $2, $3)", [PF.roberto, m.id, await versao(m.id)]);
      await quem(U.roberto, { senha: "agora" });
      await recusa(ASSINAR, [PF.roberto, m.id, await versao(m.id), codUsado], "senha_necessaria");
    });
  });

  it("B2: quem mudou de área não assina pela área anterior; assinatura feita antes continua", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m = await salvar(PF.roberto, p, "despacho", "Despacho do bloco fictício.", { assunto: "Lotação", areas: [A.HEAL_GEMOD] });
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, [PF.juliana, PF.carlos]]);
      const v1 = await versao(m.id);
      await assinar(quem, U.carlos, PF.carlos, m.id, v1);
      // Carlos sai da diretoria depois de assinar; Juliana muda de área antes de assinar.
      await dono("update perfil set area_id = $1 where id = $2", [A.HEAL_GEPES, PF.juliana]);
      await dono("update perfil set area_id = $1 where id = $2", [A.HEAL_GAS, PF.carlos]);
      await quem(U.juliana);
      expect((await c.query("select count(*)::int as n from public.assinaturas_pendentes($1)", [PF.juliana])).rows[0].n).toBe(0);
      await recusa("select public.minuta_para_assinar($1, $2)", [PF.juliana, m.id], "sem_permissao");
      await recusa("select public.preparar_assinatura($1, $2, $3)", [PF.juliana, m.id, v1], "sem_permissao");
      await quem(U.juliana, { senha: "agora" });
      // O bloco não espera por ela (I1 da reauditoria): já está Assinado pelo Carlos.
      await recusa(ASSINAR, [PF.juliana, m.id, await versao(m.id), "0".repeat(64)], "ja_assinada");
      // A assinatura de Carlos, feita antes da mudança, continua valendo.
      expect(await dono("select count(*)::int as n from assinatura where rascunho_id = $1 and perfil_id = $2 and assinada_em is not null and cancelada_em is null", [m.id, PF.carlos]))
        .toEqual([{ n: 1 }]);
      // I1 da reauditoria: o pedido de Juliana ficou cancelado de vez; o bloco não espera por ela e,
      // como Carlos já assinou, a minuta fica Assinada (o envio continua manual).
      expect(await dono("select count(*)::int as n from assinatura where rascunho_id = $1 and perfil_id = $2 and cancelada_em is not null and assinada_em is null", [m.id, PF.juliana]))
        .toEqual([{ n: 1 }]);
      expect(await dono("select situacao from rascunho where id = $1", [m.id])).toEqual([{ situacao: "assinado" }]);
      // Juliana volta para a GEMOD com o mesmo perfil: o pedido antigo não reaparece nem serve.
      await dono("update perfil set area_id = $1 where id = $2", [A.HEAL_GEMOD, PF.juliana]);
      await quem(U.juliana);
      expect((await c.query("select count(*)::int as n from public.assinaturas_pendentes($1)", [PF.juliana])).rows[0].n).toBe(0);
      await recusa("select public.preparar_assinatura($1, $2, $3)", [PF.juliana, m.id, await versao(m.id)], "sem_permissao");
    });
  });

  it("I1 da reauditoria: pedido de quem saiu é cancelado de vez; sem ninguém que já assinou, a minuta volta a ser Minuta", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m = await salvar(PF.roberto, p, "despacho", "Despacho fictício para outra pessoa assinar.", { assunto: "Saída", areas: [A.HEAL_GEMOD] });
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, [PF.juliana]]);
      const antes = await versao(m.id);
      await dono("update perfil set ativo = false where id = $1", [PF.juliana]);
      await dono("update perfil set ativo = true where id = $1", [PF.juliana]);
      expect(await dono("select situacao from rascunho where id = $1", [m.id])).toEqual([{ situacao: "minuta" }]);
      expect(await versao(m.id)).toBeGreaterThan(antes);
      await quem(U.juliana);
      expect((await c.query("select count(*)::int as n from public.assinaturas_pendentes($1)", [PF.juliana])).rows[0].n).toBe(0);
      // A área autora segue normalmente: pode pedir de novo.
      await quem(U.roberto);
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, await versao(m.id), [PF.juliana]]);
      await quem(U.juliana);
      expect((await c.query("select count(*)::int as n from public.assinaturas_pendentes($1)", [PF.juliana])).rows[0].n).toBe(1);
    });
  });

  it("B1 da reauditoria: uma mesma senha digitada (sessão) não assina dois documentos", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m1 = await salvar(PF.roberto, p, "despacho", "Primeiro despacho fictício.", { assunto: "Um", areas: [A.HEAL_GEMOD] });
      const m2 = await salvar(PF.roberto, p, "despacho", "Segundo despacho fictício.", { assunto: "Dois", areas: [A.HEAL_GEPES] });
      const cod1 = await preparar(quem, U.roberto, PF.roberto, m1.id, m1.versao);
      const cod2 = await preparar(quem, U.roberto, PF.roberto, m2.id, m2.versao);
      const sessao = randomUUID();
      await quem(U.roberto, { senha: "agora", sessao });
      expect((await c.query(ASSINAR, [PF.roberto, m1.id, m1.versao, cod1])).rows[0].r.situacao).toBe("assinado");
      await quem(U.roberto, { senha: "agora", sessao });
      await recusa(ASSINAR, [PF.roberto, m2.id, m2.versao, cod2], "senha_necessaria");
      // Com outra senha digitada (sessão nova), o segundo assina normalmente.
      expect((await assinar(quem, U.roberto, PF.roberto, m2.id, m2.versao)).situacao).toBe("assinado");
    });
  });

  it("I2 da reauditoria: a sessão aberta para assinar é encerrada mesmo se a assinatura foi recusada", async () => {
    await cenario(async (quem) => {
      const sessao = randomUUID();
      await quem(U.roberto, { senha: "agora", sessao });
      expect((await c.query("select public.encerrar_sessao_assinatura() as r")).rows[0].r).toBe(true);
      expect(await dono("select count(*)::int as n from auth.sessions where id = $1", [sessao])).toEqual([{ n: 0 }]);
    });
  });

  it("B3: gravação perdida só conta como feita se o documento inteiro (texto, Assunto e Para) é igual", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const m = await salvar(PF.roberto, p, "despacho", "Mesmo texto nas duas abas.", { assunto: "Abas", areas: [A.HEAL_GEMOD] });
      // Aba A troca o Para para GEPES.
      const a = await salvar(PF.roberto, p, "despacho", "Mesmo texto nas duas abas.", { assunto: "Abas", areas: [A.HEAL_GEPES] }, m.id, m.versao);
      // Aba B (versão antiga, mesmo texto) troca o Para para GAS: antes recebia "salvo" sem gravar.
      await recusa(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Mesmo texto nas duas abas.")), m.id, m.versao, "Abas", null, [A.HEAL_GAS]], "minuta_alterada");
      await recusa(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Mesmo texto nas duas abas.")), m.id, m.versao, "Outro assunto", null, [A.HEAL_GEPES]], "minuta_alterada");
      // Repetição da MESMA gravação (resposta perdida): reconhecida, sem criar nada.
      const repetida = (await c.query(SALVAR, [PF.roberto, p, "despacho", JSON.stringify(doc("Mesmo texto nas duas abas.")), m.id, m.versao, "Abas", null, [A.HEAL_GEPES]])).rows[0].r;
      expect(repetida).toMatchObject({ id: m.id, versao: a.versao });
      expect(await dono("select para_areas from rascunho where id = $1", [m.id])).toEqual([{ para_areas: [A.HEAL_GEPES] }]);
    });
  });

  it("B4: minuta assinada ou aguardando assinatura não se exclui; Minuta, sim", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const p = (await c.query(INICIAR, [PF.roberto, HEAL])).rows[0].id as string;
      const EXCLUIR = "select public.excluir_rascunho($1, $2, $3)";
      const m = await salvar(PF.roberto, p, "despacho", "Despacho fictício.", { assunto: "Excluir", areas: [A.HEAL_GEMOD] });
      await c.query("select public.pedir_assinaturas($1, $2, $3, $4)", [PF.roberto, m.id, m.versao, [PF.carlos]]);
      await recusa(EXCLUIR, [PF.roberto, m.id, await versao(m.id)], "minuta_em_assinatura");
      const r = await assinar(quem, U.carlos, PF.carlos, m.id, await versao(m.id));
      await quem(U.roberto);
      await recusa(EXCLUIR, [PF.roberto, m.id, r.versao], "minuta_em_assinatura");
      const volta = (await c.query("select public.cancelar_assinatura($1, $2, $3) as v", [PF.roberto, m.id, r.versao])).rows[0].v;
      await c.query(EXCLUIR, [PF.roberto, m.id, volta]);
      expect(await dono("select count(*)::int as n from assinatura where processo_id = $1 and conteudo_assinado is not null", [p])).toEqual([{ n: 1 }]);
    });
  });

  it("I1 e S3: o documento enviado guarda o Assunto inteiro e o Para assinados; cadastro mudado depois não altera", async () => {
    await cenario(async (quem) => {
      await quem(U.carlos);
      const p = (await c.query(INICIAR, [PF.carlos, HEAL])).rows[0].id as string;
      const assunto = "A".repeat(150) + " final do assunto que não pode ser cortado " + "Z".repeat(7);
      expect(assunto.length).toBe(200);
      const m = await salvar(PF.carlos, p, "oficio", "Senhores, informamos o andamento fictício.", { assunto, setor: SESF_COFIN });
      const r = await assinar(quem, U.carlos, PF.carlos, m.id, m.versao);
      const [snap] = await dono("select assunto_assinado, destino_assinado from assinatura where rascunho_id = $1", [m.id]);
      expect(snap.assunto_assinado).toBe(assunto);
      expect(snap.destino_assinado).toMatchObject({ tipo: "setor", setor_id: SESF_COFIN, ente: "SESF", setor: "COFIN" });
      // Setor desativado depois de assinar: o envio é recusado (destino revalidado).
      await dono("update ente_setor set ativo = false where id = $1", [SESF_COFIN]);
      await quem(U.carlos);
      await recusa("select public.enviar_minuta($1, $2, $3)", [PF.carlos, m.id, r.versao], "destino_invalido");
      // Reativado e renomeado: envia, com o nome de quando foi assinado.
      const [antes] = await dono("select nome from ente_setor where id = $1", [SESF_COFIN]);
      await dono("update ente_setor set ativo = true, nome = 'Nome novo fictício' where id = $1", [SESF_COFIN]);
      const id = (await c.query("select public.enviar_minuta($1, $2, $3) as id", [PF.carlos, m.id, r.versao])).rows[0].id;
      const [d] = await dono("select titulo, assunto, destino from documento where id = $1", [id]);
      expect(d.assunto).toBe(assunto);
      expect(d.titulo.endsWith(assunto)).toBe(true);
      expect(d.destino).toMatchObject({ setor_id: SESF_COFIN, nome: antes.nome });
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
