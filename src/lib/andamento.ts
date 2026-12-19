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
  | "rascunho_excluido";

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
      return para ? `Atribuído a ${para}.` : "Atribuição removida.";
    }
    case "reaberto":
      return "Processo reaberto na área.";
    case "retorno_prorrogado": {
      const de = texto(detalhe.de);
      const para = texto(detalhe.para);
      return `Retorno programado de ${texto(detalhe.destino) ?? "?"} prorrogado${de ? ` de ${formatarDia(de)}` : ""}${para ? ` para ${formatarDia(para)}` : ""}.`;
    }
    case "retorno_cancelado":
      return `Retorno programado de ${texto(detalhe.destino) ?? "?"} cancelado.`;
    case "rascunho_excluido":
      return detalhe.tipo === "oficio_resposta" ? "Minuta de ofício de resposta excluída." : "Minuta de despacho excluída.";
  }
}
