import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, conectar } from "./helpers";

// Caixa de Ideias do Ambiente Liame: só a equipe Liame (com segundo fator) lê e mexe; o check leva
// a ideia para "Já implementado" e desmarcar devolve; nada é apagado.

const EQUIPE = "50000000-0000-4000-8000-000000000009"; // implantacao@liame.test (seed)
const MARTA = ID.usuario.marta; // administração da HMTJ: não é da equipe

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

async function como(usuario: string, aal: "aal1" | "aal2") {
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: usuario, role: "authenticated", aal })]);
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

describe("Caixa de Ideias", () => {
  it("equipe anota, dá o check, desmarca; ninguém mais lê ou mexe; nada é apagado", async () => {
    await c.query("begin");
    try {
      await como(EQUIPE, "aal2");
      const id = (await c.query("select public.criar_ideia('Exportar o Controle em planilha', 'funcionalidade', 'Pedido fictício de teste.') as id")).rows[0]!.id as string;
      expect((await c.query("select titulo, categoria, implementada_em from ideia where id = $1", [id])).rows).toEqual([
        { titulo: "Exportar o Controle em planilha", categoria: "funcionalidade", implementada_em: null },
      ]);

      // Check: vai para "Já implementado", com quem e quando; repetir o check não muda a data.
      await c.query("select public.marcar_ideia($1, true)", [id]);
      const feita = (await c.query("select implementada_em, implementada_por from ideia where id = $1", [id])).rows[0]!;
      expect(feita.implementada_por).toBe(EQUIPE);
      expect(feita.implementada_em).not.toBeNull();
      await c.query("select public.marcar_ideia($1, true)", [id]);
      expect((await c.query("select implementada_em from ideia where id = $1", [id])).rows[0]!.implementada_em).toEqual(feita.implementada_em);

      // Desmarcar devolve à lista de ideias.
      await c.query("select public.marcar_ideia($1, false)", [id]);
      expect((await c.query("select implementada_em, implementada_por from ideia where id = $1", [id])).rows[0]).toEqual({ implementada_em: null, implementada_por: null });

      // Validações do banco.
      await expect(tenta("select public.criar_ideia('ab')")).rejects.toMatchObject({ code: "23514" });
      await expect(tenta("select public.criar_ideia('Ideia válida', 'outra')")).rejects.toMatchObject({ code: "23514" });
      await expect(tenta("select public.marcar_ideia('00000000-0000-4000-8000-000000000000', true)")).rejects.toMatchObject({ hint: "nao_encontrado" });

      // Sem escrita direta nem apagar.
      await expect(tenta("insert into ideia (titulo) values ('Direto na tabela')")).rejects.toMatchObject({ code: "42501" });
      await expect(tenta("delete from ideia where id = $1", [id])).rejects.toMatchObject({ code: "42501" });
      await c.query("reset role");
      await expect(tenta("delete from ideia where id = $1", [id])).rejects.toThrow();

      // Equipe sem segundo fator: não lê nem mexe.
      await como(EQUIPE, "aal1");
      expect((await c.query("select id from ideia")).rows).toEqual([]);
      await expect(tenta("select public.criar_ideia('Sem segundo fator')")).rejects.toMatchObject({ hint: "sem_permissao" });
      await expect(tenta("select public.marcar_ideia($1, true)", [id])).rejects.toMatchObject({ hint: "sem_permissao" });

      // Cliente (administração de entidade): não lê nem mexe.
      await como(MARTA, "aal2");
      expect((await c.query("select id from ideia")).rows).toEqual([]);
      await expect(tenta("select public.criar_ideia('Ideia de cliente')")).rejects.toMatchObject({ hint: "sem_permissao" });
      await expect(tenta("select public.marcar_ideia($1, true)", [id])).rejects.toMatchObject({ hint: "sem_permissao" });
    } finally {
      await c.query("rollback");
    }
  });
});
