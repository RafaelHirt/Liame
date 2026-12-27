import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { pendentesDepois } from "./documento-formatado";
import { falhaIncerta } from "./erros";

// Conferência do PR #33, I2: a conexão pode cair entre o navegador e o Liame (a ação lança erro)
// ou entre o Liame e o banco (o cliente do Supabase devolve a falha como resultado, sem lançar).
// Nos dois casos o resultado é incerto e o código da tentativa fica pendente.
describe("gravação com resultado incerto", () => {
  it("o cliente real do Supabase devolve falha de rede como resultado sem código: incerta", async () => {
    // Endereço local fechado: a conexão é recusada (nenhum dado sai da máquina).
    const sb = createClient("http://127.0.0.1:9", "chave-ficticia", { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.rpc("salvar_minuta_formatada", { p_perfil: null });
    expect(data).toBeNull();
    expect(error).not.toBeNull();
    expect(falhaIncerta(error)).toBe(true);
  });

  it("recusas do banco têm código: definitivas, nada foi gravado", () => {
    for (const code of ["P0001", "23514", "42501", "PGRST202", "57014"]) expect(falhaIncerta({ code, message: "x" })).toBe(false);
  });

  it("duas falhas incertas seguidas guardam os dois códigos; recusa definitiva não acrescenta; sucesso limpa", () => {
    // Mesma sequência da conferência: falha devolvida como resultado, duas vezes, depois sucesso.
    let p: string[] = [];
    p = pendentesDepois(p, "a", { ok: false, incerto: true });
    expect(p).toEqual(["a"]);
    p = pendentesDepois(p, "b", { ok: false, incerto: true });
    expect(p).toEqual(["a", "b"]);
    p = pendentesDepois(p, "c", { ok: false });
    expect(p).toEqual(["a", "b"]);
    p = pendentesDepois(p, "d", { ok: true });
    expect(p).toEqual([]);
    expect(pendentesDepois(Array.from({ length: 100 }, (_, i) => String(i)), "x", { ok: false, incerto: true })).toHaveLength(100);
  });
});
