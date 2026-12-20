import { describe, expect, it } from "vitest";
import { destinoDaTroca, haTextoNaoSalvo } from "./troca-area";

const P = "40000000-0000-4000-8000-0000000000AA";
const NOVO = "30000000-0000-4000-8000-000000000002";

describe("destinoDaTroca", () => {
  it("telas de lista: a mesma tela só com o perfil novo (filtros e volta descartados)", () => {
    expect(destinoDaTroca("/processos", NOVO)).toBe(`/processos?como=${NOVO}`);
    expect(destinoDaTroca("/", NOVO)).toBe(`/?como=${NOVO}`);
    expect(destinoDaTroca("/pesquisa", NOVO)).toBe(`/pesquisa?como=${NOVO}`);
    expect(destinoDaTroca("/marcadores", NOVO)).toBe(`/marcadores?como=${NOVO}`);
  });

  it("tela de processo: vai ao Controle da área nova com o aviso, nunca abre o processo (não registra recebimento)", () => {
    const d = destinoDaTroca(`/processos/${P}`, NOVO);
    expect(d).toBe(`/processos?como=${NOVO}&trocou=${P.toLowerCase()}`);
    expect(d.startsWith(`/processos/`)).toBe(false);
  });

  it("demais telas e caminhos desconhecidos: o Início da área nova", () => {
    expect(destinoDaTroca("/estrutura", NOVO)).toBe(`/?como=${NOVO}`);
    expect(destinoDaTroca("/processos/novo", NOVO)).toBe(`/?como=${NOVO}`);
    expect(destinoDaTroca("//fora.example", NOVO)).toBe(`/?como=${NOVO}`);
  });

  it("perfil só de consulta: o processo consultado (não recebe) ou a Pesquisa", () => {
    expect(destinoDaTroca(`/processos/${P}`, NOVO, { consulta: true })).toBe(`/processos/${P.toLowerCase()}?como=${NOVO}`);
    expect(destinoDaTroca("/processos", NOVO, { consulta: true })).toBe(`/pesquisa?como=${NOVO}`);
    expect(destinoDaTroca("/estrutura", NOVO, { consulta: true })).toBe(`/pesquisa?como=${NOVO}`);
  });

  it("codifica o perfil", () => {
    expect(destinoDaTroca("/processos", "a&b")).toBe("/processos?como=a%26b");
  });
});

describe("haTextoNaoSalvo", () => {
  const campo = (value: string, defaultValue = "", semAviso = false) => ({ value, defaultValue, semAviso });
  it("acusa campo alterado pelo usuário", () => {
    expect(haTextoNaoSalvo([campo(""), campo("inicial", "inicial")])).toBe(false);
    expect(haTextoNaoSalvo([campo("Despacho em edição")])).toBe(true);
    expect(haTextoNaoSalvo([campo("mudou", "inicial")])).toBe(true);
  });
  it("ignora campos marcados sem aviso (busca)", () => {
    expect(haTextoNaoSalvo([campo("busca", "", true)])).toBe(false);
  });
});
