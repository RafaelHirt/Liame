export type EntidadeEscolhivel = { id: string; sigla: string; situacao: "implantacao" | "ativa" | "suspensa" };

/** Cookie com a entidade escolhida pela pessoa (só preferência: o banco confere o acesso). */
export const COOKIE_ENTIDADE = "liame_entidade";

/**
 * Entidade em uso, entre as que a pessoa tem perfil e o banco deixa ler (Fase 2.5a; auditoria do
 * PR #9): a escolhida por ela (cookie), se ainda vale; senão a primeira ATIVA em ordem de sigla;
 * senão a primeira. Assim, administrar uma entidade em implantação nunca tranca o trabalho
 * operacional em outra entidade ativa (grupos hospitalares).
 */
export function escolherEntidade<E extends EntidadeEscolhivel>(entidades: E[], escolhida?: string | null): E | null {
  const ordenadas = [...entidades].sort((a, b) => a.sigla.localeCompare(b.sigla, "pt-BR") || a.id.localeCompare(b.id));
  return (
    ordenadas.find((e) => e.id === escolhida) ??
    ordenadas.find((e) => e.situacao === "ativa") ??
    ordenadas[0] ??
    null
  );
}
