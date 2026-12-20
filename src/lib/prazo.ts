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
export function formatarDia(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export type TomSituacao = "perigo" | "alerta" | "marca" | "neutro";
export type Situacao = {
  chave: "vencido" | "hoje" | "risco" | "no_prazo" | "respondido" | "respondido_atraso";
  rotulo: string;
  tom: TomSituacao;
};

const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

/** Situação do prazo, como na caixa do protótipo: vencido, vence hoje, até 3 dias, no prazo ou respondido. */
export function situacao(prazo: string, concluidoEm: string | null, hoje: string): Situacao {
  if (concluidoEm) {
    return diasEntre(prazo, concluidoEm) > 0
      ? { chave: "respondido_atraso", rotulo: "Respondido com atraso", tom: "neutro" }
      : { chave: "respondido", rotulo: "Respondido no prazo", tom: "neutro" };
  }
  const n = diasEntre(hoje, prazo);
  if (n < 0) return { chave: "vencido", rotulo: `Vencido há ${plural(-n, "dia", "dias")}`, tom: "perigo" };
  if (n === 0) return { chave: "hoje", rotulo: "Vence hoje", tom: "perigo" };
  if (n <= 3) return { chave: "risco", rotulo: `Vence em ${plural(n, "dia", "dias")}`, tom: "alerta" };
  return { chave: "no_prazo", rotulo: `${plural(n, "dia restante", "dias restantes")}`, tom: "marca" };
}

export type PrazoTipo = "corridos" | "uteis" | "data_fixa";

export function rotuloPrazo(tipo: PrazoTipo, dias: number | null): string {
  if (tipo === "data_fixa" || dias === null) return "data fixa";
  return `${plural(dias, "dia", "dias")} ${tipo === "uteis" ? (dias === 1 ? "útil" : "úteis") : dias === 1 ? "corrido" : "corridos"}`;
}
