export const FUSO = "America/Sao_Paulo";

const fmtData = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Data no padrão dd/mm/aaaa, sempre no fuso de São Paulo. */
export function formatarData(valor: string | Date): string {
  return fmtData.format(typeof valor === "string" ? new Date(valor) : valor);
}

const fmtDataHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Data e hora (dd/mm/aaaa hh:mm) no fuso de São Paulo. */
export function formatarDataHora(valor: string | Date): string {
  return fmtDataHora.format(typeof valor === "string" ? new Date(valor) : valor).replace(",", "");
}

export const SIGLA_REGEX = /^[A-Z0-9]{2,12}$/;

/** Normaliza uma sigla digitada: sem espaços nas pontas, maiúscula, sem acento. */
export function normalizarSigla(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

export type Papel = "admin_entidade" | "diretor" | "area" | "monitor_liame" | "ente_publico";

export const ROTULO_PAPEL: Record<Papel, string> = {
  admin_entidade: "Administração da entidade",
  diretor: "Diretoria",
  area: "Área técnica",
  monitor_liame: "Monitor da Liame",
  ente_publico: "Ente Público",
};

export function iniciais(nome: string): string {
  return nome
    .replace(/\(.*?\)/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}
