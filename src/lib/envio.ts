/**
 * Caixa sem ninguém: o que aconteceu num envio (resultado de public.tramitar), em uma frase, para
 * informar depois do envio, sem confirmação nem pergunta.
 */
export type ResultadoEnvio = {
  entregues?: string[];
  nao_entregues?: string[];
  redirecionados?: { de: string; para: string; motivo?: string }[];
  origem_aberta?: boolean;
};

const ultimaParte = (caminho: string) => caminho.split("/").at(-1) ?? caminho;

function juntar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

export function mensagemDoEnvio(r: ResultadoEnvio | null | undefined): string {
  if (!r) return "Processo enviado.";
  const entregues = r.entregues ?? [];
  const nao = r.nao_entregues ?? [];
  const redir = r.redirecionados ?? [];
  const partes: string[] = [];
  partes.push(entregues.length ? `Processo enviado para ${juntar(entregues)}.` : "Nada foi entregue em outra área.");
  for (const x of redir) {
    partes.push(`${ultimaParte(x.de)} ainda não tem pessoas habilitadas: foi para ${ultimaParte(x.para)}.`);
  }
  if (nao.length) {
    partes.push(
      `${juntar(nao.map(ultimaParte))} ${nao.length === 1 ? "não recebeu" : "não receberam"}: não há pessoas habilitadas nem na área de cima. O processo continua aberto na sua área.`,
    );
  } else if (r.origem_aberta && redir.length && !entregues.length) {
    partes.push("O processo continua aberto na sua área.");
  }
  return partes.join(" ");
}
