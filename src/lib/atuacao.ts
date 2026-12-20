import type { Perfil, Sessao } from "@/lib/sessao";

/**
 * Áreas em que o usuário pode estar (como a unidade do SEI): perfis de administração, diretoria
 * ou área técnica que têm área. Sem área, o perfil só consulta pela Pesquisa.
 */
export function perfisAtuantes(s: Sessao): Perfil[] {
  return s.perfisNaEntidade.filter(
    (p) => (p.papel === "admin_entidade" || p.papel === "diretor" || p.papel === "area") && p.area_id !== null,
  );
}

/** Área em que o usuário está: a do parâmetro `como` (quando tem mais de uma) ou a primeira. */
export function perfilEmUso(s: Sessao, como?: string | null): Perfil | null {
  const atuantes = perfisAtuantes(s);
  return atuantes.find((p) => p.id === como) ?? atuantes[0] ?? null;
}

/** Perfil que age: administração, diretoria ou área técnica com área. */
export function eAtuante(p: Perfil | null): boolean {
  return !!p && (p.papel === "admin_entidade" || p.papel === "diretor" || p.papel === "area") && p.area_id !== null;
}

/**
 * Perfil em uso para consultar (Pesquisa, processo): qualquer perfil da pessoa na entidade, para
 * incluir os de consulta (administração ou diretoria sem área, monitoria). Sem escolha, o da
 * administração (vê toda a entidade), senão a área em que se está, senão o primeiro perfil.
 * O banco mostra só o que esse perfil vê.
 */
export function perfilDeLeitura(s: Sessao, como?: string | null): Perfil | null {
  return (
    s.perfisNaEntidade.find((p) => p.id === como) ??
    s.perfisNaEntidade.find((p) => p.papel === "admin_entidade") ??
    perfilEmUso(s) ??
    s.perfisNaEntidade[0] ??
    null
  );
}
