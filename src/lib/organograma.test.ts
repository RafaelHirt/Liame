import { describe, expect, it } from "vitest";
import { type AreaOrg, contarNos, descendentes, hierarquia, montarArvore, opcoesDeLigacao } from "./organograma";

const area = (id: string, o: Partial<AreaOrg> = {}): AreaOrg => ({
  id,
  unidade_id: "U1",
  sigla: id.toUpperCase(),
  nome: `Área ${id}`,
  e_diretoria: false,
  ativa: true,
  ligada_a_id: null,
  especialidade_id: null,
  ...o,
});

const direx = area("direx", { unidade_id: null, e_diretoria: false });
const sup = area("sup", { unidade_id: null, ligada_a_id: "direx" });
const dir = area("dir", { e_diretoria: true, ligada_a_id: "direx" });
const gefin = area("gefin", { ligada_a_id: "dir" });
const gemod = area("gemod", { ligada_a_id: "dir" });
const outra = area("outra", { unidade_id: "U2" });
const todas = [gemod, gefin, dir, sup, direx, outra];

describe("montarArvore", () => {
  it("põe cada área sob a área a que está ligada, diretoria primeiro e depois sigla", () => {
    const arvore = montarArvore(todas, new Map([["gefin", 3]]));
    expect(arvore.map((n) => n.area.id)).toEqual(["direx", "outra"]);
    const daDirex = arvore[0]!.filhas;
    expect(daDirex.map((n) => n.area.id)).toEqual(["dir", "sup"]);
    expect(daDirex[0]!.filhas.map((n) => [n.area.id, n.pessoas])).toEqual([
      ["gefin", 3],
      ["gemod", 0],
    ]);
  });

  it("ligada a uma área fora da lista (outra unidade carregada depois) fica no topo", () => {
    expect(montarArvore([gefin, gemod]).map((n) => n.area.id)).toEqual(["gefin", "gemod"]);
  });

  it("não entra em laço nem some com áreas num ciclo (defensivo: o banco já recusa)", () => {
    const a = area("a", { ligada_a_id: "b" });
    const b = area("b", { ligada_a_id: "a" });
    const arvore = montarArvore([a, b]);
    expect(contarNos(arvore).areas).toBe(2);
  });

  it("conta áreas e níveis", () => {
    expect(contarNos(montarArvore(todas))).toEqual({ areas: 6, niveis: 3 });
  });
});

describe("opcoesDeLigacao", () => {
  it("área de unidade: própria unidade ou corporativa, sem si mesma nem as de baixo", () => {
    expect(opcoesDeLigacao(dir, todas).map((a) => a.id)).toEqual(["direx", "sup"]);
    expect(opcoesDeLigacao(gefin, todas).map((a) => a.id)).toEqual(["dir", "direx", "gemod", "sup"]);
  });

  it("corporativa só se liga a corporativa", () => {
    expect(opcoesDeLigacao(sup, todas).map((a) => a.id)).toEqual(["direx"]);
    expect(opcoesDeLigacao(direx, todas).map((a) => a.id)).toEqual([]);
  });

  it("não oferece área desativada", () => {
    const inativa = area("inativa", { ativa: false });
    expect(opcoesDeLigacao(gefin, [...todas, inativa]).map((a) => a.id)).not.toContain("inativa");
  });

  it("descendentes inclui a própria área e toda a cadeia abaixo", () => {
    expect([...descendentes("direx", todas)].sort()).toEqual(["dir", "direx", "gefin", "gemod", "sup"]);
  });
});

describe("hierarquia (calculada uma vez por tela)", () => {
  it("dá as mesmas opções de opcoesDeLigacao para cada área", () => {
    const h = hierarquia(todas);
    for (const a of todas) expect(h.opcoes(a).map((x) => x.id)).toEqual(opcoesDeLigacao(a, todas).map((x) => x.id));
    expect(h.opcoes({ id: "", unidade_id: "U1" }).map((x) => x.id)).toEqual(opcoesDeLigacao({ id: "", unidade_id: "U1" }, todas).map((x) => x.id));
  });

  it("1.200 áreas em 40 unidades: opções certas e rápido", () => {
    const grande: AreaOrg[] = [area("corp", { unidade_id: null })];
    for (let u = 1; u <= 40; u++) {
      for (let i = 1; i <= 30; i++) {
        grande.push(area(`u${u}-a${i}`, { unidade_id: `u${u}`, ligada_a_id: i === 1 ? "corp" : `u${u}-a1` }));
      }
    }
    expect(grande).toHaveLength(1201);
    const inicio = performance.now();
    const h = hierarquia(grande);
    const total = grande.reduce((n, a) => n + h.opcoes(a).length, 0);
    expect(performance.now() - inicio).toBeLessThan(1500);
    expect(total).toBeGreaterThan(0);
    // A diretoria de uma unidade não pode ficar sob as próprias subordinadas nem sob outra unidade.
    const ops = h.opcoes(grande.find((a) => a.id === "u40-a1")!).map((a) => a.id);
    expect(ops).toEqual(["corp"]);
    expect(h.opcoes(grande.find((a) => a.id === "u40-a30")!).map((a) => a.id)).toHaveLength(30); // corporativa + as 29 outras da unidade
  });
});
