/** Rótulo em português das operações do registro administrativo (Fase 2.5a). */
const TABELAS: Record<string, string> = {
  entidade: "Entidade",
  unidade: "Unidade",
  area: "Área",
  perfil: "Perfil",
  orgao_externo: "Órgão",
  monitor_unidade: "Monitoria",
  equipe_liame: "Equipe Liame",
  especialidade: "Tema",
  pedido_especialidade: "Pedido de tema",
};
const ESPECIFICAS: Record<string, string> = {
  "entidade.criar": "Entidade · criação",
  "entidade.situacao": "Entidade · mudança de situação",
  "especialidade.salvar": "Tema · catálogo",
  "especialidade.pedir": "Tema · pedido",
  "especialidade.responder": "Tema · resposta a pedido",
  "perfil.desativar_emergencia": "Administrador · desativação emergencial",
  "mfa.fator_cadastrado": "Segundo fator · cadastro",
  "mfa.fator_removido": "Segundo fator · remoção",
  "mfa.autoria_confirmada": "Segundo fator · autoria confirmada pelo titular",
  "mfa.recuperacao_emergencial": "Segundo fator · recuperação emergencial (único integrante)",
  "entidade.portal": "Entidade · portal da transparência",
  // 2.5i · importação com IA
  "importacao.criar": "Importação · início",
  "importacao.arquivo": "Importação · arquivo registrado",
  "importacao.enviar": "Importação · envio concluído",
  "importacao.ler": "Importação · leitura pedida",
  "importacao.leitura": "Importação · resultado da leitura",
  "importacao.reaproveitar": "Importação · leitura reaproveitada",
  "importacao.conferir": "Importação · conferência",
  "importacao.ver_documento": "Importação · documento aberto",
  "importacao.aplicar": "Importação · aplicada",
  "importacao.descartar": "Importação · descartada",
  "importacao.arquivo_removido": "Importação · arquivo removido (retenção)",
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

export const ROTULO_AUTOR: Record<string, string> = { equipe: "Equipe Liame", administracao: "Administração", sistema: "Sistema", ia: "Liame (IA)" };

/** Campos que mudaram entre o antes e o depois (só os permitidos já vêm do banco). */
export function camposAlterados(antes: Record<string, unknown> | null, depois: Record<string, unknown> | null): { campo: string; de: unknown; para: unknown }[] {
  const chaves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])].sort();
  return chaves
    .map((campo) => ({ campo, de: antes?.[campo] ?? null, para: depois?.[campo] ?? null }))
    .filter((c) => antes === null || JSON.stringify(c.de) !== JSON.stringify(c.para));
}
