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

/** Caminho no padrão SEI: ENTIDADE/UNIDADE/AREA (sem unidade = área do nível da entidade). */
export function caminhoArea(entidade: string, unidade: string | null, area: string): string {
  return [entidade, unidade, area].filter(Boolean).join("/");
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
