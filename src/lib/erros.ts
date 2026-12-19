/** Traduz erros do Postgres/PostgREST para mensagens em português, sem expor detalhes internos. */
export function mensagemDeErro(erro: { code?: string; message?: string } | null | undefined): string {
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
