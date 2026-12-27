/**
 * Caixa de entrada simulada (docs/PLANO-entrada-simulada.md v2): tipos e textos da Entrada do
 * protocolo. O banco decide quem vê e quem trata; aqui só a apresentação.
 */

export type SituacaoMensagem = "nova" | "iniciada" | "nao_processo";
export type MotivoNaoProcesso = "duplicada" | "nao_pertence" | "sem_documento" | "outro";

export type MensagemResumo = {
  id: string;
  recebida_em: string;
  remetente_nome: string;
  remetente_email: string;
  assunto: string;
  numero_documento: string | null;
  situacao: SituacaoMensagem;
  motivo: MotivoNaoProcesso | null;
  tratada_em: string | null;
  orgao: { id: string; sigla: string; nome: string } | null;
  para: { id: string; sigla: string; nome: string } | null;
  processo: { id: string; nup: string; numero?: string } | null;
  /** Número do processo no ente (SEI) que veio no ofício. */
  numero_processo_ente?: string | null;
  /** O ofício entrou num processo que já existia. */
  juntada?: boolean;
};

/** Processo provável do ofício (public.processos_para_juntar), achado sem IA. */
export type ProcessoParaJuntar = {
  id: string;
  nup: string;
  numero_ente: string | null;
  assunto: string;
  motivo: "numero_ente" | "numero_ente_no_texto" | "nup_no_texto";
};
export const MOTIVO_JUNTADA: Record<ProcessoParaJuntar["motivo"], string> = {
  numero_ente: "mesmo número do processo no ente",
  numero_ente_no_texto: "o ofício cita o número deste processo no ente",
  nup_no_texto: "o ofício cita o número deste processo",
};
export type MensagemAberta = MensagemResumo & { texto: string };

export type Entrada = {
  protocolo: { id: string; caminho: string } | null;
  contagem: Record<SituacaoMensagem, number>;
  pagina: number;
  por_pagina: number;
  total: number;
  itens: MensagemResumo[];
};

/** "Não é processo": as opções aparecem no próprio botão; um clique encerra (I5 da auditoria). */
export const MOTIVOS: readonly (readonly [MotivoNaoProcesso, string])[] = [
  ["duplicada", "Duplicada"],
  ["nao_pertence", "Não pertence à entidade"],
  ["sem_documento", "Sem documento"],
  ["outro", "Outro"],
];
export const ROTULO_MOTIVO = Object.fromEntries(MOTIVOS) as Record<MotivoNaoProcesso, string>;

export const ABAS: readonly (readonly [SituacaoMensagem, string])[] = [
  ["nova", "Novas"],
  ["iniciada", "Iniciadas"],
  ["nao_processo", "Não é processo"],
];

export function situacaoDaBusca(v: string | string[] | undefined): SituacaoMensagem {
  const x = Array.isArray(v) ? v[0] : v;
  return x === "iniciada" || x === "nao_processo" ? x : "nova";
}

/** Dia (AAAA-MM-DD) em que a mensagem chegou, no fuso da entidade (o banco conta o prazo daí). */
export function diaDaMensagem(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );
}

/** "Para: HEAL" ou "Para: não informado". */
export function textoPara(m: Pick<MensagemResumo, "para">): string {
  return m.para ? `Para: ${m.para.sigla}` : "Para: não informado";
}

/** O que aconteceu com a mensagem, para a lista e a mensagem aberta. */
export function textoSituacao(m: Pick<MensagemResumo, "situacao" | "motivo" | "processo">): string {
  if (m.situacao === "iniciada") return m.processo ? `Processo ${m.processo.nup}` : "Processo iniciado";
  if (m.situacao === "nao_processo") return `Não é processo · ${m.motivo ? ROTULO_MOTIVO[m.motivo] : "?"}`;
  return "Nova";
}

/**
 * Entrada no menu: perfis da pessoa que conferem (só ids, sem dado de mensagem). O item aparece só
 * quando a tela está num desses perfis (perfil em uso, B2 da auditoria do PR #20) ou, numa tela sem
 * perfil, com o primeiro deles; o endereço leva o perfil. O número de novas só é buscado quando o
 * perfil da tela confere (`contaNovas`; I6 da reauditoria), nunca por outro perfil.
 */
export type EntradaDoMenu = { perfis: string[] } | null;

export function itemEntrada(entrada: EntradaDoMenu, perfilDaTela: string | null, novas?: number | null) {
  if (!entrada || entrada.perfis.length === 0) return null;
  if (perfilDaTela && !entrada.perfis.includes(perfilDaTela)) return null;
  return {
    href: `/entrada?como=${perfilDaTela ?? entrada.perfis[0]}`,
    rotulo: "Entrada",
    ...(perfilDaTela && novas != null ? { contador: novas } : {}),
  };
}

/** Perfil pelo qual o menu conta as novas: só o da tela, e só se ele confere. */
export function perfilQueConta(entrada: EntradaDoMenu, perfilDaTela: string | null): string | null {
  return entrada && perfilDaTela && entrada.perfis.includes(perfilDaTela) ? perfilDaTela : null;
}
