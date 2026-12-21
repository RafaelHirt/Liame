/** Rótulo em português das operações do registro administrativo (Fase 2.5a). */
const TABELAS: Record<string, string> = {
  entidade: "Entidade",
  unidade: "Unidade",
  area: "Área",
  perfil: "Perfil",
  orgao_externo: "Órgão",
  monitor_unidade: "Monitoria",
  equipe_liame: "Equipe Liame",
  especialidade: "Especialidade",
  pedido_especialidade: "Pedido de especialidade",
};
const ESPECIFICAS: Record<string, string> = {
  "entidade.criar": "Entidade · criação",
  "entidade.situacao": "Entidade · mudança de situação",
  "especialidade.salvar": "Especialidade · catálogo",
  "especialidade.pedir": "Especialidade · pedido",
  "especialidade.responder": "Especialidade · resposta a pedido",
  "perfil.desativar_emergencia": "Administrador · desativação emergencial",
  "mfa.fator_cadastrado": "Segundo fator · cadastro",
  "mfa.fator_removido": "Segundo fator · remoção",
  "mfa.autoria_confirmada": "Segundo fator · autoria confirmada pelo titular",
};

export function rotuloOperacao(operacao: string): string {
  if (ESPECIFICAS[operacao]) return ESPECIFICAS[operacao];
  const [tabela, acao] = operacao.split(".");
  const t = TABELAS[tabela ?? ""] ?? tabela ?? operacao;
  if (acao === "incluir") return `${t} · inclusão`;
  if (acao === "alterar") return `${t} · alteração`;
  return operacao;
}

/** Origem e autoria dos eventos vindos do Auth (3ª auditoria do PR #9). Nulo nos demais eventos. */
export function rotuloAutoria(origem: string | null | undefined, autoria: string | null | undefined): string | null {
  if (autoria === "declarada" && origem === "recuperacao_administrativa") return "Recuperação administrativa (autor declarado)";
  if (autoria === "nao_comprovada") {
    if (origem === "servico_autenticacao") return "Pelo serviço de autenticação · autor não comprovado";
    if (origem === "conferencia") return "Encontrado na conferência · autor não comprovado";
    return "Fora da aplicação · autor não comprovado";
  }
  return null;
}

export const ROTULO_AUTOR: Record<string, string> = { equipe: "Equipe Liame", administracao: "Administração", sistema: "Sistema" };

/** Campos que mudaram entre o antes e o depois (só os permitidos já vêm do banco). */
export function camposAlterados(antes: Record<string, unknown> | null, depois: Record<string, unknown> | null): { campo: string; de: unknown; para: unknown }[] {
  const chaves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])].sort();
  return chaves
    .map((campo) => ({ campo, de: antes?.[campo] ?? null, para: depois?.[campo] ?? null }))
    .filter((c) => antes === null || JSON.stringify(c.de) !== JSON.stringify(c.para));
}
