import type { Perfil, Sessao } from "@/lib/sessao";

/** Perfis que tramitam processos (o monitor e o ente público só acompanham ou enviam). */
export function perfisAtuantes(s: Sessao): Perfil[] {
  return s.perfisNaEntidade.filter((p) => p.papel === "admin_entidade" || p.papel === "diretor" || p.papel === "area");
}

/**
 * Perfil com que o usuário está agindo. Vem do parâmetro `como` (quando ele tem mais de um);
 * por padrão, o primeiro perfil com área (diretoria ou área técnica), depois a administração.
 */
export function perfilEmUso(s: Sessao, como?: string | null): Perfil | null {
  const atuantes = perfisAtuantes(s);
  return (
    atuantes.find((p) => p.id === como) ??
    atuantes.find((p) => p.area_id) ??
    atuantes[0] ??
    null
  );
}
