import "server-only";
import type { ConteudoDocumento } from "@/lib/documento-formatado";
import type { AcaoAndamento } from "@/lib/andamento";
import type { PrazoTipo } from "@/lib/prazo";
import { chaveBusca } from "@/lib/busca";
import { ABAS_CAIXA, type AbaCaixa, type AbaConsulta, abaAberta, type Condicao, condicoesDaAba, condicoesDoFiltro, type FiltroConsulta, FILTROS_RAPIDOS, type FiltroRapido } from "@/lib/caixa-abas";
import { type ContagemPrazos, type FiltroCaixa, POR_PAGINA, somarDias, termoBusca } from "@/lib/caixa";
import { criarClienteServidor } from "@/lib/supabase/server";

export type ProcessoResumo = {
  id: string;
  nup: string;
  tipo: string;
  assunto: string;
  objeto: string | null;
  numero_documento: string | null;
  orgao_id: string;
  orgao_sigla: string;
  unidade_id: string;
  unidade_sigla: string;
  recebido_em: string;
  prazo: string;
  prazo_tipo: PrazoTipo;
  prazo_dias: number | null;
  risco: string | null;
  concluido_em: string | null;
  providencias: string[];
  conhecimento: string[];
  areas_abertas: string[];
  ultima_movimentacao: string | null;
};

export type DocumentoItem = {
  id: string;
  tipo: "oficio_recebido" | "despacho" | "oficio_resposta";
  titulo: string;
  autor_caminho: string;
  autor_nome: string | null;
  criado_em: string;
};

export type AndamentoItem = {
  id: string;
  ator: "usuario" | "ia" | "monitor";
  ator_rotulo: string;
  usuario_nome: string | null;
  acao: AcaoAndamento;
  detalhe: Record<string, unknown>;
  criado_em: string;
};

export type LinhaArea = {
  area_id: string;
  papel: "providencias" | "conhecimento";
  aberta: boolean;
  origem: "gerado" | "recebido";
  recebida_em: string | null;
  atribuida_a: string | null;
  atribuida_nome: string | null;
  /** A passagem atual chegou no lugar desta caixa, que estava sem usuários habilitados. */
  substitui_area_id: string | null;
};

/** Linha do Controle de Processos de uma área (vw_controle). */
export type ControleItem = {
  id: string;
  papel: "providencias" | "conhecimento";
  origem: "gerado" | "recebido";
  recebida_em: string | null;
  atribuida_a: string | null;
  atribuida_nome: string | null;
  nup: string;
  tipo: string;
  assunto: string;
  numero_documento: string | null;
  orgao_sigla: string;
  prazo: string;
  retorno_data: string | null;
  retorno_origem: string | null;
  providencias_abertas: string[];
  parado_desde: string;
};

/** Retorno programado pendente (vw_retorno). */
export type RetornoItem = {
  id: string;
  processo_id: string;
  nup: string;
  assunto: string;
  area_origem_id: string;
  origem_caminho: string;
  area_destino_id: string;
  destino_caminho: string;
  data: string;
};

/** Minuta da área em que se está (public.minutas). `versao` avisa de gravação concorrente. */
export type RascunhoItem = {
  id: string;
  tipo: "despacho" | "oficio_resposta";
  texto: string;
  autor_nome: string;
  atualizado_em: string;
  versao: number;
  /** Formatação do editor (nula: minuta só com texto). */
  conteudo: ConteudoDocumento | null;
};

export const ROTULO_DOCUMENTO: Record<DocumentoItem["tipo"], string> = {
  oficio_recebido: "Documento recebido",
  despacho: "Despacho",
  oficio_resposta: "Ofício de resposta",
};

const CAMPOS =
  "id, nup, tipo, assunto, objeto, numero_documento, orgao_id, orgao_sigla, unidade_id, unidade_sigla, recebido_em, prazo, prazo_tipo, prazo_dias, risco, concluido_em, providencias, conhecimento, areas_abertas, ultima_movimentacao";

/**
 * Uma página da Pesquisa (toda a entidade, no que o RLS deixa ver). Filtros, busca e ordenação rodam no banco (o RLS decide o que é visível),
 * então nenhum processo some por causa do limite de linhas da API.
 */
export async function listarProcessos(
  entidadeId: string,
  perfilId: string,
  o: { filtro: FiltroCaixa; q: string; hoje: string; pagina: number },
): Promise<{ itens: ProcessoResumo[]; total: number; pagina: number }> {
  const supabase = await criarClienteServidor(perfilId);
  const termo = termoBusca(o.q);
  const filtrada = (head: boolean) => {
    let c = supabase.from("vw_processo").select(CAMPOS, { count: "exact", head }).eq("entidade_id", entidadeId);
    if (o.filtro === "abertos" || o.filtro === "risco") c = c.is("concluido_em", null);
    if (o.filtro === "respondidos") c = c.not("concluido_em", "is", null);
    if (o.filtro === "risco") c = c.lte("prazo", somarDias(o.hoje, 3));
    if (termo) {
      const v = `"*${termo}*"`;
      // Busca normalizada por número (Fase 2.3): "2184/2026" acha "Ofício nº 2.184/2026". A chave
      // só tem letras e dígitos; sem ela (termo só de pontuação), vale só a busca textual.
      const chave = chaveBusca(termo);
      const normalizada = chave ? `,nup_busca.ilike.*${chave}*,numero_busca.ilike.*${chave}*` : "";
      c = c.or(`nup.ilike.${v},numero_documento.ilike.${v},assunto.ilike.${v},orgao_sigla.ilike.${v}${normalizada}`);
    }
    return c;
  };
  const pagina = async (n: number) => {
    const inicio = (n - 1) * POR_PAGINA;
    return filtrada(false)
      .order("concluido_em", { ascending: false, nullsFirst: true })
      .order("prazo")
      .order("nup")
      .range(inicio, inicio + POR_PAGINA - 1);
  };
  let n = Math.max(o.pagina, 1);
  let r = await pagina(n);
  // Página além da última (endereço antigo, lista que diminuiu): o PostgREST responde 416
  // (PGRST103). Volta para a última página que existe.
  if (r.error?.code === "PGRST103") {
    const contagem = await filtrada(true);
    if (contagem.error) throw new Error("Não foi possível carregar os processos.");
    n = Math.max(1, Math.ceil((contagem.count ?? 0) / POR_PAGINA));
    r = await pagina(n);
  }
  if (r.error) throw new Error("Não foi possível carregar os processos.");
  return { itens: (r.data ?? []) as ProcessoResumo[], total: r.count ?? 0, pagina: n };
}

/**
 * Contagens do alerta de prazo, feitas no banco sobre todos os processos abertos visíveis:
 * vencidos (antes de hoje), vencem hoje e próximos 3 dias, como os contadores do Início.
 */
export async function contarAlertas(entidadeId: string, perfilId: string, hoje: string): Promise<ContagemPrazos> {
  const supabase = await criarClienteServidor(perfilId);
  const abertos = () =>
    supabase.from("vw_processo").select("id", { count: "exact", head: true }).eq("entidade_id", entidadeId).is("concluido_em", null);
  const [v, h, r] = await Promise.all([
    abertos().lt("prazo", hoje),
    abertos().eq("prazo", hoje),
    abertos().gt("prazo", hoje).lte("prazo", somarDias(hoje, 3)),
  ]);
  if (v.error || h.error || r.error) throw new Error("Não foi possível carregar os alertas de prazo.");
  return { vencidos: v.count ?? 0, venceHoje: h.count ?? 0, proximos: r.count ?? 0 };
}

/**
 * Todos os documentos do processo, na ordem de inclusão. A API do Supabase devolve no máximo 1000
 * linhas por pedido (I3 da auditoria do PR #24): busca em lotes até o fim, para a árvore e a
 * numeração (1, 2, 3…) nunca pararem no documento 1000. Ordem estável: criado_em, ordem, id.
 * Depende do limite da API (`max_rows`, padrão 1000 no Supabase, igual no local e na homologação):
 * o lote NUNCA pode ser maior que esse limite, senão um lote cortado pareceria o último (S1 da
 * 2ª auditoria). Testado em processos-paginacao.test.ts.
 */
export const LOTE_DOCUMENTOS = 1000;
export async function todosOsDocumentos(supabase: Awaited<ReturnType<typeof criarClienteServidor>>, processoId: string) {
  const todos: unknown[] = [];
  for (let de = 0; ; de += LOTE_DOCUMENTOS) {
    const r = await supabase
      .from("documento")
      .select("id, tipo, titulo, autor_caminho, autor_nome, criado_em")
      .eq("processo_id", processoId)
      .order("criado_em")
      .order("ordem")
      .order("id")
      .range(de, de + LOTE_DOCUMENTOS - 1);
    if (r.error) return { data: null, error: r.error };
    todos.push(...(r.data ?? []));
    if ((r.data?.length ?? 0) < LOTE_DOCUMENTOS) return { data: todos, error: null };
  }
}

/**
 * Processo com documentos, andamento e áreas. Null se não existe, se o usuário não pode ver ou
 * se é de outra entidade que não a da sessão (endereço aberto direto com outra entidade em uso).
 */
export async function carregarProcesso(id: string, entidadeId: string, perfil: { id: string; atuante: boolean }) {
  const supabase = await criarClienteServidor(perfil.id);
  const perfilId = perfil.atuante ? perfil.id : null;
  const [proc, docs, andamento, linhas, retornos, rascunhos] = await Promise.all([
    supabase.from("vw_processo").select(CAMPOS).eq("id", id).eq("entidade_id", entidadeId).maybeSingle(),
    todosOsDocumentos(supabase, id),
    supabase
      .from("andamento")
      .select("id, ator, ator_rotulo, usuario_nome, acao, detalhe, criado_em")
      .eq("processo_id", id)
      .order("criado_em", { ascending: false })
      .order("ordem", { ascending: false }),
    supabase
      .from("processo_area")
      .select("area_id, papel, aberta, origem, recebida_em, atribuida_a, atribuida_nome, substitui_area_id")
      .eq("processo_id", id),
    supabase.from("vw_retorno").select(CAMPOS_RETORNO).eq("processo_id", id).order("data"),
    // Só as minutas da área em que se está (não a soma das áreas da pessoa).
    perfilId
      ? supabase.rpc("minutas", { p_perfil: perfilId, p_processo: id })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (proc.error || docs.error || andamento.error || linhas.error || retornos.error || rascunhos.error) {
    throw new Error("Não foi possível carregar o processo.");
  }
  if (!proc.data) return null;
  return {
    processo: proc.data as ProcessoResumo,
    documentos: (docs.data ?? []) as DocumentoItem[],
    andamento: (andamento.data ?? []) as AndamentoItem[],
    linhas: (linhas.data ?? []) as LinhaArea[],
    retornos: (retornos.data ?? []) as RetornoItem[],
    rascunhos: (rascunhos.data ?? []) as RascunhoItem[],
  };
}

/**
 * Texto de um documento do processo. O banco só entrega o conteúdo por `ler_documento`, que
 * registra o acesso (LGPD) na mesma transação. Null se o documento não existe ou não é visível.
 */
export async function abrirDocumento(
  processoId: string,
  documentoId: string,
  perfilId: string | null,
): Promise<{ texto: string; conteudo: ConteudoDocumento | null } | { restrito: true } | null> {
  // Sem área em uso (admin sem área, monitora): só metadados, nada a registrar.
  if (!perfilId) return { restrito: true };
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase.rpc("ler_documento_formatado", {
    p_processo: processoId,
    p_documento: documentoId,
    p_perfil: perfilId,
  });
  if (error?.hint === "sem_permissao") return null;
  // Decisão a (SEI): o texto é só das áreas por onde o processo passou. Nada é registrado.
  if (error?.hint === "conteudo_restrito") return { restrito: true };
  if (error) throw new Error("Não foi possível abrir o documento.");
  const lido = data as { texto: string; conteudo: ConteudoDocumento | null };
  return { texto: lido.texto, conteudo: lido.conteudo ?? null };
}

const CAMPOS_CONTROLE =
  "id, papel, origem, recebida_em, atribuida_a, atribuida_nome, nup, tipo, assunto, numero_documento, orgao_sigla, prazo, retorno_data, retorno_origem, providencias_abertas, parado_desde";

export const FILTROS_PRAZO = ["vencidos", "vence_hoje", "proximos"] as const;
export type FiltroPrazo = (typeof FILTROS_PRAZO)[number];
export const ORDENS_CONTROLE = ["recebimento", "prazo", "nup"] as const;
export type OrdemControle = (typeof ORDENS_CONTROLE)[number];
const CAMPOS_RETORNO = "id, processo_id, nup, assunto, area_origem_id, origem_caminho, area_destino_id, destino_caminho, data";

/**
 * Uma página de um grupo (Recebidos ou Gerados) do Controle de Processos da área. Filtros
 * (atribuição, marcador, situação do prazo), ordenação e paginação no banco. Na ordem padrão
 * (recebimento) os novos na área vêm primeiro; toda ordem termina em NUP e id (estável).
 */
export async function listarControle(
  entidadeId: string,
  o: {
    perfilId: string;
    areaId: string;
    origem: "recebido" | "gerado";
    atribuidosA: string | null;
    pagina: number;
    marcadorId?: string | null;
    prazo?: FiltroPrazo | null;
    ordem?: OrdemControle;
    hoje: string;
  },
): Promise<{ itens: ControleItem[]; total: number; pagina: number }> {
  const supabase = await criarClienteServidor(o.perfilId);
  const filtrada = (head: boolean) => {
    // Filtro por marcador no banco (public.controle_com_marcador): conta e pagina como a visão.
    const origem = o.marcadorId
      ? supabase
          .rpc("controle_com_marcador", { p_perfil: o.perfilId, p_marcador: o.marcadorId }, { count: "exact", head })
          .select(CAMPOS_CONTROLE)
      : supabase.from("vw_controle").select(CAMPOS_CONTROLE, { count: "exact", head });
    let c = origem
      .eq("entidade_id", entidadeId)
      .eq("area_id", o.areaId)
      .eq("origem", o.origem);
    if (o.atribuidosA) c = c.eq("atribuida_a", o.atribuidosA);
    // Situação do prazo do órgão, com a mesma regra dos contadores do Início (só providências).
    if (o.prazo) c = c.eq("papel", "providencias");
    if (o.prazo === "vencidos") c = c.lt("prazo", o.hoje);
    if (o.prazo === "vence_hoje") c = c.eq("prazo", o.hoje);
    if (o.prazo === "proximos") c = c.gt("prazo", o.hoje).lte("prazo", somarDias(o.hoje, 3));
    return c;
  };
  const pagina = (n: number) => {
    const inicio = (n - 1) * POR_PAGINA;
    let c = filtrada(false);
    if (o.ordem === "prazo") c = c.order("prazo");
    else if (o.ordem !== "nup") c = c.order("recebida_em", { ascending: false, nullsFirst: true });
    return c
      .order("nup")
      .order("id")
      .range(inicio, inicio + POR_PAGINA - 1);
  };
  let n = Math.max(o.pagina, 1);
  let r = await pagina(n);
  if (r.error?.code === "PGRST103") {
    const contagem = await filtrada(true);
    if (contagem.error) throw new Error("Não foi possível carregar os processos.");
    n = Math.max(1, Math.ceil((contagem.count ?? 0) / POR_PAGINA));
    r = await pagina(n);
  }
  if (r.error) throw new Error("Não foi possível carregar os processos.");
  return { itens: (r.data ?? []) as ControleItem[], total: r.count ?? 0, pagina: n };
}

/** Linha da caixa da área (Entrada, Gerados, Encaminhados, Todos). Campos de cada fonte são opcionais. */
export type ItemCaixa = ControleItem & {
  aberta?: boolean;
  encaminhado?: boolean;
  enviado_em?: string | null;
  enviado_para?: string[] | null;
  aguardando_data?: string | null;
  aguardando_de?: string | null;
  concluido_em?: string | null;
};

const CAMPOS_CAIXA =
  "id, papel, origem, recebida_em, atribuida_a, atribuida_nome, nup, tipo, assunto, numero_documento, orgao_sigla, prazo, retorno_data, retorno_origem, providencias_abertas, aberta, aberta_em, encaminhado, enviado_em, enviado_para, aguardando_data, aguardando_de, concluido_em";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- construtor do PostgREST de duas fontes com as mesmas colunas
function aplicar<Q extends Record<string, any>>(c: Q, condicoes: Condicao[]): Q {
  let q = c;
  for (const k of condicoes) {
    if (k.tipo === "eq") q = q.eq(k.coluna, k.valor);
    else if (k.tipo === "nulo") q = q.is(k.coluna, null);
    else if (k.tipo === "naoNulo") q = q.not(k.coluna, "is", null);
    else if (k.tipo === "ou") q = q.or(k.expressao);
    else q = q[k.tipo](k.coluna, k.valor);
  }
  return q;
}

type OpcoesCaixa = {
  perfilId: string;
  areaId: string;
  userId: string;
  aba: AbaConsulta;
  filtro: FiltroConsulta | null;
  /** Endereço antigo ?ver=meus: só os atribuídos à pessoa, junto com o filtro. */
  meus?: boolean;
  marcadorId?: string | null;
  hoje: string;
};

/**
 * Consulta da aba: Entrada e Gerados no vw_controle (o que está aberto na área; o filtro por
 * marcador usa public.controle_com_marcador); Encaminhados e Todos no vw_caixa_area (toda a
 * participação da área). O marcador só vale nas abas abertas (marcadores são da caixa).
 */
type Cliente = Awaited<ReturnType<typeof criarClienteServidor>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- duas fontes (visão ou função) com as mesmas colunas; o resultado é tipado em listarCaixa
function consultaCaixa(supabase: Cliente, o: OpcoesCaixa, entidadeId: string, head: boolean, comFiltro = true): any {
  const aberta = abaAberta(o.aba);
  const origem = aberta
    ? o.marcadorId
      ? supabase.rpc("controle_com_marcador", { p_perfil: o.perfilId, p_marcador: o.marcadorId }, { count: "exact", head }).select(CAMPOS_CONTROLE)
      : supabase.from("vw_controle").select(CAMPOS_CONTROLE, { count: "exact", head })
    : supabase.from("vw_caixa_area").select(CAMPOS_CAIXA, { count: "exact", head });
  const base = origem.eq("entidade_id", entidadeId).eq("area_id", o.areaId);
  return aplicar(base, [...condicoesDaAba(o.aba), ...(comFiltro ? condicoesDoFiltro(o.aba, o.filtro, o.hoje, o.userId, o.meus) : [])]);
}

/** Uma página da aba, com ordenação estável (termina em NUP e id). */
export async function listarCaixa(
  entidadeId: string,
  o: OpcoesCaixa & { pagina: number; ordem?: OrdemControle },
): Promise<{ itens: ItemCaixa[]; total: number; pagina: number }> {
  const supabase = await criarClienteServidor(o.perfilId);
  const pagina = async (n: number) => {
    const inicio = (n - 1) * POR_PAGINA;
    let c = consultaCaixa(supabase, o, entidadeId, false);
    if (o.ordem === "prazo") c = c.order("prazo");
    else if (o.ordem !== "nup") {
      if (o.aba === "encaminhados") c = c.order("enviado_em", { ascending: false });
      else if (o.aba === "todos") c = c.order("aberta", { ascending: false }).order("aberta_em", { ascending: false });
      else c = c.order("recebida_em", { ascending: false, nullsFirst: true });
    }
    return c.order("nup").order("id").range(inicio, inicio + POR_PAGINA - 1);
  };
  let n = Math.max(o.pagina, 1);
  let r: { data: unknown[] | null; error: { code?: string } | null; count: number | null } = await pagina(n);
  if (r.error?.code === "PGRST103") {
    const contagem = await consultaCaixa(supabase, o, entidadeId, true);
    if (contagem.error) throw new Error("Não foi possível carregar os processos.");
    n = Math.max(1, Math.ceil((contagem.count ?? 0) / POR_PAGINA));
    r = await pagina(n);
  }
  if (r.error) throw new Error("Não foi possível carregar os processos.");
  return { itens: (r.data ?? []) as unknown as ItemCaixa[], total: r.count ?? 0, pagina: n };
}

/** Contagens das abas (sem filtro nem marcador) e dos filtros rápidos na aba atual. */
export async function contarCaixa(
  entidadeId: string,
  o: OpcoesCaixa,
): Promise<{ abas: Record<AbaCaixa, number>; filtros: Record<FiltroRapido, number> }> {
  const supabase = await criarClienteServidor(o.perfilId);
  const contar = async (x: OpcoesCaixa, comFiltro: boolean) => {
    const r = await consultaCaixa(supabase, x, entidadeId, true, comFiltro);
    if (r.error) throw new Error("Não foi possível contar os processos.");
    return r.count ?? 0;
  };
  const [abas, filtros] = await Promise.all([
    // Com marcador escolhido, Entrada e Gerados contam só os marcados (o marcador vale nas duas;
    // assim quem chega de Marcadores vê em qual aba estão). Encaminhados e Todos ignoram o marcador.
    Promise.all(
      ABAS_CAIXA.map((a) => contar({ ...o, aba: a.chave, filtro: null, meus: false, marcadorId: abaAberta(a.chave) ? o.marcadorId : null }, false)),
    ),
    // Cada número conta o que o botão abre (reauditoria do PR #28, I2): vindo de um endereço
    // antigo ("abertos", talvez com ?ver=meus), o botão leva à Entrada, sem a restrição antiga.
    Promise.all(
      FILTROS_RAPIDOS.map((f) => contar({ ...o, aba: o.aba === "abertos" ? "entrada" : o.aba, meus: false, filtro: f.chave }, true)),
    ),
  ]);
  return {
    abas: Object.fromEntries(ABAS_CAIXA.map((a, i) => [a.chave, abas[i]])) as Record<AbaCaixa, number>,
    filtros: Object.fromEntries(FILTROS_RAPIDOS.map((f, i) => [f.chave, filtros[i]])) as Record<FiltroRapido, number>,
  };
}

/**
 * Alertas da área: prazo do órgão das providências abertas (vencidos, vencem hoje, próximos 3
 * dias, como os contadores do Início) e retornos programados vencidos que a área deve.
 */
export async function contarAlertasArea(
  entidadeId: string,
  perfilId: string,
  areaId: string,
  hoje: string,
): Promise<ContagemPrazos & { retornosVencidos: number }> {
  const supabase = await criarClienteServidor(perfilId);
  const daArea = () =>
    supabase.from("vw_controle").select("id", { count: "exact", head: true }).eq("entidade_id", entidadeId).eq("area_id", areaId);
  const prov = () => daArea().eq("papel", "providencias");
  const [v, h, r, rv] = await Promise.all([
    prov().lt("prazo", hoje),
    prov().eq("prazo", hoje),
    prov().gt("prazo", hoje).lte("prazo", somarDias(hoje, 3)),
    daArea().lt("retorno_data", hoje),
  ]);
  if (v.error || h.error || r.error || rv.error) throw new Error("Não foi possível carregar os alertas de prazo.");
  return { vencidos: v.count ?? 0, venceHoje: h.count ?? 0, proximos: r.count ?? 0, retornosVencidos: rv.count ?? 0 };
}

export const FILTROS_PENDENCIA = [
  "vencidos",
  "vence_hoje",
  "proximos",
  "para_devolver",
  "novos",
  "sem_responsavel",
  "parados",
  "aguardando",
] as const;
export type FiltroPendencia = (typeof FILTROS_PENDENCIA)[number];
export type ContagemPendencias = Record<FiltroPendencia, number>;

/** Linha da lista de trabalho do Início (public.pendencias). */
export type PendenciaItem = {
  id: string;
  nup: string;
  assunto: string;
  prazo: string;
  papel: "providencias" | "conhecimento" | null;
  recebida_em: string | null;
  atribuida_nome: string | null;
  providencias_abertas: string[];
  parado_desde: string | null;
  devolver_data: string | null;
  devolver_para: string | null;
  aguardando_data: string | null;
  aguardando_de: string | null;
  vencido: boolean;
  vence_hoje: boolean;
  proximos: boolean;
  para_devolver: boolean;
  novo: boolean;
  sem_responsavel: boolean;
  parado: boolean;
  aguardando: boolean;
  urgencia: string;
  /** Retornos pendentes que a área aguarda neste processo e quantos vencem depois do prazo do órgão. */
  aguardando_total: number;
  aguardando_apos_prazo: number;
};

/** Contadores do Início, contados no banco na área do perfil em uso. */
export async function contarPendencias(perfilId: string): Promise<ContagemPendencias> {
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase.rpc("pendencias_da_area", { p_perfil: perfilId }).single();
  if (error) throw new Error("Não foi possível carregar as pendências da área.");
  return data as ContagemPendencias;
}

/** Uma página da lista de trabalho do Início, filtrada pelo contador escolhido (null = tudo). */
export async function listarPendencias(
  perfilId: string,
  o: { filtro: FiltroPendencia | null; pagina: number },
): Promise<{ itens: PendenciaItem[]; total: number; pagina: number }> {
  const supabase = await criarClienteServidor(perfilId);
  const consulta = (head: boolean) =>
    supabase.rpc("pendencias", { p_perfil: perfilId, p_filtro: o.filtro }, { count: "exact", head });
  const pagina = (n: number) => {
    const inicio = (n - 1) * POR_PAGINA;
    return consulta(false)
      .select("*")
      .order("urgencia")
      .order("nup")
      .order("id")
      .range(inicio, inicio + POR_PAGINA - 1);
  };
  let n = Math.max(o.pagina, 1);
  let r = await pagina(n);
  if (r.error?.code === "PGRST103") {
    const contagem = await consulta(true);
    if (contagem.error) throw new Error("Não foi possível carregar as pendências.");
    n = Math.max(1, Math.ceil((contagem.count ?? 0) / POR_PAGINA));
    r = await pagina(n);
  }
  if (r.error) throw new Error("Não foi possível carregar as pendências.");
  return { itens: (r.data ?? []) as PendenciaItem[], total: r.count ?? 0, pagina: n };
}

const LIMITE_RETORNOS = 200;

/** Quadros do retorno programado da área: o que ela deve devolver e o que espera de outras. */
export async function listarRetornos(entidadeId: string, perfilId: string, areaId: string) {
  const supabase = await criarClienteServidor(perfilId);
  const quadro = (coluna: "area_destino_id" | "area_origem_id") =>
    supabase
      .from("vw_retorno")
      .select(CAMPOS_RETORNO, { count: "exact" })
      .eq("entidade_id", entidadeId)
      .eq(coluna, areaId)
      .order("data")
      .order("nup")
      .range(0, LIMITE_RETORNOS - 1);
  const [devolver, aguardando] = await Promise.all([quadro("area_destino_id"), quadro("area_origem_id")]);
  if (devolver.error || aguardando.error) throw new Error("Não foi possível carregar os retornos programados.");
  return {
    paraDevolver: { itens: (devolver.data ?? []) as RetornoItem[], total: devolver.count ?? 0 },
    aguardando: { itens: (aguardando.data ?? []) as RetornoItem[], total: aguardando.count ?? 0 },
    limite: LIMITE_RETORNOS,
  };
}

/** Recebe o processo na área em que o usuário está (tira o vermelho). True se recebeu agora. */
export async function receberNaArea(perfilId: string, processoId: string): Promise<boolean> {
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase.rpc("receber", { p_perfil: perfilId, p_processo: processoId });
  if (error) throw new Error("Não foi possível registrar o recebimento.");
  return data === true;
}

/** Pessoas da área em que o usuário está (para atribuir). */
export async function pessoasDaArea(perfilId: string): Promise<{ user_id: string; nome: string }[]> {
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase.rpc("pessoas_da_area", { p_perfil: perfilId });
  if (error) throw new Error("Não foi possível carregar as pessoas da área.");
  return ((data ?? []) as { user_id: string; nome: string }[]).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Desde quando o processo está parado na área (Fase 2.3): início do ciclo ou último ato relevante dela. */
export async function paradoNaArea(perfilId: string, processoId: string, areaId: string): Promise<string | null> {
  const supabase = await criarClienteServidor(perfilId);
  const { data, error } = await supabase
    .from("vw_controle")
    .select("parado_desde")
    .eq("id", processoId)
    .eq("area_id", areaId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível carregar o processo.");
  return (data?.parado_desde as string | undefined) ?? null;
}
