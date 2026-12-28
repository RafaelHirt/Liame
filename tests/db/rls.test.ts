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

const TABELAS = [
  "entidade", "unidade", "area", "orgao_externo", "perfil", "monitor_unidade",
  "feriado", "processo", "processo_area", "documento", "andamento", "acesso_documento",
] as const;
const COM_ENTIDADE_FIXA = [
  "unidade", "area", "orgao_externo", "perfil", "monitor_unidade", "feriado", "processo", "processo_area",
] as const;

const coluna = async (sql: string, params: unknown[] = []) =>
  (await c.query(sql, params)).rows.map((r) => Object.values(r)[0] as string).sort();

/** Roda um comando que deve falhar sem abortar a transação do teste (usa savepoint). */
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

/** Executa como superusuário dentro de uma transação desfeita no fim (para montar cenários). */
async function cenario<T>(fn: () => Promise<T>): Promise<T> {
  await c.query("begin");
  try {
    return await fn();
  } finally {
    await c.query("rollback");
  }
}

describe("RLS ligado em todas as tabelas", () => {
  it("toda tabela do schema public tem row level security", async () => {
    const { rows } = await c.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(rows).toEqual([]);
  });

  it("toda tabela de negócio (exceto entidade e as de plataforma) tem entidade_id", async () => {
    // Plataforma (Fase 2.5a), acima das entidades e sem dado de cliente: a equipe Liame e o
    // catálogo único de especialidades; na 2.5b1, o catálogo padrão de cargos e a configuração da
    // plataforma; a Caixa de Ideias da equipe; o cadastro público dos entes e seus organogramas. Qualquer tabela nova fora desta lista precisa de entidade_id.
    const { rows } = await c.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and c.relname not in ('entidade', 'equipe_liame', 'especialidade', 'cargo_padrao', 'plataforma_config', 'ideia', 'ente_publico', 'ente_setor')
        and not exists (select 1 from pg_attribute a
                        where a.attrelid = c.oid and a.attname = 'entidade_id' and not a.attisdropped)`);
    expect(rows).toEqual([]);
  });
});

describe("isolamento entre entidades", () => {
  it("admin da HMTJ só enxerga a própria entidade, unidades e áreas", async () => {
    await como(c, ID.usuario.marta, async () => {
      expect(await coluna("select sigla from entidade")).toEqual(["HMTJ"]);
      expect(await coluna("select sigla from unidade")).toEqual(["HCRI", "HEAL", "UPAS"]);
      const caminhos = await coluna("select caminho from vw_area");
      expect(caminhos).toHaveLength(16); // + 4 Protocolos (Corporativo, HEAL, HCRI, UPAS: I7 do PR #35)
      expect(caminhos.every((x) => x.startsWith("HMTJ/"))).toBe(true);
      expect(await coluna("select sigla from orgao_externo")).not.toContain("SMS/CONT");
    });
  });

  it("admin da FAUR não lê nada da HMTJ", async () => {
    await como(c, ID.usuario.helena, async () => {
      expect(await coluna("select sigla from entidade")).toEqual(["FAUR"]);
      for (const tabela of ["unidade", "area", "orgao_externo", "perfil", "monitor_unidade"]) {
        const { rows } = await c.query(`select 1 from ${tabela} where entidade_id = $1`, [ID.entidade.HMTJ]);
        expect(rows, tabela).toEqual([]);
      }
    });
  });

  it("admin da FAUR não cria área na HMTJ", async () => {
    await como(c, ID.usuario.helena, async () => {
      await expect(
        tenta(
          "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'INVAS', 'Invasão')",
          [ID.entidade.HMTJ, ID.unidade.HEAL],
        ),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("admin da FAUR não altera unidade nem perfil da HMTJ", async () => {
    await como(c, ID.usuario.helena, async () => {
      expect((await c.query("update unidade set nome = 'Alterado' where id = $1", [ID.unidade.HEAL])).rowCount).toBe(0);
      expect(
        (await c.query("update perfil set nome_exibicao = 'Alterado' where id = $1", [ID.perfil.juliana])).rowCount,
      ).toBe(0);
    });
  });

  it("admin não cria área ligando unidade de outra entidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        tenta(
          "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'XPTO', 'Cruzada')",
          [ID.entidade.HMTJ, ID.unidade.UPAN],
        ),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it.each(COM_ENTIDADE_FIXA)("nenhuma linha de %s muda de entidade (nem pela Liame)", async (tabela) => {
    await cenario(async () => {
      await expect(
        tenta(`update ${tabela} set entidade_id = $1 where entidade_id = $2`, [ID.entidade.FAUR, ID.entidade.HMTJ]),
      ).rejects.toThrow(/entidade_id não pode ser alterado/);
    });
  });
});

describe("monitor da Liame", () => {
  it("lê só as unidades que acompanha, mesmo dentro da própria entidade", async () => {
    await como(c, ID.usuario.bianca, async () => {
      expect(await coluna("select sigla from entidade")).toEqual(["HMTJ"]);
      expect(await coluna("select sigla from unidade")).toEqual(["HCRI", "HEAL"]);
      const caminhos = await coluna("select caminho from vw_area");
      expect(caminhos).toContain("HMTJ/DIREX"); // nível da entidade
      expect(caminhos.some((x) => x.startsWith("HMTJ/UPAS/"))).toBe(false);
      expect(caminhos).toHaveLength(14); // + Protocolos do Corporativo, da HEAL e do HCRI (I7 do PR #35)
      const { rows } = await c.query("select unidade_id from monitor_unidade order by unidade_id");
      expect(rows.map((r) => r.unidade_id)).toEqual([ID.unidade.HEAL, ID.unidade.HCRI]);
    });
  });

  it("com outro papel na entidade, mantém o acesso pleno desse papel", async () => {
    await cenario(async () => {
      await c.query(
        "insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'diretor', 'Bianca (diretoria executiva)')",
        [ID.usuario.bianca, ID.entidade.HMTJ],
      );
      await como(c, ID.usuario.bianca, async () => {
        expect(await coluna("select sigla from unidade")).toEqual(["HCRI", "HEAL", "UPAS"]);
      });
    });
  });

  it("perfil de monitor desativado perde a leitura das atribuições e das unidades", async () => {
    await cenario(async () => {
      await c.query("update perfil set ativo = false where id = $1", [ID.perfil.bianca]);
      await como(c, ID.usuario.bianca, async () => {
        expect((await c.query("select 1 from monitor_unidade")).rows).toEqual([]);
        expect((await c.query("select 1 from unidade")).rows).toEqual([]);
        expect((await c.query("select 1 from area")).rows).toEqual([]);
      });
    });
  });

  it("monitor_unidade não aceita perfil que não é de monitor", async () => {
    await cenario(async () => {
      await expect(
        tenta("insert into monitor_unidade (perfil_id, unidade_id, entidade_id) values ($1, $2, $3)", [
          ID.perfil.juliana,
          ID.unidade.HEAL,
          ID.entidade.HMTJ,
        ]),
      ).rejects.toThrow(/não é monitor/);
    });
  });
});

describe("papéis dentro da entidade", () => {
  it("admin cria e desativa área sem perfis na própria unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query(
        "insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'GEQUA', 'Gerência de Qualidade')",
        [ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      const r = await c.query("update area set ativa = false where sigla = 'GEQUA' returning ativa");
      expect(r.rows).toEqual([{ ativa: false }]);
    });
  });

  it("área não muda de unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        tenta("update area set unidade_id = $1 where id = $2", [ID.unidade.HCRI, ID.area.HEAL_GEMOD]),
      ).rejects.toThrow(/não pode mudar de unidade/);
    });
  });

  it("usuário de área lê a estrutura mas não cria área", async () => {
    await como(c, ID.usuario.juliana, async () => {
      expect((await c.query("select id from vw_area")).rowCount).toBe(16); // + 4 Protocolos (I7 do PR #35)
      await expect(
        tenta(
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

  it("admin não concede papel de monitor, nem criando nem alterando perfil existente", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        tenta(
          "insert into perfil (user_id, entidade_id, papel, nome_exibicao) values ($1, $2, 'monitor_liame', 'Falso monitor')",
          [ID.usuario.juliana, ID.entidade.HMTJ],
        ),
      ).rejects.toThrow(/row-level security/);
      await expect(
        tenta("update perfil set papel = 'monitor_liame', area_id = null, unidade_id = null where id = $1", [
          ID.perfil.juliana,
        ]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("admin não altera o perfil de um monitor da Liame", async () => {
    await como(c, ID.usuario.marta, async () => {
      const r = await c.query("update perfil set ativo = false where id = $1", [ID.perfil.bianca]);
      expect(r.rowCount).toBe(0);
    });
  });

  it("usuário comum só lê o próprio perfil", async () => {
    await como(c, ID.usuario.cofin, async () => {
      const { rows } = await c.query("select user_id from perfil");
      expect(rows).toEqual([{ user_id: ID.usuario.cofin }]);
    });
  });
});

describe("integridade da estrutura", () => {
  it("diretoria de unidade exige unidade", async () => {
    await cenario(async () => {
      await expect(
        tenta("update area set e_diretoria = true, e_diretoria_executiva = false where id = $1", [ID.area.DIREX]),
      ).rejects.toThrow(/area_diretoria_exige_unidade/);
    });
  });

  it("não há duas diretorias ativas na mesma unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        tenta(
          "insert into area (entidade_id, unidade_id, sigla, nome, e_diretoria) values ($1, $2, 'DIR2', 'Segunda diretoria', true)",
          [ID.entidade.HMTJ, ID.unidade.HEAL],
        ),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  it("diretoria com perfil ativo não é desativada sem transferir o perfil", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(tenta("update area set ativa = false where id = $1", [ID.area.HEAL_DIR])).rejects.toThrow(
        /perfis ativos lotados nesta área/,
      );
    });
  });

  it("troca de diretoria: transfere o perfil, desativa a antiga, a nova assume; a antiga não volta", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query(
        "insert into area (id, entidade_id, unidade_id, sigla, nome) values ($1, $2, $3, 'DIRG', 'Nova diretoria')",
        [ID.area.NOVA, ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      await c.query("update perfil set area_id = $1 where id = $2", [ID.area.NOVA, ID.perfil.carlos]);
      // Processos abertos na diretoria antiga precisam ir para a nova antes da desativação.
      await expect(tenta("update area set ativa = false where id = $1", [ID.area.HEAL_DIR])).rejects.toThrow(
        /processos abertos nesta área/,
      );
      await c.query("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.marta, ID.area.HEAL_DIR, ID.area.NOVA]);
      await c.query("update area set ativa = false where id = $1", [ID.area.HEAL_DIR]);
      await c.query("update area set e_diretoria = true where id = $1", [ID.area.NOVA]);
      await expect(tenta("update area set ativa = true where id = $1", [ID.area.HEAL_DIR])).rejects.toThrow(
        /duplicate key/,
      );
    });
  });

  it("perfil não aponta para área de outra unidade da mesma entidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(
        tenta(
          "insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Incoerente')",
          [ID.usuario.roberto, ID.entidade.HMTJ, ID.unidade.HCRI, ID.area.HEAL_GEMOD],
        ),
      ).rejects.toThrow(/não pertence à unidade/);
      await expect(
        tenta("update perfil set unidade_id = $1 where id = $2", [ID.unidade.HCRI, ID.perfil.juliana]),
      ).rejects.toThrow(/não pertence à unidade/);
    });
  });

  it("perfil ativo não é lotado em área inativa", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query(
        "insert into area (id, entidade_id, unidade_id, sigla, nome, ativa) values ($1, $2, $3, 'INAT', 'Inativa', false)",
        [ID.area.NOVA, ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      await expect(
        tenta("update perfil set area_id = $1 where id = $2", [ID.area.NOVA, ID.perfil.juliana]),
      ).rejects.toThrow(/área inativa/);
    });
  });

  it("perfil inativo em área desativada: reativar falha, transferir para área disponível e reativar funciona", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query("update perfil set ativo = false where id = $1", [ID.perfil.juliana]);
      await c.query(
        "insert into area (id, entidade_id, unidade_id, sigla, nome) values ($1, $2, $3, 'GEMOD2', 'Nova gerência')",
        [ID.area.NOVA, ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      // Caixa sem ninguém não recebe: alguém é lotado na nova gerência antes da redistribuição.
      await c.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto Lima')",
        [ID.usuario.roberto, ID.entidade.HMTJ, ID.unidade.HEAL, ID.area.NOVA]);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.marta, ID.area.HEAL_GEMOD, ID.area.NOVA]);
      await c.query("update area set ativa = false where id = $1", [ID.area.HEAL_GEMOD]);
      await expect(tenta("update perfil set ativo = true where id = $1", [ID.perfil.juliana])).rejects.toThrow(
        /área inativa/,
      );
      await c.query("update perfil set area_id = $1 where id = $2", [ID.area.NOVA, ID.perfil.juliana]);
      await c.query("update perfil set ativo = true where id = $1", [ID.perfil.juliana]);
      const r = await c.query("select ativo, area_id from perfil where id = $1", [ID.perfil.juliana]);
      expect(r.rows[0]).toEqual({ ativo: true, area_id: ID.area.NOVA });
    });
  });

  it("diretor desativado após troca de diretoria: reativação exige transferir para a nova diretoria", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query("update perfil set ativo = false where id = $1", [ID.perfil.carlos]);
      await c.query(
        "insert into area (id, entidade_id, unidade_id, sigla, nome) values ($1, $2, $3, 'DIRG', 'Nova diretoria')",
        [ID.area.NOVA, ID.entidade.HMTJ, ID.unidade.HEAL],
      );
      // Caixa sem ninguém não recebe: alguém é lotado na nova diretoria antes da redistribuição.
      await c.query("insert into perfil (user_id, entidade_id, papel, unidade_id, area_id, nome_exibicao) values ($1, $2, 'area', $3, $4, 'Roberto Lima')",
        [ID.usuario.roberto, ID.entidade.HMTJ, ID.unidade.HEAL, ID.area.NOVA]);
      await c.query("select public.redistribuir_processos($1, $2, $3)", [ID.perfil.marta, ID.area.HEAL_DIR, ID.area.NOVA]);
      await c.query("update area set ativa = false where id = $1", [ID.area.HEAL_DIR]);
      await c.query("update area set e_diretoria = true where id = $1", [ID.area.NOVA]);
      await expect(tenta("update perfil set ativo = true where id = $1", [ID.perfil.carlos])).rejects.toThrow(
        /área inativa/,
      );
      // A diretoria antiga não volta (índice de diretoria única): a saída é transferir.
      await expect(tenta("update area set ativa = true where id = $1", [ID.area.HEAL_DIR])).rejects.toThrow(
        /duplicate key/,
      );
      await c.query("update perfil set area_id = $1 where id = $2", [ID.area.NOVA, ID.perfil.carlos]);
      await c.query("update perfil set ativo = true where id = $1", [ID.perfil.carlos]);
      const r = await c.query("select ativo, area_id from perfil where id = $1", [ID.perfil.carlos]);
      expect(r.rows[0]).toEqual({ ativo: true, area_id: ID.area.NOVA });
    });
  });

  it("unidade com perfis ativos não é desativada", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(tenta("update unidade set ativa = false where id = $1", [ID.unidade.HEAL])).rejects.toThrow(
        /perfis ativos lotados nesta unidade/,
      );
    });
  });

  it("unidade inativa: áreas ficam indisponíveis e não se cria nem reativa área nela", async () => {
    await como(c, ID.usuario.marta, async () => {
      await c.query("update perfil set ativo = false where id = $1", [ID.perfil.upas_dir]); // pessoa fictícia da UPAS sai
      await c.query("update area set ativa = false where id = $1", [ID.area.UPAS_DIR]);
      await c.query("update area set ativa = true where id = $1", [ID.area.UPAS_DIR]);
      await c.query("update unidade set ativa = false where id = $1", [ID.unidade.UPAS]);
      const { rows } = await c.query("select ativa, disponivel from vw_area where id = $1", [ID.area.UPAS_DIR]);
      expect(rows).toEqual([{ ativa: true, disponivel: false }]);
      await expect(
        tenta("insert into area (entidade_id, unidade_id, sigla, nome) values ($1, $2, 'NOVA', 'Nova')", [
          ID.entidade.HMTJ,
          ID.unidade.UPAS,
        ]),
      ).rejects.toThrow(/unidade está inativa/);
      await c.query("update area set ativa = false where id = $1", [ID.area.UPAS_DIR]);
      await expect(tenta("update area set ativa = true where id = $1", [ID.area.UPAS_DIR])).rejects.toThrow(
        /unidade está inativa/,
      );
      // Reativar a unidade devolve a disponibilidade sem mexer no estado das áreas.
      await c.query("update unidade set ativa = true where id = $1", [ID.unidade.UPAS]);
      const depois = await c.query("select ativa, disponivel from vw_area where id = $1", [ID.area.UPAS_DIR]);
      expect(depois.rows).toEqual([{ ativa: false, disponivel: false }]);
    });
  });
});

describe("operações proibidas", () => {
  it.each(TABELAS)("visitante anônimo não lê %s", async (tabela) => {
    await como(c, null, async () => {
      await expect(tenta(`select 1 from ${tabela}`)).rejects.toThrow(/permission denied/);
    });
  });

  it.each(TABELAS)("ninguém apaga linhas de %s (nem o admin)", async (tabela) => {
    await como(c, ID.usuario.marta, async () => {
      await expect(tenta(`delete from ${tabela} where entidade_id is not null`)).rejects.toThrow(
        /permission denied|column "entidade_id" does not exist/,
      );
    });
  });

  it("admin não cria entidade nem escreve em monitor_unidade", async () => {
    await como(c, ID.usuario.marta, async () => {
      await expect(tenta("insert into entidade (sigla, nome) values ('NOVA', 'Nova entidade')")).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        tenta("insert into monitor_unidade (perfil_id, unidade_id, entidade_id) values ($1, $2, $3)", [
          ID.perfil.bianca,
          ID.unidade.UPAS,
          ID.entidade.HMTJ,
        ]),
      ).rejects.toThrow(/permission denied/);
    });
  });
});
