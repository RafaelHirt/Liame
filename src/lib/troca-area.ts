/** Telas de lista que aceitam o perfil em uso (`como`): a troca volta à mesma tela, só com ele. */
const LISTAS = new Set(["/", "/processos", "/pesquisa", "/retornos", "/acompanhamento", "/marcadores", "/modelos"]);
const PROCESSO = /^\/processos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Destino de "trocar de área" (Fase 2.5a, I3). Regra única do menu no nome e do seletor
 * "Área em que estou" das telas:
 * - perfil que age (com área), tela de lista: a mesma tela, só com `como` (filtros, marcador,
 *   página e `volta` da área anterior são descartados);
 * - perfil que age, tela de um processo: o Controle da área nova, com `trocou` = id do processo.
 *   Nunca abre o processo na área nova, porque isso registraria um recebimento sem abertura
 *   intencional;
 * - perfil só de consulta (sem área): o mesmo processo, consultado (consultar não recebe), ou a
 *   Pesquisa, a tela de quem consulta;
 * - demais telas (estrutura, usuários, feriados): o Início da área nova.
 */
export function destinoDaTroca(caminho: string, perfilId: string, opcoes: { consulta?: boolean } = {}): string {
  const como = `como=${encodeURIComponent(perfilId)}`;
  const processo = PROCESSO.exec(caminho);
  if (opcoes.consulta) return processo ? `/processos/${processo[1]!.toLowerCase()}?${como}` : `/pesquisa?${como}`;
  if (processo) return `/processos?${como}&trocou=${processo[1]!.toLowerCase()}`;
  if (LISTAS.has(caminho)) return `${caminho}?${como}`;
  return `/?${como}`;
}

/** Seletor dos campos de texto dentro de formulários (os que podem ter edição em andamento). */
export const SELETOR_CAMPOS_EDITAVEIS =
  "form textarea, form input:not([type]), form input[type=text], form input[type=date], form input[type=number]";

type Campo = { value: string; defaultValue: string; semAviso: boolean };

/** Há edição em andamento: algum campo de formulário com valor diferente do inicial (fora os marcados sem aviso). */
export function haTextoNaoSalvo(campos: Iterable<Campo>): boolean {
  for (const c of campos) if (!c.semAviso && c.value !== c.defaultValue) return true;
  return false;
}

export const AVISO_TEXTO_NAO_SALVO = "Há texto não salvo neste formulário. Trocar de área descarta o texto.";
