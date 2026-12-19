type ErroBanco = { code?: string; message?: string; hint?: string | null } | null | undefined;

/** Motivos de recusa das regras do banco (campo hint dos triggers da migração). */
const POR_MOTIVO: Record<string, string> = {
  unidade_inativa: "A unidade está inativa. Reative a unidade antes.",
  area_inativa: "A área escolhida está inativa.",
  area_com_perfis: "Há pessoas lotadas nesta área. Transfira-as em Usuários e perfis antes de desativá-la.",
  unidade_com_perfis: "Há pessoas lotadas nesta unidade. Transfira-as em Usuários e perfis antes de desativá-la.",
  perfil_incoerente: "A área escolhida não pertence à unidade do perfil.",
};

/** Traduz erros do Postgres/PostgREST para mensagens em português, sem expor detalhes internos. */
export function mensagemDeErro(erro: ErroBanco): string {
  if (erro?.hint && POR_MOTIVO[erro.hint]) return POR_MOTIVO[erro.hint]!;
  switch (erro?.code) {
    case "23505":
      return "Já existe um cadastro com essa sigla.";
    case "42501":
      return "Você não tem permissão para esta ação.";
    case "23503":
      return "Referência inválida: confira a unidade escolhida.";
    case "23514":
      return "Algum campo não está no formato esperado.";
    default:
      return "Não foi possível salvar. Tente novamente.";
  }
}
