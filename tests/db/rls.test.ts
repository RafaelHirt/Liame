import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ID, como, conectar } from "./helpers";

let c: Client;
beforeAll(async () => {
  c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

const siglas = async (sql: string, params: unknown[] = []) =>
  (await c.query(sql, params)).rows.map((r) => r.sigla ?? r.caminho).sort();

describe("RLS ligado em todas as tabelas", () => {
  it("toda tabela do schema public tem row level security", async () => {
    const { rows } = await c.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(rows).toEqual([]);
  });

  it("toda tabela de negócio (exceto entidade) tem entidade_id", async () => {
    const { rows } = await c.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'entidade'
        and not exists (select 1 from pg_attribute a
                        where a.attrelid = c.oid and a.attname = 'entidade_id' and not a.attisdropped)`);
    expect(rows).toEqual([]);
  });
});

describe("isolamento entre entidades", () => {
  it("admin da HMTJ só enxerga a própria entidade, unidades e áreas", async () => {
    await como(c, ID.usuario.marta, async () => {
      expect(await siglas("select sigla from entidade")).toEqual(["HMTJ"]);
      expect(await siglas("select sigla from unidade")).toEqual(["HCRI", "HEAL"]);
      const caminhos = await siglas("select caminho from vw_area");
      expect(caminhos).toHaveLength(11);
      expect(caminhos.every((x) => x.startsWith("HMTJ/"))).toBe(true);
      expect(await siglas("select sigla from orgao_externo")).not.toContain("SMS/CONT");
    });
  });

  it("admin da FAUR não lê nada da HMTJ", async () => {
    await como(c, ID.usuario.helena, async () => {
      expect(await siglas("select sigla from entidade")).toEqual(["FAUR"]);
      const { rows } = await c.query("select id from area where entidade_id = $1", [ID.entidade.HMTJ]);
      expect(rows).toEqual([]);
      const perfis = await c.query("select id from perfil where entidade_id = $1", [ID.entidade.HMTJ]);
      expect(perfis.rows).toEqual([]);
    });
  });

  it("admin da FAUR não cria área na HMTJ", async () => {
    await como(c, ID.usuario.helena, async () => {
      await expect(
        c.query(
          "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'INVAS', 'Invasão')",
          [ID.entidade.HMTJ, ID.unidade.HEAL],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("admin da FAUR não altera unidade da HMTJ", async () => {
    await como(c, ID.usuario.helena, async () => {
      const r = await c.query("update unidade set nome = 'Alterado' where id = $1", [ID.unidade.HEAL]);
      expect(r.rowCount).toBe(0);
    });
  });

  it("admin não cria área ligando unidade de outra entidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        c.query(
          "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'XPTO', 'Cruzada')",
          [ID.entidade.HMTJ, ID.unidade.UPAN],
        ),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it("nenhuma linha muda de entidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        c.query("update orgao_externo set entidade_id = $1 where sigla = 'SES/COFIN'", [ID.entidade.FAUR]),
      ).rejects.toThrow(/entidade_id não pode ser alterado|row-level security/);
    });
  });
});

describe("papéis dentro da entidade", () => {
  it("admin cria e desativa área na própria unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query(
        "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'GEQUA', 'Gerência de Qualidade')",
        [ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      const r = await c.query("update area set ativa = false where sigla = 'GEQUA' returning ativa");
      expect(r.rows).toEqual([{ ativa: false }]);
    });
  });

  it("diretoria desativada pode ser substituída, mas não reativada com outra ativa", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query("update area set ativa = false where unidade_id = $1 and e_diretoria", [ID.unidade.HEAL]);
      await c.query(
        "insert into area (entidade_id, unidade_id, sigla, nome, e_diretoria) values ($1, $2, 'DIRG', 'Nova diretoria', true)",
        [ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      await expect(
        c.query("update area set ativa = true where unidade_id = $1 and sigla = 'DIR'", [ID.unidade.HEAL]),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  it("não há duas diretorias ativas na mesma unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        c.query(
          "insert into area (entidade_id, unidade_id, sigla, nome, e_diretoria) values ($1, $2, 'DIR2', 'Segunda diretoria', true)",
          [ID.entidade.HMTJ, ID.unidade.HEAL],
        ),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  it("área não muda de unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        c.query("update area set unidade_id = $1 where id = $2", [ID.unidade.HCRI, ID.area.HEAL_GEMOD]),
      ).rejects.toThrow(/não pode mudar de unidade/);
    });
  });

  it("usuário de área lê a estrutura mas não cria área", async () => {
    await como(c, ID.usuario.juliana, async () => {
      expect((await c.query("select id from vw_area")).rowCount).toBe(11);
      await expect(
        c.query(
          "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'NOVA', 'Nova área')",
          [ID.entidade.HMTJ, ID.unidade.HEAL],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("diretor não altera a estrutura", async () => {
    await como(c, ID.usuario.carlos, async () => {
      const r = await c.query("update area set nome = 'Outro nome' where id = $1", [ID.area.HEAL_GEMOD]);
      expect(r.rowCount).toBe(0);
    });
  });

  it("admin da entidade não concede papel de monitor da Liame", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        c.query(
          "insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'monitor_liame', 'Falso monitor')",
          [ID.usuario.juliana, ID.entidade.HMTJ],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("usuário comum só lê o próprio perfil", async () => {
    await como(c, ID.usuario.cofin, async () => {
      const { rows } = await c.query("select user_id from perfil");
      expect(rows).toEqual([{ user_id: ID.usuario.cofin }]);
    });
  });

  it("monitora da Liame lê as unidades que acompanha", async () => {
    await como(c, ID.usuario.bianca, async () => {
      const { rows } = await c.query("select unidade_id from monitor_unidade order by unidade_id");
      expect(rows.map((r) => r.unidade_id)).toEqual([ID.unidade.HEAL, ID.unidade.HCRI]);
      expect(await siglas("select sigla from entidade")).toEqual(["HMTJ"]);
    });
  });
});

describe("operações proibidas", () => {
  it("visitante anônimo não lê nenhuma tabela", async () => {
    await como(c, null, async () => {
      await expect(c.query("select * from entidade")).rejects.toThrow(/permission denied/);
    });
  });

  it("ninguém apaga estrutura (nem o admin)", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(c.query("delete from area where id = $1", [ID.area.HEAL_GEMOD])).rejects.toThrow(
        /permission denied/,
      );
    });
  });

  it("monitor_unidade não aceita perfil que não é de monitor", async () => {
    await expect(
      c.query(
        "insert into monitor_unidade (perfil_id, unidade_id, entidade_id) values ('60000000-0000-4000-8000-000000000003', $1, $2)",
        [ID.unidade.HEAL, ID.entidade.HMTJ],
      ),
    ).rejects.toThrow(/não é monitor/);
  });
});
