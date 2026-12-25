// Funil de implantação (Fase 2.5b1): regras de tela sem acesso ao banco, testadas em funil.test.ts.

export const ETAPAS = [
  { n: 1, rotulo: "Entidade" },
  { n: 2, rotulo: "Unidades" },
  { n: 3, rotulo: "Cargos" },
  { n: 4, rotulo: "Organograma e pessoas" },
  { n: 5, rotulo: "Temas" },
  { n: 6, rotulo: "Testar" },
  { n: 7, rotulo: "Liberar acesso" },
] as const;

export type NumeroEtapa = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Abas do funil (pacote UX, molde do UX Pilot): as 7 etapas viram 5 abas. As etapas seguem
 * existindo por dentro (URL ?etapa=, etapa guardada para retomar); a aba só agrupa:
 * Estrutura = Unidades + Cargos; Temas e destino = Temas + Testar.
 */
export const ABAS = [
  { n: 1, rotulo: "Entidade", etapas: [1] },
  { n: 2, rotulo: "Estrutura", etapas: [2, 3] },
  { n: 3, rotulo: "Pessoas", etapas: [4] },
  { n: 4, rotulo: "Temas e destino", etapas: [5, 6] },
  { n: 5, rotulo: "Liberar acesso", etapas: [7] },
] as const satisfies readonly { n: number; rotulo: string; etapas: readonly NumeroEtapa[] }[];

export type Aba = (typeof ABAS)[number];

/** Aba que contém a etapa. */
export function abaDaEtapa(etapa: number): Aba {
  return ABAS.find((a) => (a.etapas as readonly number[]).includes(etapa)) ?? ABAS[0];
}

/** Etapa em que a aba abre (a primeira dela). */
export function etapaDaAba(aba: Aba): NumeroEtapa {
  return aba.etapas[0];
}

/** Etapa pedida na URL; sem ela (ou inválida), a última usada (S1); sem nenhuma, a primeira. */
export function etapaAtual(pedida: string | undefined | null, ultima: number | null | undefined): NumeroEtapa {
  const n = Number(pedida);
  if (Number.isInteger(n) && n >= 1 && n <= 7) return n as NumeroEtapa;
  const u = Number(ultima);
  return (Number.isInteger(u) && u >= 1 && u <= 7 ? u : 1) as NumeroEtapa;
}

/** Valor do quadro (Corporativo ou uma unidade) na URL. */
export const CORPORATIVO = "corp";

const PEQUENAS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "para", "com"]);

/** Sigla sugerida pelo nome (iniciais das palavras principais, sem acento), 2 a 12 caracteres. */
export function siglaSugerida(nome: string): string {
  const palavras = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const principais = palavras.filter((p) => !PEQUENAS.has(p.toLowerCase()));
  const base = principais.length ? principais : palavras;
  if (!base.length) return "";
  const sigla = base.length === 1 ? base[0]!.slice(0, 4) : base.map((p) => p[0]).join("");
  return sigla.toUpperCase().slice(0, 12);
}

/** Código sugerido para um tema novo (2 a 6 letras, sem acento). */
export function codigoSugerido(nome: string): string {
  const s = siglaSugerida(nome).replace(/[0-9]/g, "");
  if (s.length >= 2) return s.slice(0, 6);
  const letras = nome.normalize("NFD").replace(/[^A-Za-z]/g, "");
  return letras.slice(0, 3).toUpperCase();
}

/**
 * Código livre para um tema novo (pedido da homologação: ninguém procura código vago). Tenta as
 * iniciais, depois as primeiras letras do nome (3 a 6) e, por fim, a base com uma letra no fim.
 * Devolve "" só se o nome não tiver letras.
 */
export function codigoLivre(nome: string, usados: Iterable<string>): string {
  const ocupados = new Set([...usados].map((c) => c.toUpperCase()));
  return codigosCandidatos(nome).find((c) => !ocupados.has(c)) ?? "";
}

/**
 * Códigos possíveis para o nome, na ordem de preferência (sem repetição, todos com 2 a 6 letras).
 * O banco escolhe o primeiro livre na hora de gravar (I1 da reauditoria do PR #12).
 */
export function codigosCandidatos(nome: string): string[] {
  const letras = nome.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!letras) return [];
  const base = codigoSugerido(nome);
  const candidatos = [base, ...[3, 4, 5, 6].map((n) => letras.slice(0, n))];
  const raiz = (base.length >= 2 ? base : letras).slice(0, 5);
  for (const extra of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") candidatos.push(raiz + extra);
  for (const extra of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") candidatos.push(raiz.slice(0, 4) + extra + extra);
  return [...new Set(candidatos.filter((c) => /^[A-Z]{2,6}$/.test(c)))];
}

/** CPF com máscara enquanto se digita (000.000.000-00). */
export function formatarCpf(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

/** CNPJ com máscara (00.000.000/0000-00). */
export function formatarCnpj(valor: string | null | undefined): string {
  const d = (valor ?? "").replace(/\D/g, "").slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

export type SituacaoPessoa = "rascunho" | "a_convidar" | "convidada" | "ativa" | "desligada";

export const ROTULO_PESSOA: Record<SituacaoPessoa, string> = {
  rascunho: "Incompleto",
  a_convidar: "A convidar",
  convidada: "Convite gerado",
  ativa: "Ativa",
  desligada: "Desligada",
};

export const TOM_PESSOA = {
  rascunho: "alerta",
  a_convidar: "info",
  convidada: "neutro",
  ativa: "marca",
  desligada: "neutro",
} as const;

/** O que falta para o cadastro sair do rascunho (D10). Mesma regra de public.salvar_pessoa. */
export function faltasPessoa(p: { email: string; cpf: string; temCpf: boolean; cargo: string; area: string | null; administrador: boolean }): string[] {
  const faltas: string[] = [];
  if (!p.email.trim()) faltas.push("e-mail");
  if (!p.cpf.replace(/\D/g, "") && !p.temCpf) faltas.push("CPF");
  if (!p.cargo) faltas.push("cargo");
  if (!p.area && !p.administrador) faltas.push("caixa");
  return faltas;
}

export const MOTIVO_DESTINO: Record<string, string> = {
  destino_unidade: "É a caixa que recebe este tema na unidade.",
  destino_corporativo: "A unidade não tem caixa para este tema: vai para a caixa do Corporativo que recebe.",
  diretoria_unidade: "Nenhuma caixa recebe este tema: vai para a diretoria da unidade.",
  diretoria_executiva: "Nenhuma caixa do Corporativo recebe este tema: vai para a Diretoria Executiva.",
  sem_destino: "Sem destino: a unidade precisa de uma diretoria ativa.",
};

/** Por que a caixa efetiva difere da sugerida (caixa sem ninguém, docs/PLANO-caixa-sem-ninguem.md). */
export const MOTIVO_EFETIVO: Record<string, string> = {
  propria: "",
  superior: "A caixa sugerida está sem usuários habilitados: vai para a área de cima.",
  diretoria: "A caixa sugerida e as de cima estão sem usuários habilitados: vai para a diretoria.",
  caixa_maxima: "A diretoria está sem usuários habilitados: vai para a caixa máxima.",
  sem_destino: "Ninguém habilitado na cadeia, nem na caixa máxima: o processo ficaria na área que o iniciou.",
};

export const MOTIVO_INVALIDO: Record<string, string> = {
  cadastro_incompleto: "cadastro incompleto",
  ja_ativa: "já entrou no Liame",
  desligada: "desligada",
  email_fora_do_teste: "e-mail fora do domínio de teste",
  caixa_desativada: "a caixa foi desativada",
  outra_entidade: "não é desta entidade",
  pessoa_inexistente: "cadastro não encontrado",
  autoconcessao: "é a sua própria conta (ninguém convida a si mesmo)",
  aguarda_confirmacao: "o pedido de administração aguarda confirmação: confirme em vez de gerar de novo",
};

export type SituacaoConvite = "pendente" | "aceito" | "aguardando_confirmacao" | "revogado" | "substituido";

/** Prazo para a equipe confirmar o administrador depois do aceite (o banco confere o mesmo). */
export const DIAS_CONFIRMAR_ADMIN = 7;

/**
 * Andamento do administrador (I2): convite gerado → aceite → confirmação da equipe → confirmado.
 * `renovar` (I5 da auditoria do PR #11): o pedido venceu ou caiu; gerar o convite de novo renova só
 * a administração (a conta e a lotação continuam).
 */
export function andamentoAdministrador(
  convite: { situacao: SituacaoConvite; expira_em: string; aceito_em?: string | null; confirmado_em: string | null } | null,
  agora: Date = new Date(),
): { rotulo: string; confirmar: boolean; renovar: boolean } {
  if (!convite) return { rotulo: "Convite ainda não gerado", confirmar: false, renovar: false };
  if (convite.situacao === "pendente") {
    const vencido = new Date(convite.expira_em) < agora;
    return { rotulo: vencido ? "Convite vencido: gere de novo" : "Aguardando aceite", confirmar: false, renovar: vencido };
  }
  if (convite.situacao === "aguardando_confirmacao") {
    const limite = convite.aceito_em ? new Date(new Date(convite.aceito_em).getTime() + DIAS_CONFIRMAR_ADMIN * 86_400_000) : null;
    if (limite && limite < agora) {
      return { rotulo: `Prazo de confirmação vencido (${DIAS_CONFIRMAR_ADMIN} dias): gere o convite de novo`, confirmar: false, renovar: true };
    }
    return { rotulo: "Aguardando confirmação da equipe Liame", confirmar: true, renovar: false };
  }
  if (convite.situacao === "aceito" && convite.confirmado_em) return { rotulo: "Administrador confirmado", confirmar: false, renovar: false };
  if (convite.situacao === "aceito") return { rotulo: "Aceito", confirmar: false, renovar: false };
  return { rotulo: "Convite cancelado: gere de novo", confirmar: false, renovar: true };
}

// ------------------------------------------------------------------ organograma visual

export type CaixaQuadro = { id: string; ligada_a_id: string | null; topo: boolean; ordem: string };

export const CAIXA_L = 176;
export const CAIXA_A = 100;
const VAO_H = 24;
const VAO_V = 56;

export type PosicaoCaixa = { id: string; x: number; y: number; nivel: number };
export type Segmento = { left: number; top: number; width: number; height: number };

/**
 * Posições das caixas em árvore (cada caixa abaixo da superior, filhas lado a lado) e as linhas
 * que as ligam. `topo` marca as raízes desenhadas no quadro (diretoria e caixas ligadas a outra
 * unidade); as demais sem superior ficam fora (bandeja de caixas soltas). Defensivo contra ciclos.
 */
export function desenharQuadro(caixas: CaixaQuadro[]): { posicoes: PosicaoCaixa[]; segmentos: Segmento[]; largura: number; altura: number } {
  const ids = new Set(caixas.map((c) => c.id));
  const filhas = new Map<string, CaixaQuadro[]>();
  for (const c of caixas) {
    if (c.ligada_a_id && ids.has(c.ligada_a_id) && c.ligada_a_id !== c.id) {
      const l = filhas.get(c.ligada_a_id) ?? [];
      l.push(c);
      filhas.set(c.ligada_a_id, l);
    }
  }
  for (const l of filhas.values()) l.sort((a, b) => a.ordem.localeCompare(b.ordem, "pt-BR"));
  const raizes = caixas.filter((c) => c.topo).sort((a, b) => a.ordem.localeCompare(b.ordem, "pt-BR"));
  const vistas = new Set<string>();
  const posicoes: PosicaoCaixa[] = [];
  const segmentos: Segmento[] = [];
  const passo = CAIXA_L + VAO_H;
  let cursor = 0;
  let nivelMax = 0;

  // Retorna o centro x da caixa posicionada.
  const posicionar = (c: CaixaQuadro, nivel: number): number => {
    vistas.add(c.id);
    nivelMax = Math.max(nivelMax, nivel);
    const f = (filhas.get(c.id) ?? []).filter((x) => !vistas.has(x.id));
    const y = nivel * (CAIXA_A + VAO_V);
    let centro: number;
    if (!f.length) {
      centro = cursor * passo + CAIXA_L / 2;
      cursor++;
    } else {
      const centros = f.map((x) => posicionar(x, nivel + 1));
      centro = (centros[0]! + centros[centros.length - 1]!) / 2;
      const meio = y + CAIXA_A + VAO_V / 2;
      segmentos.push({ left: centro - 1, top: y + CAIXA_A, width: 2, height: VAO_V / 2 });
      if (centros.length > 1) {
        segmentos.push({ left: centros[0]!, top: meio - 1, width: centros[centros.length - 1]! - centros[0]!, height: 2 });
      }
      for (const cx of centros) segmentos.push({ left: cx - 1, top: meio, width: 2, height: VAO_V / 2 });
    }
    posicoes.push({ id: c.id, x: centro - CAIXA_L / 2, y, nivel });
    return centro;
  };
  for (const r of raizes) if (!vistas.has(r.id)) posicionar(r, 0);
  const largura = Math.max(cursor * passo - VAO_H, 0);
  const altura = posicoes.length ? (nivelMax + 1) * (CAIXA_A + VAO_V) - VAO_V : 0;
  return { posicoes, segmentos, largura, altura };
}

/** Ids da caixa e de todas abaixo dela: não podem receber a caixa (formaria ciclo). */
export function abaixoDe(id: string, caixas: { id: string; ligada_a_id: string | null }[]): Set<string> {
  const ids = new Set([id]);
  let cresceu = true;
  while (cresceu) {
    cresceu = false;
    for (const c of caixas) {
      if (c.ligada_a_id && ids.has(c.ligada_a_id) && !ids.has(c.id)) {
        ids.add(c.id);
        cresceu = true;
      }
    }
  }
  return ids;
}

/** Iniciais para o avatar (duas letras). */
export function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "?";
  return ((p[0]![0] ?? "") + (p.length > 1 ? (p[p.length - 1]![0] ?? "") : "")).toUpperCase();
}

/**
 * Texto da linha da entidade no painel da equipe (pacote UX). "Parou em" só com a etapa gravada
 * de fato (1 a 7): etapa desconhecida (consulta falhou, valor fora da faixa) não vira "Entidade"
 * (I1 da auditoria do PR #26), diz que a etapa não carregou.
 */
export function resumoEntidadePainel(situacao: "implantacao" | "ativa" | "suspensa", pendentes: number, etapa: number | null): string {
  if (situacao === "ativa") return "Implantação concluída";
  if (situacao === "suspensa") return "Acesso suspenso";
  const conhecida = etapa !== null && Number.isInteger(etapa) && etapa >= 1 && etapa <= 7;
  const onde = conhecida ? `Parou em: ${abaDaEtapa(etapa).rotulo}` : "Etapa não carregada";
  return `${onde} · ${pendentes ? `${pendentes} ${pendentes === 1 ? "pendência" : "pendências"}` : "pronta para ativar"}`;
}
