import { somarDias } from "@/lib/caixa";

// Caixa da área (Pacote Cliente, etapa 1 — docs/PLANO-pacote-cliente.md, itens 1.1 e 1.2).
// Regras puras (sem banco) para as abas e os filtros rápidos; processos.ts aplica no banco.

export const ABAS_CAIXA = [
  { chave: "entrada", rotulo: "Entrada" },
  { chave: "gerados", rotulo: "Gerados" },
  { chave: "encaminhados", rotulo: "Encaminhados" },
  { chave: "todos", rotulo: "Todos" },
] as const;
export type AbaCaixa = (typeof ABAS_CAIXA)[number]["chave"];

export const FILTROS_RAPIDOS = [
  { chave: "vencidos", rotulo: "Vencidos" },
  { chave: "ate-3-dias", rotulo: "Até 3 dias" },
  { chave: "mais-de-3-dias", rotulo: "Mais de 3 dias" },
  { chave: "meus", rotulo: "Atribuídos a mim" },
  { chave: "retorno", rotulo: "Com retorno" },
] as const;
export type FiltroRapido = (typeof FILTROS_RAPIDOS)[number]["chave"];

/** Entrada e Gerados são o que está aberto na área (vw_controle); Encaminhados e Todos vêm de vw_caixa_area. */
export const abaAberta = (aba: AbaCaixa) => aba === "entrada" || aba === "gerados";

type Busca = Record<string, string | undefined>;

/** Aba do endereço (?caixa=). Endereço antigo ou inválido: Entrada. */
export function lerAba(b: Busca): AbaCaixa {
  return ABAS_CAIXA.find((a) => a.chave === b.caixa)?.chave ?? "entrada";
}

/**
 * Filtro rápido do endereço (?filtro=). Aceita os endereços antigos do Controle de Processos
 * (?prazo=vencidos|vence_hoje|proximos e ?ver=meus), para links salvos não quebrarem.
 */
export function lerFiltro(b: Busca): FiltroRapido | null {
  const novo = FILTROS_RAPIDOS.find((f) => f.chave === b.filtro)?.chave;
  if (novo) return novo;
  if (b.prazo === "vencidos") return "vencidos";
  if (b.prazo === "vence_hoje" || b.prazo === "proximos") return "ate-3-dias";
  if (b.ver === "meus") return "meus";
  return null;
}

/** Condição declarativa aplicada pelo servidor sobre a consulta da aba. */
export type Condicao =
  | { tipo: "eq"; coluna: string; valor: string | boolean }
  | { tipo: "lt" | "lte" | "gt" | "gte"; coluna: string; valor: string }
  | { tipo: "nulo"; coluna: string }
  | { tipo: "naoNulo"; coluna: string }
  | { tipo: "ou"; expressao: string };

/** Condições da aba (vw_caixa_area; Entrada/Gerados no vw_controle só usam a origem). */
export function condicoesDaAba(aba: AbaCaixa): Condicao[] {
  switch (aba) {
    case "entrada":
      return [{ tipo: "eq", coluna: "origem", valor: "recebido" }];
    case "gerados":
      return [{ tipo: "eq", coluna: "origem", valor: "gerado" }];
    case "encaminhados":
      return [{ tipo: "eq", coluna: "encaminhado", valor: true }];
    case "todos":
      return [];
  }
}

/**
 * Condições do filtro rápido. Prazo: só providências e só processo em aberto (como os
 * contadores do Início); "Até 3 dias" inclui hoje. "Com retorno": na Entrada e em Gerados, o
 * retorno que a área deve; em Encaminhados, o que ela aguarda; em Todos, qualquer um dos dois.
 */
export function condicoesDoFiltro(aba: AbaCaixa, filtro: FiltroRapido | null, hoje: string, userId: string): Condicao[] {
  const aberto: Condicao[] = abaAberta(aba) ? [] : [{ tipo: "nulo", coluna: "concluido_em" }];
  const prazo = (c: Condicao[]): Condicao[] => [{ tipo: "eq", coluna: "papel", valor: "providencias" }, ...aberto, ...c];
  switch (filtro) {
    case null:
      return [];
    case "vencidos":
      return prazo([{ tipo: "lt", coluna: "prazo", valor: hoje }]);
    case "ate-3-dias":
      return prazo([
        { tipo: "gte", coluna: "prazo", valor: hoje },
        { tipo: "lte", coluna: "prazo", valor: somarDias(hoje, 3) },
      ]);
    case "mais-de-3-dias":
      return prazo([{ tipo: "gt", coluna: "prazo", valor: somarDias(hoje, 3) }]);
    case "meus":
      return [{ tipo: "eq", coluna: "atribuida_a", valor: userId }];
    case "retorno":
      if (abaAberta(aba)) return [{ tipo: "naoNulo", coluna: "retorno_data" }];
      if (aba === "encaminhados") return [{ tipo: "naoNulo", coluna: "aguardando_data" }];
      return [{ tipo: "ou", expressao: "retorno_data.not.is.null,aguardando_data.not.is.null" }];
  }
}

/** "Com quem está" sem a própria área (ela já é a caixa que se está vendo). */
export function comQuemEsta(providencias: string[], propria: string): string[] {
  return providencias.filter((c) => c !== propria);
}
