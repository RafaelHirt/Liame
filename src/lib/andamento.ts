import { formatarDia, type PrazoTipo, rotuloPrazo } from "@/lib/prazo";

export type AcaoAndamento =
  | "autuado"
  | "assinatura_pedida"
  | "minuta_assinada"
  | "assinatura_cancelada"
  | "oficio_enviado"
  | "processo_concluido"
  | "encaminhado"
  | "tramitado"
  | "despacho"
  | "ciencia"
  | "concluido_area"
  | "devolvido_diretoria"
  | "respondido"
  | "redistribuido"
  | "recebido"
  | "atribuido"
  | "reaberto"
  | "retorno_prorrogado"
  | "retorno_cancelado"
  | "rascunho_excluido"
  | "retorno_redistribuido"
  | "conclusao_excepcional"
  | "relacionado"
  | "relacionamento_desfeito"
  | "oficio_juntado"
  | "numero_ente_definido";

type Detalhe = Record<string, unknown>;

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

type Retrato = { sigla?: string; caminho?: string; nome?: string } | null;
const sigla = (r: unknown): string => {
  const x = r as Retrato;
  return (x && (x.sigla || x.caminho)) || "?";
};

/**
 * Frases dos redirecionamentos (caixa sem ninguém), a partir do retrato gravado no envio: o
 * organograma mudar depois não altera a leitura.
 */
export function textoRedirecionamentos(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => {
    const r = x as { pretendida?: Retrato; efetiva?: Retrato; participacao?: string };
    const ciencia = r.participacao === "conhecimento";
    if (!r.efetiva) {
      return ciencia
        ? `A ciência de ${sigla(r.pretendida)} não foi entregue: não havia usuários habilitados para receber.`
        : `Não entregue a ${sigla(r.pretendida)}: não havia usuários habilitados para receber, nem na área de cima.`;
    }
    return `${ciencia ? "Ciência enviada" : "Enviado"} para ${sigla(r.efetiva)} porque ${sigla(r.pretendida)} ainda não tem usuários habilitados.`;
  });
}

/** "A", "A e B", "A, B e C". */
export function juntar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

/** Frase do histórico a partir da ação e do retrato gravado no andamento. */
function rotuloTipo(tipo: unknown, inicial = false): string {
  const t = tipo === "despacho" ? "despacho" : tipo === "oficio_resposta" ? "ofício de resposta" : "ofício";
  return inicial ? t[0]!.toUpperCase() + t.slice(1) : t;
}

export function textoAndamento(acao: AcaoAndamento, detalhe: Detalhe = {}): string {
  switch (acao) {
    case "oficio_juntado": {
      const orgao = texto(detalhe.orgao);
      return `${texto(detalhe.documento) ?? "Ofício"}${orgao ? ` de ${orgao}` : ""} juntado ao processo.`;
    }
    case "assinatura_pedida": {
      const pessoas = Array.isArray(detalhe.pessoas) ? detalhe.pessoas.filter((x): x is string => typeof x === "string") : [];
      return `Assinatura de ${rotuloTipo(detalhe.tipo)} pedida a ${pessoas.length ? pessoas.join(", ") : "outra pessoa"}.`;
    }
    case "minuta_assinada":
      return `${rotuloTipo(detalhe.tipo, true)} assinado.`;
    case "assinatura_cancelada":
      return `Assinatura de ${rotuloTipo(detalhe.tipo)} cancelada para edição. O que foi assinado fica guardado.`;
    case "oficio_enviado": {
      const para = [texto(detalhe.setor), texto(detalhe.ente)].filter(Boolean).join(" · ");
      return `Ofício enviado${para ? ` para ${para}` : ""}.`;
    }
    case "processo_concluido":
      return "Processo concluído.";
    case "numero_ente_definido":
      return `Número do processo no ente: ${texto(detalhe.numero) ?? "?"}. O número do Liame continua ${texto(detalhe.nup) ?? "o mesmo"}.`;
    case "autuado": {
      const orgao = texto(detalhe.orgao);
      const prazo = texto(detalhe.prazo);
      const tipo = texto(detalhe.prazo_tipo) as PrazoTipo | null;
      const dias = typeof detalhe.prazo_dias === "number" ? detalhe.prazo_dias : null;
      return [
        orgao ? `Processo autuado a partir do documento de ${orgao}.` : detalhe.interno ? "Processo interno iniciado na área." : "Processo autuado.",
        prazo ? `Prazo final ${formatarDia(prazo)}${tipo ? ` (${rotuloPrazo(tipo, dias)})` : ""}.` : null,
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "encaminhado": {
      const prov = lista(detalhe.providencias);
      const conh = lista(detalhe.conhecimento);
      const partes = [prov.length ? `para ${juntar(prov)} (providências)` : null, conh.length ? `para ${juntar(conh)} (conhecimento)` : null];
      return [
        `Encaminhado ${partes.filter(Boolean).join(" e ")}.`,
        detalhe.ficou_na_origem
          ? "Nenhuma das áreas escolhidas tinha usuários habilitados: o processo ficou na área que o iniciou."
          : detalhe.origem_aberta
            ? "Uma das áreas escolhidas não pôde receber: o processo continua aberto também na área que o iniciou."
            : null,
        ...textoRedirecionamentos(detalhe.redirecionamentos),
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "tramitado": {
      const destinos = juntar(lista(detalhe.destinos));
      const retorno = texto(detalhe.retorno);
      const devolvido = lista(detalhe.devolvido_para);
      const cumpridos = Array.isArray(detalhe.retornos_cumpridos) ? detalhe.retornos_cumpridos : [];
      // Devolução recebida por outra caixa (quem pediu ficou sem usuários habilitados).
      const devolucoes = cumpridos
        .map((x) => x as { solicitante?: Retrato; recebido_por?: Retrato })
        .filter((x) => x.recebido_por && sigla(x.recebido_por) !== sigla(x.solicitante))
        .map((x) => `Devolução pedida por ${sigla(x.solicitante)} recebida por ${sigla(x.recebido_por)}, pois ${sigla(x.solicitante)} estava sem usuários habilitados.`);
      const redirecionados = textoRedirecionamentos(detalhe.redirecionamentos).filter(
        (_, i) => !cumpridos.some((c) => sigla((c as { solicitante?: Retrato }).solicitante) === sigla((detalhe.redirecionamentos as { pretendida?: Retrato }[])[i]?.pretendida)),
      );
      const abriu = detalhe.manteve_aberto || detalhe.origem_aberta;
      return [
        destinos ? `Tramitado para ${destinos}${abriu ? ", mantido aberto na área de origem" : ""}.` : "Envio registrado; o processo continua na área de origem.",
        retorno ? `Retorno programado até ${formatarDia(retorno)}.` : null,
        devolvido.length ? `Retorno devolvido para ${juntar(devolvido)}.` : null,
        ...devolucoes,
        ...redirecionados,
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "despacho": {
      // Sem trecho do texto: o conteúdo só é lido abrindo o documento (acesso registrado).
      return "Despacho registrado.";
    }
    case "ciencia":
      return "Ciência registrada.";
    case "concluido_area":
      return "Concluído nesta área.";
    case "devolvido_diretoria":
      if (detalhe.motivo === "caixa_maxima") {
        return `Sem providências em aberto: enviado para ${texto(detalhe.diretoria) ?? "a caixa máxima"} (caixa máxima) para resposta ao órgão, pois ${sigla(detalhe.pretendida) === "?" ? "a unidade não tem diretoria" : `${(detalhe.pretendida as Retrato)?.caminho ?? sigla(detalhe.pretendida)} estava sem usuários habilitados`}.`;
      }
      return `Sem providências em aberto: devolvido para ${texto(detalhe.diretoria) ?? "a diretoria"} para resposta ao órgão.`;
    case "respondido": {
      const orgao = texto(detalhe.orgao) ?? "o órgão";
      const atraso = typeof detalhe.atraso_dias === "number" ? detalhe.atraso_dias : 0;
      const sub = detalhe.substituicao as { caixa_maxima?: Retrato; diretoria?: Retrato; unidade?: { sigla?: string } } | null | undefined;
      const quem = sub
        ? ` Elaborada pela caixa máxima (${sub.caixa_maxima?.nome ?? sigla(sub.caixa_maxima)}) em substituição à diretoria do ${sub.unidade?.sigla ?? "?"}, ${sub.diretoria ? "que estava sem usuários habilitados" : "que não está definida"}.`
        : "";
      return detalhe.no_prazo === false && atraso > 0
        ? `Resposta registrada para ${orgao}.${quem} Processo concluído com atraso de ${atraso} ${atraso === 1 ? "dia" : "dias"}.`
        : `Resposta registrada para ${orgao}.${quem} Processo concluído dentro do prazo.`;
    }
    case "redistribuido":
      return `Redistribuído de ${texto(detalhe.origem) ?? "?"} para ${texto(detalhe.destino) ?? "?"} (reorganização da estrutura).`;
    case "recebido":
      return "Processo recebido na área.";
    case "atribuido": {
      const para = texto(detalhe.para);
      if (para) return `Atribuído a ${para}.`;
      if (detalhe.motivo === "perfil_inativo") {
        return `Atribuição de ${texto(detalhe.de) ?? "?"} removida: o perfil na área foi desativado ou transferido.`;
      }
      return "Atribuição removida.";
    }
    case "reaberto":
      return "Processo reaberto na área.";
    case "retorno_prorrogado": {
      const de = texto(detalhe.de);
      const para = texto(detalhe.para);
      return `Retorno programado de ${texto(detalhe.destino) ?? "?"} prorrogado${de ? ` de ${formatarDia(de)}` : ""}${para ? ` para ${formatarDia(para)}` : ""}.`;
    }
    case "retorno_cancelado": {
      const destino = texto(detalhe.destino) ?? "?";
      const data = texto(detalhe.data);
      if (detalhe.motivo === "redistribuicao" || detalhe.motivo === "redistribuicao_ciclo") {
        const porque = detalhe.motivo === "redistribuicao_ciclo" ? ", para não criar retorno circular" : "";
        return `Retorno programado de ${destino} para ${texto(detalhe.origem) ?? "?"}${data ? ` (até ${formatarDia(data)})` : ""} cancelado na reorganização da estrutura${porque} (${texto(detalhe.de) ?? "?"} redistribuída para ${texto(detalhe.para) ?? "?"}).`;
      }
      return `Retorno programado de ${destino} cancelado.`;
    }
    case "retorno_redistribuido": {
      const data = texto(detalhe.data);
      const quem = detalhe.papel === "origem" ? "esperado por" : "devido por";
      return `Retorno programado${data ? ` até ${formatarDia(data)}` : ""} ${quem} ${texto(detalhe.de) ?? "?"} passou para ${texto(detalhe.para) ?? "?"} (reorganização da estrutura).`;
    }
    case "conclusao_excepcional": {
      const prov = lista(detalhe.providencias);
      const n = Array.isArray(detalhe.retornos) ? detalhe.retornos.length : 0;
      const partes = [
        prov.length ? `providências abertas em ${juntar(prov)}` : null,
        n ? `${n} ${n === 1 ? "retorno programado pendente" : "retornos programados pendentes"}` : null,
      ].filter(Boolean);
      return `Conclusão excepcional pela diretoria, com justificativa nos autos. Pendências encerradas: ${partes.join(" e ")}.`;
    }
    case "rascunho_excluido":
      return detalhe.tipo === "despacho" ? "Minuta de despacho excluída." : detalhe.tipo === "oficio" ? "Minuta de ofício excluída." : "Minuta de ofício de resposta excluída.";
    case "relacionado":
      return `Relacionado ao processo ${texto(detalhe.nup) ?? "?"}.`;
    case "relacionamento_desfeito":
      return `Desfeito o vínculo com o processo ${texto(detalhe.nup) ?? "?"}.`;
  }
}
