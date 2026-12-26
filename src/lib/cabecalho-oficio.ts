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

/**
 * Linha que o sistema lê e sabe escrever de volta. Leitura e troca usam a mesma regra: uma linha
 * escrita à mão em outro formato (ex.: "Processo no órgão: 2026/42") não é lida e por isso também
 * não é apagada; fica no texto como a pessoa escreveu (conferência do PR #28, I1).
 */
const ehLinhaCabecalho = (l: string) => l.startsWith(ROTULO_AREA) || l === NOVO || l.startsWith(INCLUIR);

/**
 * Troca o cabeçalho no topo do texto: tira as linhas de cabeçalho reconhecidas que já estavam lá
 * (e a linha em branco que as separa) e põe as novas. O resto do texto nunca muda.
 */
export function aplicarCabecalho(texto: string, orgao: string, c: CabecalhoOficio): string {
  const linhas = texto.split("\n");
  let i = 0;
  while (i < linhas.length && ehLinhaCabecalho(linhas[i]!)) i++;
  if (i > 0 && linhas[i] === "") i++;
  const corpo = linhas.slice(i).join("\n");
  const novas = linhasCabecalho(orgao, c);
  return novas.length ? `${novas.join("\n")}\n\n${corpo}` : corpo;
}

const VAZIO: CabecalhoOficio = { area: "", destino: "", numero: "" };

/**
 * Lê o cabeçalho que já está no topo do texto (minuta salva e reaberta), para os campos começarem
 * com o que o texto diz e alterar um campo não apagar o outro (auditoria do PR #28, I1).
 */
export function lerCabecalho(texto: string, orgao: string): CabecalhoOficio {
  const c = { ...VAZIO };
  for (const linha of texto.split("\n")) {
    if (!ehLinhaCabecalho(linha)) break;
    if (linha.startsWith(ROTULO_AREA)) {
      const resto = linha.slice(ROTULO_AREA.length).trim();
      const prefixo = `${orgao} — `;
      c.area = resto.startsWith(prefixo) ? resto.slice(prefixo.length) : resto.replace(/^.*? — /, "");
    } else if (linha === NOVO) {
      c.destino = "novo";
      c.numero = "";
    } else if (linha.startsWith(INCLUIR)) {
      c.destino = "existente";
      c.numero = linha.slice(INCLUIR.length).trim();
    }
  }
  return c;
}

