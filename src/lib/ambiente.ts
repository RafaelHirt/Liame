/**
 * Ambiente mostrado na faixa (Fase 2.5a). Só visual: o que é bloqueio (ex.: "ver como", 2.5c)
 * nunca depende de variável pública.
 */
export function ambienteVisivel(valor = process.env.NEXT_PUBLIC_LIAME_AMBIENTE): "homologacao" | null {
  return valor?.trim().toLowerCase() === "homologacao" ? "homologacao" : null;
}
