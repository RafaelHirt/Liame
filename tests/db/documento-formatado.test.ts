import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, PERFIL_PADRAO, conectar, emUso } from "./helpers";

// Figma etapa 2 · Editor: a minuta e o documento guardam a formatação junto do texto simples.

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

const U = ID.usuario;
const P = ID.processo;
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
/** hint vazio: qualquer recusa (sem permissão de escrita direta, por exemplo). */
async function recusa(sql: string, params: unknown[], hint: string) {
  await c.query("savepoint esperado");
  try {
    await c.query(sql, params);
    await c.query("release savepoint esperado");
  } catch (erro) {
    await c.query("rollback to savepoint esperado");
    if (hint) expect(erro).toMatchObject({ hint });
    return;
  }
  throw new Error(`esperava recusa com ${hint}`);
}

const doc = (texto: string) => ({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Seção" }] },
    { type: "paragraph", content: [{ type: "text", text: texto, marks: [{ type: "bold" }] }] },
  ],
});
const SALVAR_F = "select public.salvar_minuta_formatada($1, $2, 'despacho', $3, $4, $5, $6) as r";
const SALVAR = "select public.salvar_rascunho($1, $2, 'despacho', $3, $4, $5) as r";
const FINALIZAR = "select public.finalizar_despacho($1, $2, $3, $4, $5) as id";
const minuta = async () =>
  (await c.query("select r.texto, r.conteudo from public.minutas($1, $2) r where r.tipo = 'despacho'", [PF.roberto, P.MANUTENCAO])).rows[0];

describe("documento formatado", () => {
  it("salva a minuta com a formatação, devolve a versão e a lista de minutas traz a formatação", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Seção\nNotas fiscais", doc("Notas fiscais"), null, null])).rows[0].r;
      expect(r.versao).toBe(1);
      expect(await minuta()).toEqual({ texto: "Seção\nNotas fiscais", conteudo: doc("Notas fiscais") });
      // Mesma conferência de versão da minuta simples.
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Outro texto", doc("Outro"), r.id, 7], "minuta_alterada");
    });
  });

  it("recusa formatação fora do editor (links, imagens, HTML) e quem não tem o processo aberto", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const imagem = { type: "doc", content: [{ type: "image", attrs: { src: "https://exemplo.invalido/x.png" } }] };
      const link = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] };
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Texto qualquer", imagem, null, null], "conteudo_invalido");
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Texto qualquer", link, null, null], "conteudo_invalido");
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Texto qualquer", null, null, null], "conteudo_invalido");
      await recusa("update rascunho set conteudo = '{\"type\":\"doc\",\"content\":[{\"type\":\"image\"}]}'", [], "");
      await quem(U.marta);
      await recusa(SALVAR_F, [PF.marta, P.MANUTENCAO, "Texto qualquer", doc("x"), null, null], "");
    });
  });

  it("salvar pela caixa de texto com outro texto tira a formatação; com o mesmo texto (\\r\\n do navegador), mantém", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Seção\nNotas fiscais", doc("Notas fiscais"), null, null])).rows[0].r;
      const r2 = (await c.query(SALVAR, [PF.roberto, P.MANUTENCAO, "Seção\r\nNotas fiscais", r.id, r.versao])).rows[0].r;
      expect((await minuta()).conteudo).toEqual(doc("Notas fiscais"));
      await c.query(SALVAR, [PF.roberto, P.MANUTENCAO, "Texto mudado na caixa", r2.id, r2.versao]);
      expect((await minuta()).conteudo).toBeNull();
    });
  });

  it("finalizar com o texto da minuta leva a formatação; o documento lido traz as duas e registra o acesso; nada muda depois", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Seção\nNotas fiscais", doc("Notas fiscais"), null, null])).rows[0].r;
      const id = (await c.query(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Seção\r\nNotas fiscais", r.id, r.versao])).rows[0].id;
      const antes = (await c.query("select count(*)::int as n from acesso_documento where documento_id = $1", [id])).rows[0].n;
      const lido = (await c.query("select public.ler_documento_formatado($1, $2, $3) as d", [P.MANUTENCAO, id, PF.roberto])).rows[0].d;
      expect(lido).toEqual({ texto: "Seção\r\nNotas fiscais", conteudo: doc("Notas fiscais") });
      expect((await c.query("select count(*)::int as n from acesso_documento where documento_id = $1", [id])).rows[0].n).toBe(antes + 1);
      await recusa("update documento set conteudo = null where id = $1", [id], "");
      // Perfil sem área no processo: sem conteúdo nem formatação (mesma regra de ler_documento).
      await quem(U.marta);
      await recusa("select public.ler_documento_formatado($1, $2, $3)", [P.MANUTENCAO, id, PF.marta], "conteudo_restrito");
    });
  });

  it("finalizar com texto diferente do salvo: o documento fica só com o texto", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, "Seção\nNotas fiscais", doc("Notas fiscais"), null, null])).rows[0].r;
      const id = (await c.query(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Texto final diferente", r.id, r.versao])).rows[0].id;
      expect((await c.query("select public.ler_documento_formatado($1, $2, $3) as d", [P.MANUTENCAO, id, PF.roberto])).rows[0].d).toEqual({
        texto: "Texto final diferente",
        conteudo: null,
      });
    });
  });
});
