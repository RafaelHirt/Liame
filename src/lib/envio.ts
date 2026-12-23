/**
 * Caixa sem usuários habilitados: o que aconteceu num envio (resultado de public.tramitar), em uma
 * frase, para informar depois do envio, sem confirmação nem pergunta. Sempre com o caminho completo
 * (S2 da auditoria do PR #17): siglas se repetem entre unidades.
 */
export type ResultadoEnvio = {
  entregues?: string[];
  nao_entregues?: string[];
  redirecionados?: { de: string; para: string; motivo?: string }[];
  origem_aberta?: boolean;
};

function juntar(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`;
}

export function mensagemDoEnvio(r: ResultadoEnvio | null | undefined): string {
  if (!r) return "Processo enviado.";
  const entregues = r.entregues ?? [];
  const nao = r.nao_entregues ?? [];
  const redir = r.redirecionados ?? [];
  const destinosRedir = new Set(redir.map((x) => x.para));
  const diretos = entregues.filter((e) => !destinosRedir.has(e));
  const partes: string[] = [];
  if (diretos.length) partes.push(`Processo enviado para ${juntar(diretos)}.`);
  for (const x of redir) {
    partes.push(
      entregues.includes(x.para)
        ? `Processo encaminhado para ${x.para} porque ${x.de} está sem usuários habilitados.`
        : `${x.de} está sem usuários habilitados e quem recebe por ela é a sua área (${x.para}): o processo continua aberto nela.`,
    );
  }
  if (nao.length) {
    partes.push(
      `Não entregue a ${juntar(nao)}: ${nao.length === 1 ? "a caixa e as áreas de cima estão" : "as caixas e as áreas de cima estão"} sem usuários habilitados. O processo continua aberto na sua área.`,
    );
  }
  if (!partes.length) partes.push(entregues.length ? `Processo enviado para ${juntar(entregues)}.` : "Nenhuma área recebeu o processo.");
  return partes.join(" ");
}
