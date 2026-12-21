import { describe, expect, it } from "vitest";
import { AVISO_ENTIDADE_TROCADA, conferirEntidade, perfilDeOutraEntidade } from "./entidade-do-formulario";

const A = "10000000-0000-4000-8000-00000000000a";
const B = "10000000-0000-4000-8000-00000000000b";
const form = (v?: string) => {
  const f = new FormData();
  if (v !== undefined) f.set("_entidade", v);
  return f;
};

describe("conferirEntidade", () => {
  it("mesma entidade: segue", () => {
    expect(conferirEntidade(form(A), { entidade: { id: A } } as never)).toBeNull();
  });
  it("formulário aberto em A, sessão agora em B (outra aba): recusa", () => {
    expect(conferirEntidade(form(A), { entidade: { id: B } } as never)).toEqual({ mensagem: AVISO_ENTIDADE_TROCADA });
  });
  it("sem o campo: recusa (fail-closed)", () => {
    expect(conferirEntidade(form(), { entidade: { id: A } } as never)).toEqual({ mensagem: AVISO_ENTIDADE_TROCADA });
  });
});

describe("perfilDeOutraEntidade", () => {
  const s = { entidade: { id: B }, perfis: [{ id: "p1", entidade_id: A }, { id: "p2", entidade_id: B }] } as never;
  it("perfil da pessoa em outra entidade", () => {
    expect(perfilDeOutraEntidade(s, "p1")).toBe(true);
    expect(perfilDeOutraEntidade(s, "p2")).toBe(false);
    expect(perfilDeOutraEntidade(s, "x")).toBe(false);
  });
});
