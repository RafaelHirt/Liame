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

/** Telas de onde se abre um processo; só para elas o botão de voltar do processo aponta. */
const ORIGENS_DO_PROCESSO = new Set(["/", "/processos", "/pesquisa", "/retornos", "/acompanhamento", "/marcadores", "/caixas"]);
const PROCESSO = /^\/processos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Endereço de volta da tela do processo (Fase 2.3, seção 10): só caminhos internos conhecidos
 * (Início, Controle, Pesquisa, Retornos, Acompanhamento, Marcadores ou outro processo). Fora
 * disso, o Controle com o perfil em uso.
 */
export function voltaDoProcesso(volta: string | null | undefined, como: string): string {
  const padrao = `/processos?como=${encodeURIComponent(como)}`;
  if (!volta || !volta.startsWith("/") || volta.startsWith("//")) return padrao;
  try {
    const url = new URL(volta, BASE);
    if (url.origin !== BASE) return padrao;
    if (!ORIGENS_DO_PROCESSO.has(url.pathname) && !PROCESSO.test(url.pathname)) return padrao;
    const destino = url.pathname + url.search;
    return destino.startsWith("//") ? padrao : destino;
  } catch {
    return padrao;
  }
}

/** Rótulo do botão de voltar do processo, pela tela de origem. */
export function rotuloVolta(destino: string): string {
  const caminho = destino.split("?")[0];
  if (caminho === "/") return "Início";
  if (caminho === "/pesquisa") return "Pesquisa";
  if (caminho === "/retornos") return "Retorno programado";
  if (caminho === "/acompanhamento") return "Acompanhamento especial";
  if (caminho === "/marcadores") return "Marcadores";
  if (caminho === "/caixas") return "Caixas sem usuários habilitados";
  if (caminho.startsWith("/processos/")) return "Processo anterior";
  return "Controle de Processos";
}
