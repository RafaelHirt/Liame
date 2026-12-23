/** Área como o organograma precisa (Fase 2.5a). */
export type AreaOrg = {
  id: string;
  unidade_id: string | null;
  sigla: string;
  nome: string;
  e_diretoria: boolean;
  /** Diretoria Executiva (Corporativo). Opcional: nem toda tela carrega. */
  e_diretoria_executiva?: boolean;
  ativa: boolean;
  ligada_a_id: string | null;
  especialidade_id: string | null;
};

export type NoOrg = { area: AreaOrg; filhas: NoOrg[]; pessoas: number };

const ordem = (a: AreaOrg, b: AreaOrg) =>
  Number(b.e_diretoria) - Number(a.e_diretoria) || a.sigla.localeCompare(b.sigla, "pt-BR");

/**
 * Árvore do organograma a partir das áreas: cada área fica sob a área a que está ligada; sem
 * ligação (ou ligada a uma área que não veio na lista), fica no topo. Diretoria primeiro, depois
 * sigla. Defensivo contra ciclos (o banco já impede): uma área nunca aparece duas vezes.
 */
export function montarArvore(areas: AreaOrg[], pessoas: Map<string, number> = new Map()): NoOrg[] {
  const porId = new Map(areas.map((a) => [a.id, a]));
  const filhas = new Map<string, AreaOrg[]>();
  const topo: AreaOrg[] = [];
  for (const a of areas) {
    if (a.ligada_a_id && porId.has(a.ligada_a_id) && a.ligada_a_id !== a.id) {
      const l = filhas.get(a.ligada_a_id) ?? [];
      l.push(a);
      filhas.set(a.ligada_a_id, l);
    } else topo.push(a);
  }
  const vistas = new Set<string>();
  const no = (a: AreaOrg): NoOrg => {
    vistas.add(a.id);
    const f = (filhas.get(a.id) ?? []).filter((x) => !vistas.has(x.id)).sort(ordem);
    return { area: a, pessoas: pessoas.get(a.id) ?? 0, filhas: f.map(no) };
  };
  const raizes = topo.sort(ordem).map(no);
  // Sobras (só em ciclo, que o banco recusa): aparecem no topo para nada sumir da tela.
  for (const a of [...areas].sort(ordem)) if (!vistas.has(a.id)) raizes.push(no(a));
  return raizes;
}

/** Ids da área e de todas as que estão abaixo dela (para não oferecer ligação que formaria ciclo). */
export function descendentes(areaId: string, areas: AreaOrg[]): Set<string> {
  const ids = new Set([areaId]);
  let cresceu = true;
  while (cresceu) {
    cresceu = false;
    for (const a of areas) {
      if (a.ligada_a_id && ids.has(a.ligada_a_id) && !ids.has(a.id)) {
        ids.add(a.id);
        cresceu = true;
      }
    }
  }
  return ids;
}

/**
 * Áreas a que `area` pode ficar ligada, pelas mesmas regras do banco: ativa, da mesma unidade ou
 * corporativa (corporativa só se liga a corporativa) e sem formar ciclo. O banco confere de novo.
 */
export function opcoesDeLigacao(area: Pick<AreaOrg, "id" | "unidade_id">, areas: AreaOrg[]): AreaOrg[] {
  const fora = descendentes(area.id, areas);
  return areas
    .filter((a) => a.ativa && !fora.has(a.id))
    .filter((a) => (area.unidade_id === null ? a.unidade_id === null : a.unidade_id === null || a.unidade_id === area.unidade_id))
    .sort(ordem);
}

/**
 * Hierarquia calculada uma vez por tela (sugestão do Codex na auditoria do PR #9): filhas por área
 * e as candidatas a "ligada a" já separadas por unidade e ordenadas. `opcoes(area)` dá o mesmo
 * resultado de `opcoesDeLigacao`, sem percorrer a lista inteira para cada área.
 */
export function hierarquia(areas: AreaOrg[]) {
  const filhas = new Map<string, string[]>();
  for (const a of areas) {
    if (!a.ligada_a_id) continue;
    const l = filhas.get(a.ligada_a_id) ?? [];
    l.push(a.id);
    filhas.set(a.ligada_a_id, l);
  }
  const ativas = areas.filter((a) => a.ativa).sort(ordem);
  const corporativas = ativas.filter((a) => a.unidade_id === null);
  const porUnidade = new Map<string, AreaOrg[]>();
  const candidatas = (unidade: string | null) => {
    if (unidade === null) return corporativas;
    let l = porUnidade.get(unidade);
    if (!l) {
      l = ativas.filter((a) => a.unidade_id === null || a.unidade_id === unidade);
      porUnidade.set(unidade, l);
    }
    return l;
  };
  const abaixo = (id: string) => {
    const ids = new Set([id]);
    const pilha = [id];
    while (pilha.length) {
      for (const f of filhas.get(pilha.pop()!) ?? []) {
        if (!ids.has(f)) {
          ids.add(f);
          pilha.push(f);
        }
      }
    }
    return ids;
  };
  return {
    opcoes(area: Pick<AreaOrg, "id" | "unidade_id">): AreaOrg[] {
      const fora = abaixo(area.id);
      return candidatas(area.unidade_id).filter((a) => !fora.has(a.id));
    },
  };
}

/** Quantas áreas há na árvore (para o resumo "12 áreas · 3 níveis"). */
export function contarNos(nos: NoOrg[]): { areas: number; niveis: number } {
  let areas = 0;
  let niveis = 0;
  const andar = (l: NoOrg[], n: number) => {
    for (const x of l) {
      areas++;
      niveis = Math.max(niveis, n);
      andar(x.filhas, n + 1);
    }
  };
  andar(nos, 1);
  return { areas, niveis };
}

/**
 * Selo discreto da caixa máxima (seção 9 do PLANO-caixa-sem-ninguem): quantas unidades (e se o
 * Corporativo) ela atende quando a diretoria está sem usuários habilitados.
 */
export function rotuloCaixaMaxima(unidades: number, corporativo: boolean): string | null {
  if (unidades === 0 && !corporativo) return null;
  const u = unidades === 0 ? null : unidades === 1 ? "1 unidade" : `${unidades} unidades`;
  return `Caixa máxima · ${[u, corporativo ? "Corporativo" : null].filter(Boolean).join(" e ")}`;
}
