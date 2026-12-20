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

/**
 * Alerta do topo da caixa. Vencidos (ou vencendo hoje) têm prioridade; sem eles, os que vencem
 * nos próximos 3 dias ainda geram um aviso preventivo. Null quando não há nada a avisar.
 */
export function alertaPrazo(vencidos: number, emRisco: number): AlertaPrazo | null {
  if (vencidos > 0) {
    return {
      tom: "perigo",
      destaque: vencidos === 1 ? "1 processo com prazo vencido ou vencendo hoje." : `${vencidos} processos com prazo vencido ou vencendo hoje.`,
      complemento: emRisco === 0 ? null : emRisco === 1 ? "Outro vence nos próximos 3 dias." : `Outros ${emRisco} vencem nos próximos 3 dias.`,
    };
  }
  if (emRisco > 0) {
    return {
      tom: "alerta",
      destaque: emRisco === 1 ? "1 processo vence nos próximos 3 dias." : `${emRisco} processos vencem nos próximos 3 dias.`,
      complemento: null,
    };
  }
  return null;
}

/** Tom do retorno programado: vencido (antes de hoje), vencendo em até 3 dias, ou no prazo. */
export function tomRetorno(data: string, hoje: string): "perigo" | "alerta" | "neutro" {
  if (data < hoje) return "perigo";
  return data <= somarDias(hoje, 3) ? "alerta" : "neutro";
}
