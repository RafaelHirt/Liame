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

/**
 * Consulta da caixa. Além das abas, "abertos" (Entrada e Gerados juntos) só existe para os
 * endereços antigos do Controle de Processos; não aparece como aba.
 */
export type AbaConsulta = AbaCaixa | "abertos";
/** Filtros dos endereços antigos que não têm chip próprio: vence hoje e próximos 3 dias (sem hoje). */
export type FiltroConsulta = FiltroRapido | "vence-hoje" | "proximos";

/** Entrada e Gerados são o que está aberto na área (vw_controle); Encaminhados e Todos vêm de vw_caixa_area. */
export const abaAberta = (aba: AbaConsulta) => aba === "entrada" || aba === "gerados" || aba === "abertos";

type Busca = Record<string, string | undefined>;

/** Aba do endereço (?caixa=). Endereço antigo ou inválido: Entrada. */
export function lerAba(b: Busca): AbaCaixa {
  return ABAS_CAIXA.find((a) => a.chave === b.caixa)?.chave ?? "entrada";
}

const PRAZO_ANTIGO: Record<string, FiltroConsulta> = { vencidos: "vencidos", vence_hoje: "vence-hoje", proximos: "proximos" };
const PRAZO_NOVO_PARA_ANTIGO: Partial<Record<FiltroConsulta, string>> = { vencidos: "vencidos", "vence-hoje": "vence_hoje", proximos: "proximos" };

export type Consulta = { aba: AbaConsulta; filtro: FiltroConsulta | null; meus: boolean };

/**
 * Aba e filtro do endereço. ?caixa= e ?filtro= são os atuais. Os endereços antigos do Controle de
 * Processos (?prazo=vencidos|vence_hoje|proximos e ?ver=meus, combináveis) continuam mostrando
 * exatamente o que mostravam: o que está aberto na área (recebidos e gerados), com o mesmo
 * critério de prazo e só os atribuídos à pessoa quando havia ?ver=meus.
 */
export function lerConsulta(b: Busca): Consulta {
  const antigo = !b.caixa && !b.filtro && (!!PRAZO_ANTIGO[b.prazo ?? ""] || b.ver === "meus");
  if (antigo) return { aba: "abertos", filtro: PRAZO_ANTIGO[b.prazo ?? ""] ?? null, meus: b.ver === "meus" };
  return { aba: lerAba(b), filtro: FILTROS_RAPIDOS.find((f) => f.chave === b.filtro)?.chave ?? null, meus: false };
}

/** Parâmetros de endereço antigo que reproduzem uma consulta "abertos" (paginação, visão, ordem). */
export function enderecoAntigo(c: Consulta): Record<string, string> {
  const r: Record<string, string> = {};
  const prazo = c.filtro ? PRAZO_NOVO_PARA_ANTIGO[c.filtro] : undefined;
  if (prazo) r.prazo = prazo;
  if (c.meus) r.ver = "meus";
  return r;
}

/** Condição declarativa aplicada pelo servidor sobre a consulta da aba. */
export type Condicao =
  | { tipo: "eq"; coluna: string; valor: string | boolean }
  | { tipo: "lt" | "lte" | "gt" | "gte"; coluna: string; valor: string }
  | { tipo: "nulo"; coluna: string }
  | { tipo: "naoNulo"; coluna: string }
  | { tipo: "ou"; expressao: string };

/** Condições da aba (vw_caixa_area; Entrada/Gerados no vw_controle só usam a origem). */
export function condicoesDaAba(aba: AbaConsulta): Condicao[] {
  switch (aba) {
    case "entrada":
      return [{ tipo: "eq", coluna: "origem", valor: "recebido" }];
    case "gerados":
      return [{ tipo: "eq", coluna: "origem", valor: "gerado" }];
    case "encaminhados":
      return [{ tipo: "eq", coluna: "encaminhado", valor: true }];
    case "todos":
    case "abertos":
      return [];
  }
}

/**
 * Condições do filtro rápido. Prazo: só providências e só processo em aberto (como os
 * contadores do Início); "Até 3 dias" inclui hoje. "Com retorno": na Entrada e em Gerados, o
 * retorno que a área deve; em Encaminhados, o que ela aguarda; em Todos, qualquer um dos dois.
 */
export function condicoesDoFiltro(aba: AbaConsulta, filtro: FiltroConsulta | null, hoje: string, userId: string, meus = false): Condicao[] {
  const dono: Condicao[] = meus ? [{ tipo: "eq", coluna: "atribuida_a", valor: userId }] : [];
  return [...dono, ...condicoesSoDoFiltro(aba, filtro, hoje, userId)];
}

function condicoesSoDoFiltro(aba: AbaConsulta, filtro: FiltroConsulta | null, hoje: string, userId: string): Condicao[] {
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
    case "vence-hoje":
      return prazo([{ tipo: "eq", coluna: "prazo", valor: hoje }]);
    case "proximos":
      return prazo([
        { tipo: "gt", coluna: "prazo", valor: hoje },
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
