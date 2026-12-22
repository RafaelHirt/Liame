import { describe, expect, it } from "vitest";
import { type ArquivoVencido, armazenamento, type Balde, limparOriginais, removerConfirmado } from "../../supabase/functions/_shared/limpeza";

// I2 da auditoria do PR #13: o laço da Edge Function limpar-importacoes, com dublês do banco e do
// Storage (arquivos fictícios).

function cenario(total: number, falhaNoLote?: (n: number) => boolean) {
  const arquivos: ArquivoVencido[] = Array.from({ length: total }, (_, i) => ({ id: String(i).padStart(6, "0"), caminho: `e/i/${i}` }));
  const removidos = new Set<string>();
  let lote = 0;
  let relogio = 0;
  return {
    removidos,
    deps: {
      async listar(depois: string | null, limite: number) {
        return arquivos.filter((a) => !removidos.has(a.id) && (depois === null || a.id > depois)).slice(0, limite);
      },
      async remover(caminhos: string[]) {
        lote++;
        return falhaNoLote?.(lote) ? { erro: "StorageError" } : { removidos: caminhos };
      },
      async ausentes() {
        return [];
      },
      async marcar(ids: string[]) {
        const novos = ids.filter((id) => !removidos.has(id));
        novos.forEach((id) => removidos.add(id));
        return novos.length;
      },
      agora: () => (relogio += 10),
    },
  };
}

describe("limpeza dos originais", () => {
  it("percorre mais de 1.000 arquivos em lotes, sem limite fixo", async () => {
    const c = cenario(1105);
    const r = await limparOriginais(c.deps, 60_000);
    expect(r).toEqual({ ok: true, removidos: 1105, falhas: 0, lotes: 12, completa: true });
    expect(c.removidos.size).toBe(1105);
  });

  it("falha parcial do Storage: o lote não é marcado, os outros seguem, o resultado é falha", async () => {
    const c = cenario(250, (n) => n === 2);
    const r = await limparOriginais(c.deps, 60_000);
    expect(r).toEqual({ ok: false, removidos: 150, falhas: 100, lotes: 3, completa: true });
    // Repetir é seguro: a próxima execução pega só o lote que falhou.
    const c2 = await limparOriginais({ ...c.deps, remover: async (caminhos: string[]) => ({ removidos: caminhos }) }, 60_000);
    expect(c2).toEqual({ ok: true, removidos: 100, falhas: 0, lotes: 1, completa: true });
    expect(c.removidos.size).toBe(250);
  });

  it("I2 da reauditoria: sucesso parcial dentro de um lote só marca o que saiu comprovadamente", async () => {
    const c = cenario(100);
    // O Storage devolve 98 dos 100: e/i/7 já não existia (ausência confirmada); e/i/42 continua lá.
    const r = await limparOriginais(
      {
        ...c.deps,
        remover: async (caminhos: string[]) => ({ removidos: caminhos.filter((x) => x !== "e/i/7" && x !== "e/i/42") }),
        ausentes: async (caminhos: string[]) => caminhos.filter((x) => x === "e/i/7"),
      },
      60_000,
    );
    expect(r).toEqual({ ok: false, removidos: 99, falhas: 1, lotes: 1, completa: true });
    expect(c.removidos.has("000042")).toBe(false);
    expect(c.removidos.has("000007")).toBe(true);
  });

  it("tempo da execução esgotado: para entre lotes e devolve falha (incompleta)", async () => {
    const c = cenario(1000);
    const r = await limparOriginais(c.deps, 25);
    expect(r.ok).toBe(false);
    expect(r.completa).toBe(false);
    expect(r.removidos).toBeLessThan(1000);
  });
});

describe("remoção confirmada sobre o Storage (I2 da conferência final: arquivo recusado)", () => {
  // Bucket fictício: `presentes` é o que existe; remove devolve o que a resposta simula.
  function balde(presentes: Set<string>, opcoes: { devolveVazio?: boolean; listaFalha?: boolean; apagaDeVerdade?: boolean } = {}): Balde {
    return {
      async remove(caminhos) {
        const saiu = caminhos.filter((c) => presentes.has(c));
        if (opcoes.apagaDeVerdade !== false) saiu.forEach((c) => presentes.delete(c));
        return { data: opcoes.devolveVazio ? [] : saiu.map((name) => ({ name })), error: null };
      },
      async list(pasta, { search }) {
        if (opcoes.listaFalha) return { data: null, error: { message: "falha" } };
        return { data: [...presentes].filter((c) => c === `${pasta}/${search}`).map((c) => ({ name: c.slice(pasta.length + 1) })), error: null };
      },
    };
  }
  const C = "e/i/recusado.pdf";

  it("resposta vazia sem erro com o arquivo ainda lá: não confirma (fica pendente para a limpeza diária)", async () => {
    expect(await removerConfirmado(armazenamento(balde(new Set([C]), { devolveVazio: true, apagaDeVerdade: false })), [C])).toEqual([]);
  });
  it("resposta vazia sem erro, mas o arquivo de fato saiu: confirma pela conferência", async () => {
    expect(await removerConfirmado(armazenamento(balde(new Set([C]), { devolveVazio: true })), [C])).toEqual([C]);
  });
  it("devolvido pelo Storage: confirma; conferência com erro: na dúvida, não confirma", async () => {
    expect(await removerConfirmado(armazenamento(balde(new Set([C]))), [C])).toEqual([C]);
    expect(await removerConfirmado(armazenamento(balde(new Set([C]), { devolveVazio: true, listaFalha: true })), [C])).toEqual([]);
  });
});
