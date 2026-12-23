// Acompanhamento das leituras em andamento na lista de unidades (Fase 2.5i, reauditorias do PR #14).
//
// - Uma consulta agrupada por vez (nunca duas ao mesmo tempo); resposta de consulta antiga não
//   sobrepõe a de uma mais nova.
// - Quem diz que a leitura venceu é o SERVIDOR: `vencida` só vem verdadeira quando a consulta
//   começou depois do prazo e a leitura ainda estava pendente. O navegador nunca declara
//   "interrompida" pelo próprio relógio, então uma resposta atrasada não interrompe uma leitura que
//   terminou no meio do caminho (I1 da reauditoria em fb187f2).
// - Falha (erro, resposta vazia ou incompleta) não muda o que está na tela; a próxima tentativa
//   espera cada vez mais (4 s, 8 s, 16 s… até 60 s). Nada de ciclo curto depois do prazo (I2).
// - Com a aba oculta não consulta; ao voltar, consulta na hora.

export type EstadoLeitura = { id: string; situacao: string; prazo: string | null; vencida: boolean };
export type RespostaLeituras = { ok: true; itens: EstadoLeitura[] } | { ok: false };

export const INTERVALO = 4_000;
export const INTERVALO_MAXIMO = 60_000;
/** Margem para diferença de relógio entre o servidor do Liame e o banco. */
export const MARGEM_PRAZO = 2_000;

/** No servidor: a leitura venceu se continua lendo e o prazo passou antes de a consulta começar. */
export function vencidaNoServidor(situacao: string, prazo: string | null, inicioDaConsulta: number): boolean {
  return situacao === "lendo" && !!prazo && new Date(prazo).getTime() + MARGEM_PRAZO <= inicioDaConsulta;
}

type Opcoes = {
  /** Leituras pendentes e seus prazos (ms; Infinity quando sem prazo). */
  prazos: Map<string, number>;
  consultar: (ids: string[]) => Promise<RespostaLeituras>;
  oculta: () => boolean;
  /** Alguma leitura terminou: recarregar a lista. */
  aoMudar: () => void;
  /** O servidor confirmou leituras pendentes com o prazo vencido. */
  aoInterromper: (ids: string[]) => void;
  agora?: () => number;
};

/** Começa a acompanhar; devolve `voltou` (chamar quando a aba fica visível) e `parar`. */
export function acompanharLeituras(o: Opcoes): { voltou: () => void; parar: () => void } {
  const agora = o.agora ?? Date.now;
  const prazos = new Map(o.prazos);
  let ativo = true;
  let emCurso = false;
  let falhas = 0;
  let sequencia = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const agendar = () => {
    if (timer) clearTimeout(timer);
    if (!ativo || !prazos.size) return;
    let espera = falhas ? Math.min(INTERVALO * 2 ** falhas, INTERVALO_MAXIMO) : INTERVALO;
    // Sem falhas, a próxima consulta pode adiantar para logo depois do prazo (com a margem).
    const ateVencer = Math.min(...prazos.values()) + MARGEM_PRAZO + 500 - agora();
    if (!falhas && ateVencer > 0 && ateVencer < espera) espera = ateVencer;
    timer = setTimeout(consultar, espera);
  };

  async function consultar() {
    if (!ativo || emCurso || !prazos.size) return;
    if (o.oculta()) return; // retoma em `voltou`
    emCurso = true;
    const minha = ++sequencia;
    const ids = [...prazos.keys()];
    let r: RespostaLeituras;
    try {
      r = await o.consultar(ids);
    } catch {
      r = { ok: false };
    }
    emCurso = false;
    if (!ativo || minha !== sequencia) return;
    const itens = r.ok ? r.itens.filter((x) => prazos.has(x.id)) : [];
    if (!r.ok || itens.length !== ids.length) {
      falhas++;
      return agendar();
    }
    falhas = 0;
    if (itens.some((x) => x.situacao !== "lendo")) {
      o.aoMudar();
      return agendar();
    }
    const vencidas = itens.filter((x) => x.vencida).map((x) => x.id);
    for (const x of itens) prazos.set(x.id, x.prazo ? new Date(x.prazo).getTime() : Infinity);
    if (vencidas.length) {
      for (const id of vencidas) prazos.delete(id);
      o.aoInterromper(vencidas);
    }
    agendar();
  }

  agendar();
  return {
    voltou: () => {
      if (!o.oculta()) void consultar();
    },
    parar: () => {
      ativo = false;
      if (timer) clearTimeout(timer);
    },
  };
}
