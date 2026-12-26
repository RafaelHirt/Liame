// Aparência (Figma etapa 2): paleta, modo e escala. Preferência guardada no navegador
// (localStorage), aplicada pelo script do layout raiz antes de desenhar a tela.

export const PALETAS = [
  { id: "branco", rotulo: "Branco", amostra: "#2f5d62" },
  { id: "cinza", rotulo: "Cinza escuro", amostra: "#3d4a52" },
  { id: "verde", rotulo: "Verde", amostra: "#117467" },
  { id: "azul", rotulo: "Azul", amostra: "#1f5fa8" },
  { id: "rosa", rotulo: "Rosa", amostra: "#b0346b" },
  { id: "roxo", rotulo: "Roxo", amostra: "#6a3fa0" },
] as const;
export type Paleta = (typeof PALETAS)[number]["id"];
export const PALETA_PADRAO: Paleta = "verde";

export const MODOS = [
  { id: "claro", rotulo: "Claro" },
  { id: "escuro", rotulo: "Escuro" },
  { id: "auto", rotulo: "Automático" },
] as const;
export type Modo = (typeof MODOS)[number]["id"];

export const ESCALAS = ["85", "90", "100", "110", "125"] as const;
export type Escala = (typeof ESCALAS)[number];

export type Aparencia = { paleta: Paleta; modo: Modo; escala: Escala };

const CHAVES = { paleta: "liame_paleta", modo: "liame_tema", escala: "liame_escala" } as const;

/** Lê e valida o que está guardado; valor desconhecido volta ao padrão. */
export function lerAparencia(guardado: (chave: string) => string | null): Aparencia {
  const p = guardado(CHAVES.paleta);
  const m = guardado(CHAVES.modo);
  const e = guardado(CHAVES.escala);
  return {
    paleta: PALETAS.some((x) => x.id === p) ? (p as Paleta) : PALETA_PADRAO,
    modo: MODOS.some((x) => x.id === m) ? (m as Modo) : "claro",
    escala: (ESCALAS as readonly string[]).includes(e ?? "") ? (e as Escala) : "100",
  };
}

/** Atributos do <html> para uma aparência (o escuro do automático vem do sistema). */
export function atributos(a: Aparencia, sistemaEscuro: boolean) {
  return {
    tema: a.modo === "escuro" || (a.modo === "auto" && sistemaEscuro) ? "escuro" : undefined,
    modo: a.modo === "auto" ? "auto" : undefined,
    paleta: a.paleta === PALETA_PADRAO ? undefined : a.paleta,
    escala: a.escala === "100" ? undefined : a.escala,
  };
}

export function aplicarAparencia(a: Aparencia) {
  const html = document.documentElement;
  const at = atributos(a, window.matchMedia("(prefers-color-scheme: dark)").matches);
  for (const [k, v] of Object.entries(at)) {
    if (v) html.dataset[k] = v;
    else delete html.dataset[k];
  }
}

export function guardarAparencia(a: Aparencia) {
  try {
    localStorage.setItem(CHAVES.paleta, a.paleta);
    localStorage.setItem(CHAVES.modo, a.modo);
    localStorage.setItem(CHAVES.escala, a.escala);
  } catch {}
}

/** Script do layout raiz (roda antes de desenhar; mesma regra de lerAparencia/atributos). */
export const SCRIPT_APARENCIA = `try{var s=localStorage,h=document.documentElement,d=h.dataset;
var p=s.getItem("${CHAVES.paleta}"),m=s.getItem("${CHAVES.modo}"),e=s.getItem("${CHAVES.escala}");
if(${JSON.stringify(PALETAS.map((x) => x.id).filter((x) => x !== PALETA_PADRAO))}.indexOf(p)>=0)d.paleta=p;
if(["85","90","110","125"].indexOf(e)>=0)d.escala=e;
if(m==="auto"){d.modo="auto";if(matchMedia("(prefers-color-scheme: dark)").matches)d.tema="escuro"}
else if(m==="escuro")d.tema="escuro";}catch(x){}`;
