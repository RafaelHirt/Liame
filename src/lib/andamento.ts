import { formatarDia, type PrazoTipo, rotuloPrazo } from "@/lib/prazo";

export type AcaoAndamento =
  | "autuado"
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
  | "relacionamento_desfeito";

type Detalhe = Record<string, unknown>;

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** "A", "A e B", "A, B e C". */
export function juntar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

/** Frase do histórico a partir da ação e do retrato gravado no andamento. */
export function textoAndamento(acao: AcaoAndamento, detalhe: Detalhe = {}): string {
  switch (acao) {
    case "autuado": {
      const orgao = texto(detalhe.orgao);
      const prazo = texto(detalhe.prazo);
      const tipo = texto(detalhe.prazo_tipo) as PrazoTipo | null;
      const dias = typeof detalhe.prazo_dias === "number" ? detalhe.prazo_dias : null;
      return [
        orgao ? `Processo autuado a partir do documento de ${orgao}.` : "Processo autuado.",
        prazo ? `Prazo final ${formatarDia(prazo)}${tipo ? ` (${rotuloPrazo(tipo, dias)})` : ""}.` : null,
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "encaminhado": {
      const prov = lista(detalhe.providencias);
      const conh = lista(detalhe.conhecimento);
      const partes = [prov.length ? `para ${juntar(prov)} (providências)` : null, conh.length ? `para ${juntar(conh)} (conhecimento)` : null];
      return `Encaminhado ${partes.filter(Boolean).join(" e ")}.`;
    }
    case "tramitado": {
      const destinos = juntar(lista(detalhe.destinos));
      const retorno = texto(detalhe.retorno);
      const devolvido = lista(detalhe.devolvido_para);
      return [
        `Tramitado para ${destinos}${detalhe.manteve_aberto ? ", mantido aberto na área de origem" : ""}.`,
        retorno ? `Retorno programado até ${formatarDia(retorno)}.` : null,
        devolvido.length ? `Retorno devolvido para ${juntar(devolvido)}.` : null,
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
      return `Sem providências em aberto: devolvido para ${texto(detalhe.diretoria) ?? "a diretoria"} para resposta ao órgão.`;
    case "respondido": {
      const orgao = texto(detalhe.orgao) ?? "o órgão";
      const atraso = typeof detalhe.atraso_dias === "number" ? detalhe.atraso_dias : 0;
      return detalhe.no_prazo === false && atraso > 0
        ? `Resposta registrada para ${orgao}. Processo concluído com atraso de ${atraso} ${atraso === 1 ? "dia" : "dias"}.`
        : `Resposta registrada para ${orgao}. Processo concluído dentro do prazo.`;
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
      return detalhe.tipo === "oficio_resposta" ? "Minuta de ofício de resposta excluída." : "Minuta de despacho excluída.";
    case "relacionado":
      return `Relacionado ao processo ${texto(detalhe.nup) ?? "?"}.`;
    case "relacionamento_desfeito":
      return `Desfeito o vínculo com o processo ${texto(detalhe.nup) ?? "?"}.`;
  }
}
