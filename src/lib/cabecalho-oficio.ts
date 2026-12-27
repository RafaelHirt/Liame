// Ofício ao ente (Pacote Cliente, item 1.11): a área destinatária do órgão e o processo do ente
// em que o ofício deve ser incluído vão no próprio texto do ofício, no topo. Sem campo novo no
// banco: a minuta e a resposta guardam o texto como está. Regras puras (testadas).

export type CabecalhoOficio = {
  /** Área do órgão que recebe (ex.: "COFIN · Coordenação Financeira"). Vazio = sem linha. */
  area: string;
  /** "existente" com número, "novo" ou "" (nenhuma linha). */
  destino: "existente" | "novo" | "";
  numero: string;
};

const ROTULO_AREA = "Área destinatária:";
const ROTULO_PROCESSO = "Processo no órgão:";
const NOVO = "Processo no órgão: novo processo";
/** Rótulos das linhas do topo (para trocar o topo também na formatação). */
export const ROTULOS_TOPO = [ROTULO_AREA, ROTULO_PROCESSO];

const limpa = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 200);

/** Linhas do cabeçalho (sem as vazias). */
export function linhasCabecalho(orgao: string, c: CabecalhoOficio): string[] {
  const linhas: string[] = [];
  const area = limpa(c.area);
  if (area) linhas.push(`${ROTULO_AREA} ${orgao} — ${area}`);
  if (c.destino === "novo") linhas.push(NOVO);
  else if (c.destino === "existente" && limpa(c.numero)) linhas.push(`${ROTULO_PROCESSO} incluir no processo nº ${limpa(c.numero)}`);
  return linhas;
}

const INCLUIR = `${ROTULO_PROCESSO} incluir no processo nº `;
const VAZIO: CabecalhoOficio = { area: "", destino: "", numero: "" };

const ehArea = (l: string) => l.startsWith(ROTULO_AREA);
const ehProcessoDoSistema = (l: string) => l === NOVO || l.startsWith(INCLUIR);

/**
 * Separa o topo do texto: as linhas seguidas que começam com "Área destinatária:" ou "Processo no
 * órgão:" (em qualquer formato, escritas pelo sistema ou à mão) e a linha em branco que as separa
 * do corpo. Nada é reescrito aqui.
 */
export function separarCabecalho(texto: string): { linhas: string[]; corpo: string; colado: boolean } {
  const todas = texto.split("\n");
  let i = 0;
  while (i < todas.length && (todas[i]!.startsWith(ROTULO_AREA) || todas[i]!.startsWith(ROTULO_PROCESSO))) i++;
  const linhas = todas.slice(0, i);
  // "Colado": o corpo começa logo na linha seguinte, sem linha em branco (a pessoa escreveu assim).
  const colado = i > 0 && i < todas.length && todas[i] !== "";
  if (i > 0 && todas[i] === "") i++;
  return { linhas, corpo: todas.slice(i).join("\n"), colado };
}

/**
 * Junta as linhas do topo (literais) e o corpo, com uma linha em branco entre eles; "colado" mantém
 * o corpo logo abaixo, como a pessoa escreveu (conferência do PR #33, I1).
 */
export function juntarCabecalho(linhas: string[], corpo: string, colado = false): string {
  return linhas.length ? `${linhas.join("\n")}${colado ? "\n" : "\n\n"}${corpo}` : corpo;
}

/**
 * Lê o que os campos mostram: a primeira linha de área e a primeira linha de processo no formato do
 * sistema. Área em outro formato aparece inteira no campo (nada é cortado). Linha de processo
 * escrita à mão em outro formato não é lida (o campo fica vazio) e também nunca é mexida.
 */
export function lerCabecalho(texto: string, orgao: string): CabecalhoOficio {
  const c = { ...VAZIO };
  const { linhas } = separarCabecalho(texto);
  const area = linhas.find(ehArea);
  if (area) {
    const resto = area.slice(ROTULO_AREA.length).trim();
    const prefixo = `${orgao} — `;
    c.area = resto.startsWith(prefixo) ? resto.slice(prefixo.length) : resto;
  }
  const processo = linhas.find(ehProcessoDoSistema);
  if (processo === NOVO) c.destino = "novo";
  else if (processo) {
    c.destino = "existente";
    c.numero = processo.slice(INCLUIR.length).trim();
  }
  return c;
}

/**
 * Mudar um campo mexe só na linha daquele campo (conferências do PR #28, I1 e I2): troca a
 * primeira linha correspondente, tira só ela se o campo ficou vazio ou acrescenta uma se não havia.
 * Todas as outras linhas do topo, repetidas ou escritas à mão, e o corpo ficam literalmente iguais.
 */
export function mudarCampo(
  texto: string,
  orgao: string,
  campo: "area" | "processo",
  c: CabecalhoOficio,
  /** O que o campo mostrava antes. Vazio: a linha do campo já tinha saído (ou nunca existiu), então
   *  o que a pessoa escreve vira uma linha nova e não toma o lugar de outra linha repetida. */
  anterior: CabecalhoOficio = lerCabecalho(texto, orgao),
): string {
  const { linhas, corpo, colado } = separarCabecalho(texto);
  const linhaDe = (x: CabecalhoOficio) => linhasCabecalho(orgao, campo === "area" ? { ...VAZIO, area: x.area } : { ...x, area: "" })[0];
  const nova = linhaDe(c);
  const pos = linhaDe(anterior) ? linhas.findIndex(campo === "area" ? ehArea : ehProcessoDoSistema) : -1;
  const resultado = [...linhas];
  if (pos >= 0) {
    if (nova) resultado[pos] = nova;
    else resultado.splice(pos, 1);
  } else if (nova) {
    // Linha nova entra antes da primeira linha do mesmo campo que já existir, para a digitação
    // seguinte continuar nela (conferência do PR #28, I1). Sem nenhuma: área no começo; processo
    // logo depois da primeira linha de área (ou no começo).
    const mesma = linhas.findIndex(campo === "area" ? ehArea : ehProcessoDoSistema);
    const depoisDaArea = linhas.findIndex(ehArea) + 1;
    resultado.splice(mesma >= 0 ? mesma : campo === "area" ? 0 : depoisDaArea, 0, nova);
  }
  return juntarCabecalho(resultado, corpo, colado && linhas.length > 0);
}
