import { describe, expect, it } from "vitest";
import { ambienteVisivel } from "./ambiente";

describe("ambienteVisivel", () => {
  it("só liga a faixa com o valor homologacao", () => {
    expect(ambienteVisivel("homologacao")).toBe("homologacao");
    expect(ambienteVisivel(" Homologacao ")).toBe("homologacao");
    expect(ambienteVisivel("producao")).toBeNull();
    expect(ambienteVisivel("")).toBeNull();
    expect(ambienteVisivel(undefined)).toBeNull();
  });
});
