const BASE = "http://liame.interno";

/**
 * Destino seguro para depois do login: só caminhos da própria aplicação.
 * Usa o parser de URL (o mesmo comportamento do navegador, que descarta tabulações e quebras
 * de linha e trata "\" como "/"), confere a origem e recusa caminhos que começam com "//".
 */
export function destinoSeguro(volta: string | null | undefined): string {
  if (!volta || !volta.startsWith("/")) return "/";
  try {
    const url = new URL(volta, BASE);
    if (url.origin !== BASE) return "/";
    const destino = url.pathname + url.search + url.hash;
    return destino.startsWith("//") ? "/" : destino;
  } catch {
    return "/";
  }
}
