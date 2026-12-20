import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mensagemDeErro, mensagemJaAtribuido } from "./erros";

describe("mensagemDeErro", () => {
  it("usa o motivo informado pelo banco quando existe", () => {
    expect(mensagemDeErro({ code: "23514", hint: "area_com_perfis" })).toMatch(/Transfira-as/);
    expect(mensagemDeErro({ code: "23514", hint: "unidade_inativa" })).toMatch(/unidade está inativa/);
  });

  it("cai no código quando o motivo é desconhecido", () => {
    expect(mensagemDeErro({ code: "23505", hint: "outro" })).toBe("Já existe um cadastro com essa sigla.");
    expect(mensagemDeErro({ code: "42501" })).toBe("Você não tem permissão para esta ação.");
  });

  it("nunca repassa a mensagem interna do banco", () => {
    expect(mensagemDeErro({ code: "XX000", message: "detalhe interno" })).toBe("Não foi possível salvar. Tente novamente.");
    expect(mensagemDeErro(null)).toBe("Não foi possível salvar. Tente novamente.");
  });

  it("todo motivo (hint) levantado nas migrações tem mensagem em português", () => {
    const pasta = join(__dirname, "../../supabase/migrations");
    const sql = readdirSync(pasta).map((f) => readFileSync(join(pasta, f), "utf8")).join("\n");
    const motivos = [...new Set([...sql.matchAll(/hint = '([a-z_]+)'/g)].map((m) => m[1]!))];
    expect(motivos.length).toBeGreaterThan(10);
    const genericas = ["Já existe", "Você não tem permissão para esta ação.", "Referência inválida", "Algum campo", "Não foi possível"];
    for (const hint of motivos) {
      const msg = mensagemDeErro({ code: "P0001", hint });
      expect(genericas.some((g) => msg.startsWith(g)), `sem mensagem para ${hint}`).toBe(false);
    }
  });
});

describe("mensagemJaAtribuido", () => {
  it("traz o nome de quem assumiu antes", () => {
    expect(mensagemJaAtribuido("Juliana Costa")).toBe("Este processo acabou de ser assumido por Juliana Costa. A tela foi atualizada.");
  });
  it("sem nome, mensagem genérica", () => {
    expect(mensagemJaAtribuido(null)).toMatch(/outra pessoa/);
    expect(mensagemJaAtribuido("  ")).toMatch(/outra pessoa/);
  });
});

