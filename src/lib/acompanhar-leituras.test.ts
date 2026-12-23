import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acompanharLeituras, INTERVALO_MAXIMO, MARGEM_PRAZO, vencidaNoServidor, type RespostaLeituras } from "./acompanhar-leituras";

const ID = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const T0 = Date.parse("2026-12-23T10:00:00Z");

/** "Servidor" simulado: situação no banco + regra real de vencimento, com latência configurável. */
function servidor(prazo: number, latencia = 100) {
  const banco = new Map<string, string>([[ID, "lendo"]]);
  const chamadas: number[] = [];
  let resposta: ((ids: string[]) => RespostaLeituras) | null = null;
  const consultar = vi.fn(async (ids: string[]): Promise<RespostaLeituras> => {
    const inicio = Date.now();
    chamadas.push(inicio);
    // O banco responde com a situação NO INÍCIO da consulta; a resposta chega depois da latência.
    const fixa = resposta
      ? resposta(ids)
      : ({
          ok: true,
          itens: ids.map((id) => {
            const situacao = banco.get(id) ?? "lendo";
            const p = new Date(prazo).toISOString();
            return { id, situacao, prazo: p, vencida: vencidaNoServidor(situacao, p, inicio) };
          }),
        } as RespostaLeituras);
    await new Promise((r) => setTimeout(r, latencia));
    return fixa;
  });
  return { banco, chamadas, consultar, responder: (f: typeof resposta) => (resposta = f) };
}

describe("acompanhamento das leituras na lista de unidades", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it("servidor decide o vencimento: só depois do prazo + margem, com a leitura pendente", () => {
    const prazo = new Date(T0 + 5_000).toISOString();
    expect(vencidaNoServidor("lendo", prazo, T0 + 5_000)).toBe(false);
    expect(vencidaNoServidor("lendo", prazo, T0 + 5_000 + MARGEM_PRAZO)).toBe(true);
    expect(vencidaNoServidor("proposta", prazo, T0 + 60_000)).toBe(false);
    expect(vencidaNoServidor("lendo", null, T0 + 60_000)).toBe(false);
  });

  it("I1: consulta iniciada antes do prazo, resposta atrasada e leitura concluída nesse intervalo: não interrompe; mostra o resultado", async () => {
    const prazo = T0 + 5_000;
    const s = servidor(prazo, 1_200); // a resposta da consulta dos 4 s só chega aos 5,2 s
    const aoMudar = vi.fn();
    const aoInterromper = vi.fn();
    const a = acompanharLeituras({ prazos: new Map([[ID, prazo]]), consultar: s.consultar, oculta: () => false, aoMudar, aoInterromper });
    await vi.advanceTimersByTimeAsync(4_000); // consulta começa aos 4 s (leitura pendente)
    await vi.advanceTimersByTimeAsync(800);
    s.banco.set(ID, "proposta"); // a leitura termina aos 4,8 s
    await vi.advanceTimersByTimeAsync(400); // resposta antiga chega aos 5,2 s: "lendo", não vencida
    expect(aoInterromper).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(aoMudar).toHaveBeenCalled();
    expect(aoInterromper).not.toHaveBeenCalled();
    a.parar();
  });

  it("interrupção só com confirmação do servidor (consulta iniciada depois do prazo)", async () => {
    const prazo = T0 + 5_000;
    const s = servidor(prazo);
    const aoInterromper = vi.fn();
    const a = acompanharLeituras({ prazos: new Map([[ID, prazo]]), consultar: s.consultar, oculta: () => false, aoMudar: vi.fn(), aoInterromper });
    await vi.advanceTimersByTimeAsync(5_000 + MARGEM_PRAZO + 1_000);
    expect(aoInterromper).toHaveBeenCalledWith([ID]);
    const n = s.chamadas.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.chamadas.length).toBe(n); // confirmada: para de consultar
    a.parar();
  });

  it("conclusão normal: atualiza a lista", async () => {
    const prazo = T0 + 120_000;
    const s = servidor(prazo);
    const aoMudar = vi.fn();
    const a = acompanharLeituras({ prazos: new Map([[ID, prazo]]), consultar: s.consultar, oculta: () => false, aoMudar, aoInterromper: vi.fn() });
    await vi.advanceTimersByTimeAsync(4_500);
    expect(aoMudar).not.toHaveBeenCalled();
    s.banco.set(ID, "proposta");
    await vi.advanceTimersByTimeAsync(4_500);
    expect(aoMudar).toHaveBeenCalledTimes(1);
    a.parar();
  });

  it("I2: falhas ou respostas vazias depois do prazo: espera crescente até 60 s, sem ciclo curto, estado mantido", async () => {
    const prazo = T0 - 1_000; // já vencido
    for (const falha of [() => ({ ok: false }) as RespostaLeituras, () => ({ ok: true, itens: [] }) as RespostaLeituras]) {
      vi.setSystemTime(T0);
      const s = servidor(prazo);
      s.responder(falha);
      const aoInterromper = vi.fn();
      const aoMudar = vi.fn();
      const a = acompanharLeituras({ prazos: new Map([[ID, prazo]]), consultar: s.consultar, oculta: () => false, aoMudar, aoInterromper });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(s.chamadas.length).toBeLessThanOrEqual(2); // antes: 11 em 10 s
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      // 4 + 8 + 16 + 32 + 60 + 60…: em 10 min, no máximo ~13 tentativas
      expect(s.chamadas.length).toBeLessThanOrEqual(14);
      const gaps = s.chamadas.slice(1).map((t, k) => t - s.chamadas[k]!);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(INTERVALO_MAXIMO + 200);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(7_900);
      expect(aoInterromper).not.toHaveBeenCalled();
      expect(aoMudar).not.toHaveBeenCalled();
      a.parar();
    }
  });

  it("I2: nunca duas consultas ao mesmo tempo (consulta lenta)", async () => {
    const prazo = T0 + 120_000;
    const s = servidor(prazo, 30_000);
    const a = acompanharLeituras({ prazos: new Map([[ID, prazo]]), consultar: s.consultar, oculta: () => false, aoMudar: vi.fn(), aoInterromper: vi.fn() });
    await vi.advanceTimersByTimeAsync(4_000);
    a.voltou();
    a.voltou();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(s.chamadas.length).toBe(1);
    a.parar();
  });

  it("depois de uma falha, a resposta válida volta ao ritmo normal", async () => {
    const prazo = T0 + 600_000;
    const s = servidor(prazo);
    s.responder(() => ({ ok: false }));
    const a = acompanharLeituras({ prazos: new Map([[ID, prazo]]), consultar: s.consultar, oculta: () => false, aoMudar: vi.fn(), aoInterromper: vi.fn() });
    await vi.advanceTimersByTimeAsync(4_200 + 8_200); // 2 falhas
    s.responder(null);
    await vi.advanceTimersByTimeAsync(16_200); // 3ª tentativa, ok
    const n = s.chamadas.length;
    await vi.advanceTimersByTimeAsync(4_200);
    expect(s.chamadas.length).toBe(n + 1);
    a.parar();
  });

  it("aba oculta não consulta; ao voltar consulta na hora, uma vez, para todas as leituras", async () => {
    const prazo = T0 + 5_000;
    const s = servidor(prazo);
    s.banco.set(ID2, "lendo");
    let oculta = true;
    const aoMudar = vi.fn();
    const aoInterromper = vi.fn();
    const a = acompanharLeituras({
      prazos: new Map([
        [ID, prazo],
        [ID2, prazo],
      ]),
      consultar: s.consultar,
      oculta: () => oculta,
      aoMudar,
      aoInterromper,
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(s.chamadas.length).toBe(0);
    s.banco.set(ID, "proposta"); // terminou enquanto a aba estava oculta, prazo já passou
    oculta = false;
    a.voltou();
    await vi.advanceTimersByTimeAsync(200);
    expect(s.consultar).toHaveBeenCalledTimes(1);
    expect(s.consultar.mock.calls[0]![0]).toEqual([ID, ID2]);
    expect(aoMudar).toHaveBeenCalled();
    expect(aoInterromper).not.toHaveBeenCalled();
    a.parar();
  });
});
