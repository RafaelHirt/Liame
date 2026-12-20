/** Regras puras do Controle de Processos e da Pesquisa (filtros, paginação, busca, alertas). */

export const FILTROS_CAIXA = ["abertos", "risco", "respondidos", "todos"] as const;
export type FiltroCaixa = (typeof FILTROS_CAIXA)[number];
export const POR_PAGINA = 50;

/** Soma dias a uma data aaaa-mm-dd (sem fuso). */
export function somarDias(iso: string, dias: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Termo de busca seguro para o filtro `or` do PostgREST: sem curingas, aspas, vírgulas nem
 * parênteses (que mudariam o filtro). Vazio se não sobrar nada.
 */
export function termoBusca(q: string): string {
  return q.replace(/[^\p{L}\p{N}\s./º°-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export type AlertaPrazo = { tom: "perigo" | "alerta"; destaque: string; complemento: string | null };
export type ContagemPrazos = { vencidos: number; venceHoje: number; proximos: number };

const qtd = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/**
 * Alerta do topo do Controle e da Pesquisa. Separa vencidos (antes de hoje, vermelho) dos que
 * vencem hoje e nos próximos 3 dias (aviso), com a mesma regra dos contadores do Início.
 * Null quando não há nada a avisar.
 */
export function alertaPrazo(c: ContagemPrazos): AlertaPrazo | null {
  const resto = [
    c.venceHoje > 0 ? (c.venceHoje === 1 ? "1 vence hoje" : `${c.venceHoje} vencem hoje`) : null,
    c.proximos > 0 ? (c.proximos === 1 ? "1 vence nos próximos 3 dias" : `${c.proximos} vencem nos próximos 3 dias`) : null,
  ].filter(Boolean);
  const frase = (partes: (string | null)[]) => (partes.length ? `${partes.join("; ")}.` : null);
  if (c.vencidos > 0) {
    return { tom: "perigo", destaque: `${qtd(c.vencidos, "processo com prazo vencido", "processos com prazo vencido")}.`, complemento: frase(resto) };
  }
  if (c.venceHoje > 0) {
    return {
      tom: "alerta",
      destaque: `${qtd(c.venceHoje, "processo vence hoje", "processos vencem hoje")}.`,
      complemento: frase(resto.slice(1)),
    };
  }
  if (c.proximos > 0) {
    return { tom: "alerta", destaque: `${qtd(c.proximos, "processo vence", "processos vencem")} nos próximos 3 dias.`, complemento: null };
  }
  return null;
}

/** Tom do retorno programado: vencido (antes de hoje), vencendo em até 3 dias, ou no prazo. */
export function tomRetorno(data: string, hoje: string): "perigo" | "alerta" | "neutro" {
  if (data < hoje) return "perigo";
  return data <= somarDias(hoje, 3) ? "alerta" : "neutro";
}
