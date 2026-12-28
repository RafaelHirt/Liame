/**
 * Próxima ação do processo na área em que se está (Fase 2.3, seção 1 do PLANO).
 * A primeira condição verdadeira, de cima para baixo, decide. O resultado só muda o destaque do
 * botão: nada é executado sozinho, e o banco revalida cada ação.
 */

export type LinhaDaArea = {
  papel: "providencias" | "conhecimento";
  aberta: boolean;
  atribuida_a: string | null;
  atribuida_nome: string | null;
};

export type EntradaProximaAcao = {
  /** Processo respondido (concluído). */
  concluido: boolean;
  /** Perfil em uso com área (os de consulta só veem). */
  atuante: boolean;
  /** Participação da área em uso no processo (aberta ou fechada); null se nunca passou por ela. */
  linha: LinhaDaArea | null;
  usuarioId: string;
  /** Caminhos das áreas a que esta área deve devolver (retorno programado pendente, destino = área). */
  devolverPara: string[];
  /** A área em uso é a diretoria da unidade do processo. */
  diretoriaCompetente: boolean;
  /** Há providências abertas em outra área. */
  outrasProvidencias: boolean;
  /** Há algum retorno programado pendente no processo. */
  retornosPendentes: boolean;
};

export type ProximaAcao =
  | { tipo: "nenhuma" }
  | { tipo: "reabrir" }
  | { tipo: "ciencia" }
  | { tipo: "assumir" }
  | { tipo: "devolver"; para: string[] }
  | { tipo: "responder" }
  | { tipo: "despacho" }
  | { tipo: "com_outra_pessoa"; responsavel: string };

export function proximaAcao(e: EntradaProximaAcao): ProximaAcao {
  // 1. Respondido, ou perfil só de consulta.
  if (e.concluido || !e.atuante) return { tipo: "nenhuma" };
  // 9. Nunca passou pela área.
  if (!e.linha) return { tipo: "nenhuma" };
  // 2. Fechado na área: nenhuma principal; reabrir é secundária.
  if (!e.linha.aberta) return { tipo: "reabrir" };
  // 3. Conhecimento.
  if (e.linha.papel === "conhecimento") return { tipo: "ciencia" };
  // 4. Providências sem responsável.
  if (!e.linha.atribuida_a) return { tipo: "assumir" };
  // 5. Atribuído e com retorno devido pela área.
  if (e.devolverPara.length > 0) return { tipo: "devolver", para: e.devolverPara };
  // 6. Diretoria competente sozinha, sem retornos pendentes.
  if (e.diretoriaCompetente && !e.outrasProvidencias && !e.retornosPendentes) return { tipo: "responder" };
  // 7. Atribuído à própria pessoa.
  if (e.linha.atribuida_a === e.usuarioId) return { tipo: "despacho" };
  // 8. Atribuído a outra pessoa.
  return { tipo: "com_outra_pessoa", responsavel: e.linha.atribuida_nome ?? "outra pessoa" };
}

/** Texto do botão principal (null quando não há ação principal). */
export function rotuloProximaAcao(a: ProximaAcao): string | null {
  switch (a.tipo) {
    case "ciencia":
      return "Registrar ciência";
    case "assumir":
      return "Assumir processo";
    case "devolver":
      return `Devolver para ${a.para.join(", ")}`;
    case "responder":
      return "Enviar o ofício e concluir";
    case "despacho":
      return "Incluir documento";
    default:
      return null;
  }
}
