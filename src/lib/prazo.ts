import { FUSO } from "@/lib/formato";

/** Data de hoje (aaaa-mm-dd) no fuso de São Paulo. */
export function hojeISO(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/** Dias de `de` até `ate` (datas aaaa-mm-dd, sem fuso). Negativo se `ate` vem antes. */
export function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
}

/** Data sem hora (coluna date do banco) em dd/mm/aaaa, sem conversão de fuso. */
export function formatarDia(iso: string | null): string {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export type TomSituacao = "perigo" | "alerta" | "marca" | "neutro";
export type Situacao = {
  chave: "vencido" | "hoje" | "risco" | "no_prazo" | "respondido" | "respondido_atraso" | "sem_prazo";
  rotulo: string;
  tom: TomSituacao;
};

const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

/**
 * Situação do prazo, como na caixa do protótipo: vencido, vence hoje, até 3 dias, no prazo ou
 * respondido. Vermelho só para atraso (Fase 2.3): vencer hoje é alerta.
 */
export function situacao(prazo: string | null, concluidoEm: string | null, hoje: string): Situacao {
  if (!prazo) return concluidoEm ? { chave: "respondido", rotulo: "Concluído", tom: "neutro" } : { chave: "sem_prazo", rotulo: "Sem prazo", tom: "neutro" };
  if (concluidoEm) {
    return diasEntre(prazo, concluidoEm) > 0
      ? { chave: "respondido_atraso", rotulo: "Respondido com atraso", tom: "neutro" }
      : { chave: "respondido", rotulo: "Respondido no prazo", tom: "neutro" };
  }
  const n = diasEntre(hoje, prazo);
  if (n < 0) return { chave: "vencido", rotulo: `Vencido há ${plural(-n, "dia", "dias")}`, tom: "perigo" };
  if (n === 0) return { chave: "hoje", rotulo: "Vence hoje", tom: "alerta" };
  if (n <= 3) return { chave: "risco", rotulo: `Vence em ${plural(n, "dia", "dias")}`, tom: "alerta" };
  return { chave: "no_prazo", rotulo: `${plural(n, "dia restante", "dias restantes")}`, tom: "marca" };
}

export type PrazoTipo = "corridos" | "uteis" | "data_fixa";

export function rotuloPrazo(tipo: PrazoTipo | null, dias: number | null): string {
  if (!tipo) return "sem prazo";
  if (tipo === "data_fixa" || dias === null) return "data fixa";
  return `${plural(dias, "dia", "dias")} ${tipo === "uteis" ? (dias === 1 ? "útil" : "úteis") : dias === 1 ? "corrido" : "corridos"}`;
}

export type Restante = { dias: number; texto: string; tom: TomSituacao };

/** Quanto falta para uma data (prazo do órgão ou devolução): "vencido há 2 dias", "vence hoje", "faltam 8 dias". */
export function restante(data: string | null, hoje: string): Restante {
  if (!data) return { dias: Number.POSITIVE_INFINITY, texto: "sem prazo", tom: "neutro" };
  const n = diasEntre(hoje, data);
  if (n < 0) return { dias: n, texto: `vencido há ${plural(-n, "dia", "dias")}`, tom: "perigo" };
  if (n === 0) return { dias: 0, texto: "vence hoje", tom: "alerta" };
  return { dias: n, texto: n === 1 ? "falta 1 dia" : `faltam ${n} dias`, tom: n <= 3 ? "alerta" : "neutro" };
}

export type Indicador = { rotulo: string; texto: string; data: string; tom: TomSituacao };

/**
 * Indicadores de prazo da área (Fase 2.3, seção 7): o prazo do órgão e, se a área deve um retorno
 * programado, o de devolução. O mais urgente vem primeiro; os dois nunca se misturam.
 */
export function indicadoresDePrazo(
  prazoOrgao: string,
  devolver: { para: string; data: string } | null,
  hoje: string,
): Indicador[] {
  const orgao: Indicador = { rotulo: "Prazo do órgão", data: prazoOrgao, ...pick(restante(prazoOrgao, hoje)) };
  if (!devolver) return [orgao];
  const dev: Indicador = { rotulo: `Devolver a ${devolver.para}`, data: devolver.data, ...pick(restante(devolver.data, hoje)) };
  return devolver.data <= prazoOrgao ? [dev, orgao] : [orgao, dev];
}
const pick = (r: Restante) => ({ texto: r.texto, tom: r.tom });

/**
 * Retornos que a área aguarda de outras (Fase 2.3, segunda auditoria): o mais próximo fica em
 * destaque e, quando há vários, "e mais N áreas". O aviso de prazo considera todos: diz quantas
 * áreas devem retornar depois do prazo do órgão (null quando nenhuma).
 */
export function resumoAguardando(total: number, aposPrazo: number): { mais: string | null; aviso: string | null } {
  const outras = total - 1;
  const mais = outras <= 0 ? null : outras === 1 ? "e mais 1 área" : `e mais ${outras} áreas`;
  if (aposPrazo <= 0) return { mais, aviso: null };
  if (total <= 1) return { mais, aviso: "O retorno pedido vence depois do prazo do órgão." };
  const verbo = aposPrazo === 1 ? "tem" : "têm";
  return { mais, aviso: `${aposPrazo} de ${total} áreas aguardadas ${verbo} retorno depois do prazo do órgão.` };
}
