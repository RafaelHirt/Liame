import { perfisAtuantes } from "@/lib/atuacao";
import type { Sessao } from "@/lib/sessao";

/**
 * Perfil com que a pessoa trata a Entrada: o de uma área do Corporativo (onde fica o protocolo) ou,
 * sem ele, o da administração. O banco confere se esse perfil pode conferir; iniciar processo exige
 * área (regra atual de autuar).
 */
export function perfilDaEntrada(s: Sessao) {
  return (
    perfisAtuantes(s).find((p) => p.unidade_id === null && p.area_id !== null) ??
    s.perfisNaEntidade.find((p) => p.papel === "admin_entidade") ??
    null
  );
}
