import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conteudoValido, tamanhoNoBanco, textoDe } from "../../src/lib/documento-formatado";
import casos from "../fixtures/documento-formatado-casos.json";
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

/** Código do erro de um comando que deve falhar (dentro de um savepoint, para seguir a transação). */
async function codigo(sql: string, params: unknown[]) {
  await c.query("savepoint codigo");
  try {
    await c.query(sql, params);
  } catch (erro) {
    await c.query("rollback to savepoint codigo");
    return (erro as { code?: string }).code;
  }
  await c.query("release savepoint codigo");
  return "sem erro";
}

const doc = (texto: string) => ({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Seção" }] },
    { type: "paragraph", content: [{ type: "text", text: texto, marks: [{ type: "bold" }] }] },
  ],
});
// O texto simples não vem de quem chama: o banco o deriva da formatação (auditoria do PR #33, B1).
const SALVAR_F = "select public.salvar_minuta_formatada($1, $2, 'despacho', $3, $4, $5) as r";
const SALVAR = "select public.salvar_rascunho($1, $2, 'despacho', $3, $4, $5) as r";
const FINALIZAR = "select public.finalizar_despacho($1, $2, $3, $4, $5) as id";
const minuta = async () =>
  (await c.query("select r.id, r.versao, r.texto, r.conteudo from public.minutas($1, $2) r where r.tipo = 'despacho'", [PF.roberto, P.MANUTENCAO])).rows[0];

describe("documento formatado", () => {
  it("salva a minuta com a formatação, devolve a versão e a lista de minutas traz a formatação", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Notas fiscais"), null, null])).rows[0].r;
      expect(r.versao).toBe(1);
      expect(r.texto).toBe("Seção\nNotas fiscais");
      expect(await minuta()).toMatchObject({ texto: "Seção\nNotas fiscais", conteudo: doc("Notas fiscais") });
      // Mesma conferência de versão da minuta simples.
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Outro"), r.id, 7], "minuta_alterada");
    });
  });

  it("recusa formatação fora do editor (links, imagens, HTML) e quem não tem o processo aberto", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const imagem = { type: "doc", content: [{ type: "image", attrs: { src: "https://exemplo.invalido/x.png" } }] };
      const link = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] };
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, imagem, null, null], "conteudo_invalido");
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, link, null, null], "conteudo_invalido");
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, null, null, null], "conteudo_invalido");
      await recusa("update rascunho set conteudo = '{\"type\":\"doc\",\"content\":[{\"type\":\"image\"}]}'", [], "");
      await quem(U.marta);
      await recusa(SALVAR_F, [PF.marta, P.MANUTENCAO, doc("x"), null, null], "");
    });
  });

  it("salvar pela caixa de texto com outro texto tira a formatação; com o mesmo texto (\\r\\n do navegador), mantém", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Notas fiscais"), null, null])).rows[0].r;
      const r2 = (await c.query(SALVAR, [PF.roberto, P.MANUTENCAO, "Seção\r\nNotas fiscais", r.id, r.versao])).rows[0].r;
      expect((await minuta()).conteudo).toEqual(doc("Notas fiscais"));
      await c.query(SALVAR, [PF.roberto, P.MANUTENCAO, "Texto mudado na caixa", r2.id, r2.versao]);
      expect((await minuta()).conteudo).toBeNull();
    });
  });

  it("finalizar com o texto da minuta leva a formatação; o documento lido traz as duas e registra o acesso; nada muda depois", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Notas fiscais"), null, null])).rows[0].r;
      const id = (await c.query(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Seção\r\nNotas fiscais", r.id, r.versao])).rows[0].id;
      const antes = (await c.query("select count(*)::int as n from acesso_documento where documento_id = $1", [id])).rows[0].n;
      const lido = (await c.query("select public.ler_documento_formatado($1, $2, $3) as d", [P.MANUTENCAO, id, PF.roberto])).rows[0].d;
      // Com formatação, o documento guarda o texto derivado dela (quebras de linha \n).
      expect(lido).toEqual({ texto: "Seção\nNotas fiscais", conteudo: doc("Notas fiscais") });
      expect((await c.query("select count(*)::int as n from acesso_documento where documento_id = $1", [id])).rows[0].n).toBe(antes + 1);
      await recusa("update documento set conteudo = null where id = $1", [id], "");
      // A coluna nova também não é lida diretamente (só por ler_documento_formatado, com registro) (S1).
      await recusa("select conteudo from documento where id = $1", [id], "");
      // Perfil sem área no processo: sem conteúdo nem formatação (mesma regra de ler_documento).
      await quem(U.marta);
      await recusa("select public.ler_documento_formatado($1, $2, $3)", [P.MANUTENCAO, id, PF.marta], "conteudo_restrito");
    });
  });

  it("finalizar com texto diferente do salvo: o documento fica só com o texto", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Notas fiscais"), null, null])).rows[0].r;
      const id = (await c.query(FINALIZAR, [PF.roberto, P.MANUTENCAO, "Texto final diferente", r.id, r.versao])).rows[0].id;
      expect((await c.query("select public.ler_documento_formatado($1, $2, $3) as d", [P.MANUTENCAO, id, PF.roberto])).rows[0].d).toEqual({
        texto: "Texto final diferente",
        conteudo: null,
      });
    });
  });

  it("o texto gravado é sempre o derivado da formatação, igual ao do aplicativo, sem corte (B1)", async () => {
    const amostras = [
      doc("Notas fiscais"),
      {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "  Considerando  " }, { type: "hardBreak" }, { type: "text", text: "o pedido" }] },
          { type: "paragraph" },
          { type: "paragraph" },
          { type: "paragraph" },
          {
            type: "orderedList",
            attrs: { start: 3, type: "a" },
            content: [
              { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "primeira" }] }] },
              {
                type: "listItem",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "segunda" }] },
                  {
                    type: "orderedList",
                    attrs: { start: 1, type: "I" },
                    content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "inciso" }] }] }],
                  },
                ],
              },
            ],
          },
          { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "um" }] }] }] },
          { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "ponto" }] }] }] },
          { type: "horizontalRule" },
          {
            type: "table",
            content: [
              { type: "tableRow", content: [
                { type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph", content: [{ type: "text", text: "Item" }] }] },
                { type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph", content: [{ type: "text", text: "Valor" }] }] },
              ] },
              { type: "tableRow", content: [
                { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph", content: [{ type: "text", text: " A " }] }, { type: "paragraph", content: [{ type: "text", text: "B" }] }] },
                { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph" }] },
              ] },
              { type: "tableRow", content: [
                { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph" }] },
                { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null }, content: [{ type: "paragraph" }] },
              ] },
            ],
          },
          { type: "paragraph", content: [{ type: "text", text: "O anexo é obrigatório.", marks: [{ type: "italic" }, { type: "underline" }] }] },
        ],
      },
    ];
    for (const a of amostras) {
      const banco = (await c.query("select privado.texto_do_conteudo($1) as t", [a])).rows[0].t;
      expect(banco).toBe(textoDe(a as never));
    }
    await cenario(async (quem) => {
      await quem(U.roberto);
      // Passou do tamanho: recusa inteira, nada é cortado nem gravado.
      const grande = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(100000) + " O anexo é obrigatório." }] }] };
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, grande, null, null], "documento_grande");
      expect(await minuta()).toBeUndefined();
      // Nem por escrita direta o texto pode divergir da formatação.
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Notas fiscais"), null, null])).rows[0].r;
      await c.query("reset role");
      expect(await codigo("update rascunho set texto = 'Outro texto', conteudo = $2 where id = $1", [r.id, doc("Outra")])).toBe("23514");
      expect(
        await codigo(
          "insert into documento (entidade_id, processo_id, tipo, titulo, autor_caminho, autor_nome, texto, conteudo, criado_por) select entidade_id, id, 'despacho', 'x', 'x', 'x', 'Texto divergente', $1, $2 from processo where id = $3",
          [doc("Notas fiscais"), U.roberto, P.MANUTENCAO],
        ),
      ).toBe("23514");
    });
  });

  it("lista numerada pela digitação (numeração padrão) é aceita; negrito com quebra de linha é aceito; estruturas estranhas são recusadas sem erro (I1, I3)", async () => {
    const lista = { type: "doc", content: [{ type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Primeiro item" }] }] }] }] };
    // Os mesmos casos do teste de unidade: banco e aplicativo dão o mesmo resultado (reauditoria, I3).
    const invalidos = casos.invalidos.map((x) => x.doc);
    for (const v of casos.validos) {
      expect((await c.query("select privado.conteudo_valido($1) as ok", [v.doc])).rows[0].ok, v.nome).toBe(true);
      expect(conteudoValido(v.doc), v.nome).toBe(true);
      expect((await c.query("select privado.texto_do_conteudo($1) as t", [v.doc])).rows[0].t, v.nome).toBe(textoDe(v.doc as never));
    }
    // O tamanho é medido do mesmo jeito (o banco escreve o JSON com espaços): limite igual nos dois.
    for (const v of casos.validos) {
      expect((await c.query("select octet_length($1::jsonb::text) as n", [v.doc])).rows[0].n, v.nome).toBe(tamanhoNoBanco(v.doc));
    }
    for (const x of casos.invalidos) {
      expect((await c.query("select privado.conteudo_valido($1) as ok", [x.doc])).rows[0].ok, x.nome).toBe(false);
      expect(conteudoValido(x.doc), x.nome).toBe(false);
    }
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, lista, null, null])).rows[0].r;
      expect(r.texto).toBe("1. Primeiro item");
      // Negrito em duas linhas (Shift+Enter): o editor marca também a quebra; salva normalmente (I1).
      const negrito = casos.validos[0]!.doc;
      const r2 = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, negrito, r.id, r.versao])).rows[0].r;
      expect(r2.texto).toBe("Primeira linha\nSegunda linha");
      for (const i of invalidos.slice(0, 3)) await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, i, r2.id, r2.versao], "conteudo_invalido");
    });
  });

  it("conexão caiu depois de gravar: repetir a mesma gravação devolve a minuta salva; outra mudança continua recusada (I5)", async () => {
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r1 = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Primeira"), null, null])).rows[0].r;
      const r2 = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Segunda"), r1.id, r1.versao])).rows[0].r;
      // A resposta de r2 não chegou: o navegador repete com a versão anterior e o mesmo conteúdo.
      const repetido = (await c.query(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Segunda"), r1.id, r1.versao])).rows[0].r;
      expect(repetido).toEqual({ id: r2.id, versao: r2.versao, texto: "Seção\nSegunda" });
      // Conteúdo diferente com a versão antiga: continua recusado.
      await recusa(SALVAR_F, [PF.roberto, P.MANUTENCAO, doc("Terceira"), r1.id, r1.versao], "minuta_alterada");
    });
  });

  it("conexão caiu uma ou mais vezes e a pessoa continuou escrevendo: a edição mais recente fica; nunca por cima de outra aba ou pessoa (I2 da reauditoria)", async () => {
    const SALVAR_O = "select public.salvar_minuta_formatada($1, $2, 'despacho', $3, $4, $5, null, $6, $7) as r";
    const op = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
    await cenario(async (quem) => {
      await quem(U.roberto);
      const r1 = (await c.query(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("A"), null, null, op(1), null])).rows[0].r;
      // 1ª queda: o banco gravou "A B", a resposta se perdeu (a tela segue com a versão de r1).
      await c.query(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("A B"), r1.id, r1.versao, op(2), null]);
      // 2ª queda: a tela tenta "A B C" com a versão antiga e o código pendente; o banco grava, a resposta se perde.
      const p2 = (await c.query(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("A B C"), r1.id, r1.versao, op(3), [op(2)]])).rows[0].r;
      // Conexão volta: "A B C D" com os dois códigos pendentes grava por cima da própria gravação perdida.
      const r4 = (await c.query(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("A B C D"), r1.id, r1.versao, op(4), [op(2), op(3)]])).rows[0].r;
      expect(r4).toEqual({ id: r1.id, versao: p2.versao + 1, texto: "Seção\nA B C D" });
      expect((await minuta()).conteudo).toEqual(doc("A B C D"));
      // Outra aba da mesma pessoa gravou (código que esta tela não conhece): recusa.
      await c.query(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("Outra aba"), r4.id, r4.versao, op(5), null]);
      await recusa(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("Minha"), r4.id, r4.versao, op(6), [op(4)]], "minuta_alterada");
      // Gravação sem o editor (caixa de texto) apaga o código: o pendente não vale mais.
      const m = await minuta();
      await c.query("select public.salvar_rascunho($1, $2, 'despacho', $3, $4, $5)", [PF.roberto, P.MANUTENCAO, "Pela caixa de texto", m.id, m.versao]);
      await recusa(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("Minha"), m.id, m.versao, op(7), [op(5)]], "minuta_alterada");
      // Gravação perdida, mas outra pessoa da área gravou por último: recusa, nada é sobrescrito.
      const m2 = await minuta();
      await c.query(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("Perdida"), m2.id, m2.versao, op(8), null]);
      await c.query("reset role");
      await c.query("update rascunho set atualizado_por = $2 where id = $1", [m2.id, U.juliana]);
      await c.query("set local role authenticated");
      await quem(U.roberto);
      await recusa(SALVAR_O, [PF.roberto, P.MANUTENCAO, doc("Minha"), m2.id, m2.versao, op(9), [op(8)]], "minuta_alterada");
      expect((await minuta()).conteudo).toEqual(doc("Perdida"));
    });
  });
});
