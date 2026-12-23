// Fase 2.5i · Conferência da importação com IA: estado editável da proposta, conversão para os
// itens de aplicar_importacao e textos de situação. Puro (sem servidor): testado em unidade.

import type { Proposta } from "../../supabase/functions/_shared/importacao";

export type SituacaoImportacao = "enviando" | "enviado" | "lendo" | "proposta" | "aplicada" | "descartada" | "erro";
export type FalhaLeitura = "tecnica" | "arquivo_alterado" | "recusa" | "esquema" | "limite";
export type AreaRef = { id: string; sigla: string; nome: string; unidade_id: string | null; diretoria?: boolean };

export type CaixaConferida = {
  ref: string;
  incluir: boolean;
  nome: string;
  sigla: string;
  /** "ref:<ref da proposta>", "id:<caixa existente>" ou null (topo). */
  ligada_a: string | null;
  diretoria: boolean;
  /** Caixa existente com a mesma sigla, usada no lugar de criar outra. */
  existente: string | null;
  conferir: boolean;
  motivo: string;
  adicionada?: boolean;
};
export type CargoConferido = {
  incluir: boolean;
  nome: string;
  todos: boolean;
  corporativo: boolean;
  unidades: string[];
  nova_unidade: boolean;
  conferir: boolean;
};
export type Conferencia = {
  unidade: { sigla: string; nome: string } | null;
  caixas: CaixaConferida[];
  cargos: CargoConferido[];
};
export type Destino = { tipo: "corporativo" | "unidade" | "nova_unidade"; unidade_id: string | null };

const SIGLA = /^[A-Z0-9]{2,12}$/;

/** Estado inicial da conferência a partir da proposta da IA. */
export function conferenciaInicial(p: Proposta, destino: Destino, existentes: AreaRef[]): Conferencia {
  const porSigla = new Map(existentes.map((a) => [a.sigla, a]));
  return {
    unidade: destino.tipo === "nova_unidade" ? { sigla: p.unidade_sugerida?.sigla ?? "", nome: p.unidade_sugerida?.nome ?? "" } : null,
    caixas: p.caixas.map((c) => {
      const igual = destino.tipo !== "nova_unidade" && !c.e_diretoria_sugerida ? porSigla.get(c.sigla_sugerida) : undefined;
      return {
        ref: c.ref,
        incluir: true,
        nome: c.nome,
        sigla: c.sigla_sugerida,
        ligada_a: c.ligada_a_ref ? `ref:${c.ligada_a_ref}` : null,
        diretoria: c.e_diretoria_sugerida,
        existente: igual?.id ?? null,
        conferir: c.conferir,
        motivo: c.motivo,
      };
    }),
    cargos: p.cargos.map((g) => ({
      incluir: true,
      nome: g.nome,
      todos: false,
      corporativo: destino.tipo === "corporativo",
      unidades: destino.tipo === "unidade" && destino.unidade_id ? [destino.unidade_id] : [],
      nova_unidade: destino.tipo === "nova_unidade",
      conferir: g.conferir,
    })),
  };
}

/** Nível de cada caixa na árvore (para recuo), seguindo as ligações entre linhas da proposta. */
export function niveis(caixas: CaixaConferida[]): Map<string, number> {
  const porRef = new Map(caixas.map((c) => [c.ref, c]));
  const nivel = new Map<string, number>();
  const calc = (c: CaixaConferida, vistos: Set<string>): number => {
    if (nivel.has(c.ref)) return nivel.get(c.ref)!;
    const sup = c.ligada_a?.startsWith("ref:") ? porRef.get(c.ligada_a.slice(4)) : undefined;
    const n = sup && !vistos.has(sup.ref) ? calc(sup, new Set([...vistos, c.ref])) + 1 : c.ligada_a?.startsWith("id:") ? 1 : 0;
    nivel.set(c.ref, Math.min(n, 8));
    return nivel.get(c.ref)!;
  };
  caixas.forEach((c) => calc(c, new Set()));
  return nivel;
}

/** Ordem de exibição: cada caixa logo abaixo da superior (profundidade primeiro). */
export function ordemDaArvore(caixas: CaixaConferida[]): CaixaConferida[] {
  const refs = new Set(caixas.map((c) => c.ref));
  const filhos = new Map<string | null, CaixaConferida[]>();
  for (const c of caixas) {
    const sup = c.ligada_a?.startsWith("ref:") && refs.has(c.ligada_a.slice(4)) ? c.ligada_a.slice(4) : null;
    filhos.set(sup, [...(filhos.get(sup) ?? []), c]);
  }
  const saida: CaixaConferida[] = [];
  const vistos = new Set<string>();
  const visitar = (sup: string | null) => {
    for (const c of filhos.get(sup) ?? []) {
      if (vistos.has(c.ref)) continue;
      vistos.add(c.ref);
      saida.push(c);
      visitar(c.ref);
    }
  };
  visitar(null);
  for (const c of caixas) if (!vistos.has(c.ref)) saida.push(c); // ciclo: no fim
  return saida;
}

export type Pendencia = { ref: string; motivo: string };

/** Confere a conferência antes de mandar (o banco confere de novo). */
export function pendencias(conf: Conferencia, destino: Destino, existentes: AreaRef[]): Pendencia[] {
  const saida: Pendencia[] = [];
  const incluidas = conf.caixas.filter((c) => c.incluir);
  if (destino.tipo === "nova_unidade" && (!conf.unidade || !SIGLA.test(conf.unidade.sigla) || conf.unidade.nome.trim().length < 2)) {
    saida.push({ ref: "unidade", motivo: "unidade_invalida" });
  }
  if (incluidas.filter((c) => c.diretoria).length > 1) saida.push({ ref: "diretoria", motivo: "diretoria_repetida" });
  const siglasExistentes = new Set(destino.tipo === "nova_unidade" ? [] : existentes.map((a) => a.sigla));
  const novas = incluidas.filter((c) => !c.existente && (!c.diretoria || destino.tipo === "nova_unidade"));
  const contagem = new Map<string, number>();
  for (const c of novas) contagem.set(c.sigla, (contagem.get(c.sigla) ?? 0) + 1);
  for (const c of novas) {
    if (!SIGLA.test(c.sigla) || c.nome.trim().length < 2) saida.push({ ref: c.ref, motivo: "caixa_invalida" });
    else if (siglasExistentes.has(c.sigla)) saida.push({ ref: c.ref, motivo: "sigla_existe" });
    else if ((contagem.get(c.sigla) ?? 0) > 1) saida.push({ ref: c.ref, motivo: "sigla_repetida" });
  }
  conf.cargos
    .filter((g) => g.incluir)
    .forEach((g) => {
      if (g.nome.trim().length < 2) saida.push({ ref: `cargo:${g.nome}`, motivo: "cargo_invalido" });
      else if (!g.todos && !g.corporativo && !g.unidades.length && !g.nova_unidade) saida.push({ ref: `cargo:${g.nome}`, motivo: "cargo_sem_escopo" });
    });
  return saida;
}

/**
 * Itens para aplicar_importacao: só as linhas incluídas. Ligação a uma linha excluída sobe para a
 * superior incluída mais próxima (ou topo).
 */
export function itensParaAplicar(conf: Conferencia, destino: Destino) {
  const porRef = new Map(conf.caixas.map((c) => [c.ref, c]));
  const superiorIncluida = (ligada: string | null, vistos = new Set<string>()): { ref: string | null; id: string | null } => {
    if (!ligada) return { ref: null, id: null };
    if (ligada.startsWith("id:")) return { ref: null, id: ligada.slice(3) };
    const sup = porRef.get(ligada.slice(4));
    if (!sup || vistos.has(sup.ref)) return { ref: null, id: null };
    if (sup.incluir) return { ref: sup.ref, id: null };
    return superiorIncluida(sup.ligada_a, new Set([...vistos, sup.ref]));
  };
  return {
    unidade: destino.tipo === "nova_unidade" && conf.unidade ? { sigla: conf.unidade.sigla, nome: conf.unidade.nome.trim() } : null,
    caixas: conf.caixas
      .filter((c) => c.incluir)
      .map((c) => {
        const sup = superiorIncluida(c.ligada_a);
        return {
          ref: c.ref,
          nome: c.nome.trim(),
          sigla: c.sigla,
          diretoria: c.diretoria,
          usar_existente: c.diretoria ? null : c.existente,
          ligada_a_ref: sup.ref,
          ligada_a_id: sup.id,
        };
      }),
    cargos: conf.cargos
      .filter((g) => g.incluir)
      .map((g) => ({ nome: g.nome.trim(), todos: g.todos, corporativo: g.corporativo, unidades: g.unidades, nova_unidade: g.nova_unidade })),
  };
}

export const MOTIVO_CONFLITO: Record<string, string> = {
  sigla_existe: "Já existe uma caixa com essa sigla aqui: use a existente ou troque a sigla.",
  sigla_repetida: "Sigla repetida na importação.",
  caixa_invalida: "Nome (2 a 200) e sigla (2 a 12 letras ou números) obrigatórios.",
  caixa_existente_invalida: "A caixa existente escolhida foi desativada ou mudou de lugar.",
  ligacao_invalida: "A caixa superior não existe mais ou é de outro lugar.",
  ciclo: "Ligação circular: escolha outra caixa superior.",
  sem_diretoria: "Este lugar está sem diretoria ativa.",
  diretoria_repetida: "Marque só uma caixa como diretoria.",
  unidade_invalida: "Informe nome e sigla da unidade nova.",
  unidade_inativa: "A unidade foi desativada.",
  cargo_invalido: "Nome do cargo: 2 a 80 caracteres.",
  cargo_sem_escopo: "Marque onde o cargo vale.",
};

export const MOTIVO_FALHA: Record<FalhaLeitura | "interrompida", string> = {
  tecnica: "O serviço de leitura não respondeu. Tente de novo em instantes.",
  interrompida: "A leitura foi interrompida.",
  arquivo_alterado: "O arquivo enviado não confere com o registrado. Envie de novo.",
  recusa: "A IA não leu este documento. Confira se é um organograma ou plano de cargos institucional.",
  esquema: "A leitura veio incompleta. Tente de novo.",
  limite: "Documento grande demais para uma leitura. Envie só as páginas do organograma ou do plano de cargos.",
};

export const MENSAGEM_INICIO: Record<string, string> = {
  importacao_lendo: "Já está lendo este documento.",
  importacao_situacao: "Esta importação não pode ser lida agora.",
  importacao_cota_diaria: "Limite de leituras de hoje para esta entidade atingido. Tente amanhã ou cadastre à mão.",
  importacao_teto_mensal: "O limite mensal de leituras da plataforma foi atingido. Fale com o Rafael.",
  importacao_entidade_suspensa: "A entidade está suspensa.",
  ia_indisponivel: "A leitura com IA não está configurada neste ambiente. Cadastre à mão.",
  configuracao: "Configuração inválida do serviço de leitura.",
  sem_sessao: "Sua sessão expirou. Entre de novo.",
  sem_permissao: "Sem permissão para importar nesta entidade.",
  importacao_d20:
    "Em produção, a leitura com IA fica desligada até a base legal, o contrato e a retenção estarem conferidos (D20). Cadastre à mão.",
  importacao_sem_texto:
    "Imagem ou PDF digitalizado: em produção, só PDF com texto pode ir para a leitura (a verificação de dados pessoais precisa do texto).",
  importacao_arquivo_alterado: "O arquivo armazenado não confere com o enviado. Envie de novo.",
  importacao_expirada: "O documento saiu pelo prazo de retenção. Para importar, envie de novo pela etapa Unidades.",
  importacao_dados_pessoais:
    "O documento parece ter dados pessoais (por exemplo CPF, contatos, matrículas ou remuneração individual). A importação foi descartada e o arquivo, apagado. Envie só o organograma ou o plano de cargos, sem dados de pessoas.",
  verificacao_indisponivel: "A verificação dos arquivos não está configurada neste ambiente. Cadastre à mão.",
};

/** Situação para a tela: uma leitura em andamento com prazo vencido aparece como interrompida. */
export function situacaoNaTela(
  situacao: SituacaoImportacao,
  tentativa: { situacao: string; prazo: string; falha_tipo: FalhaLeitura | null } | null,
  agora = Date.now(),
): { tipo: SituacaoImportacao | "interrompida"; falha: FalhaLeitura | "interrompida" | null } {
  if (situacao === "lendo" && tentativa && new Date(tentativa.prazo).getTime() < agora) return { tipo: "interrompida", falha: "interrompida" };
  if (tentativa?.situacao === "expirada") return { tipo: situacao, falha: "interrompida" };
  if (tentativa?.situacao === "falhou") return { tipo: situacao, falha: tentativa.falha_tipo ?? "tecnica" };
  return { tipo: situacao, falha: null };
}

/** Prazo da tentativa atual (o PostgREST devolve o embutido como objeto ou lista). */
export function prazoDe(t: unknown): string | null {
  const x = Array.isArray(t) ? t[0] : t;
  return x && typeof x === "object" && typeof (x as { prazo?: unknown }).prazo === "string" ? (x as { prazo: string }).prazo : null;
}
