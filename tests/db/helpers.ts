import { Client } from "pg";

export const URL_BANCO =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export const ID = {
  entidade: {
    HMTJ: "10000000-0000-4000-8000-000000000001",
    FAUR: "10000000-0000-4000-8000-000000000002",
  },
  unidade: {
    HEAL: "20000000-0000-4000-8000-000000000001",
    HCRI: "20000000-0000-4000-8000-000000000002",
    UPAN: "20000000-0000-4000-8000-000000000003",
    UPAS: "20000000-0000-4000-8000-000000000004", // HMTJ, não acompanhada pela monitora
  },
  area: {
    DIREX: "30000000-0000-4000-8000-000000000001",
    HEAL_DIR: "30000000-0000-4000-8000-000000000002",
    HEAL_GEMOD: "30000000-0000-4000-8000-000000000004",
    HEAL_DITEC: "30000000-0000-4000-8000-000000000003",
    HEAL_GEFIN: "30000000-0000-4000-8000-000000000005",
    HEAL_GEPES: "30000000-0000-4000-8000-000000000006",
    HEAL_GAS: "30000000-0000-4000-8000-000000000007",
    HCRI_DIR: "30000000-0000-4000-8000-000000000008",
    HCRI_GEMOD: "30000000-0000-4000-8000-000000000009",
    UPAN_GEFIN: "30000000-0000-4000-8000-000000000013",
    UPAS_DIR: "30000000-0000-4000-8000-000000000014",
    NOVA: "3f000000-0000-4000-8000-000000000001", // criada dentro de testes
  },
  orgao: {
    SUPLAN: "40000000-0000-4000-8000-000000000001",
    GEMOD: "40000000-0000-4000-8000-000000000002",
    COFIN: "40000000-0000-4000-8000-000000000004",
    SMS_CONT: "40000000-0000-4000-8000-000000000005", // FAUR
  },
  perfil: {
    marta: "60000000-0000-4000-8000-000000000001",
    marta_direx: "60000000-0000-4000-8000-000000000008", // Marta também atua na HMTJ/DIREX (Fase 2.1)
    roberto: "60000000-0000-4000-8000-000000000004",
    cofin: "60000000-0000-4000-8000-000000000006",
    helena: "60000000-0000-4000-8000-000000000007",
    carlos: "60000000-0000-4000-8000-000000000002",
    juliana: "60000000-0000-4000-8000-000000000003",
    bianca: "60000000-0000-4000-8000-000000000005",
    // Uma pessoa fictícia por área (seed): caixa sem ninguém não recebe.
    heal_ditec: "60000000-0000-4000-8000-000000000010",
    heal_gepes: "60000000-0000-4000-8000-000000000011",
    heal_gas: "60000000-0000-4000-8000-000000000012",
    hcri_dir: "60000000-0000-4000-8000-000000000013",
    hcri_gemod: "60000000-0000-4000-8000-000000000014",
    hcri_gefin: "60000000-0000-4000-8000-000000000015",
    hcri_gas: "60000000-0000-4000-8000-000000000016",
    upas_dir: "60000000-0000-4000-8000-000000000017",
    upan_dir: "60000000-0000-4000-8000-000000000018",
    upan_gefin: "60000000-0000-4000-8000-000000000019",
  },
  // Processos do seed (NUP LIA-AAAA.NNNNNN entre parênteses).
  processo: {
    METAS: "70000000-0000-4000-8000-000000000001", // 412 · HEAL · GEMOD (providências), GAS (conhecimento)
    MANUTENCAO: "70000000-0000-4000-8000-000000000002", // 431 · HEAL · GEFIN e DIR
    ESCALA: "70000000-0000-4000-8000-000000000003", // 437 · HEAL · DITEC e GEPES; DIR e GAS conhecimento
    REGULACAO: "70000000-0000-4000-8000-000000000004", // 440 · HCRI · GEMOD
    PERMANENCIA: "70000000-0000-4000-8000-000000000005", // 446 · HCRI · DIR
    INVENTARIO: "70000000-0000-4000-8000-000000000006", // 449 · HEAL · DIR
    CUSTEIO: "70000000-0000-4000-8000-000000000007", // 398 · HEAL · respondido (GEFIN participou)
    INFECCAO: "70000000-0000-4000-8000-000000000008", // 385 · HCRI · respondido
    UPAS: "70000000-0000-4000-8000-000000000009", // 452 · UPAS (fora do escopo da monitora)
    FAUR: "70000000-0000-4000-8000-000000000010", // FAUR · outra entidade
  },
  documento: {
    OFICIO_METAS: "71000000-0000-4000-8000-000000000001",
    OFICIO_MANUTENCAO: "71000000-0000-4000-8000-000000000002",
  },
  usuario: {
    marta: "50000000-0000-4000-8000-000000000001", // admin HMTJ
    carlos: "50000000-0000-4000-8000-000000000002", // diretor HEAL
    juliana: "50000000-0000-4000-8000-000000000003", // área HMTJ/HEAL/GEMOD
    roberto: "50000000-0000-4000-8000-000000000004", // área HMTJ/HEAL/GEFIN
    bianca: "50000000-0000-4000-8000-000000000005", // monitora Liame (HMTJ)
    cofin: "50000000-0000-4000-8000-000000000006", // ente público SES/COFIN
    helena: "50000000-0000-4000-8000-000000000007", // admin FAUR
  },
} as const;

/**
 * Perfil em uso de quem tem mais de um perfil (o app manda no cabeçalho x-liame-perfil). Sem ele,
 * o banco não devolve processo nenhum a quem tem vários perfis (Fase 2.2).
 */
export const PERFIL_PADRAO: Record<string, string> = {
  [ID.usuario.marta]: ID.perfil.marta, // administração da HMTJ (não a DIREX)
};

/** Informa (ou limpa, com null) o perfil em uso da requisição, como o cabeçalho do app. */
export async function emUso(c: Client, perfil: string | null) {
  await c.query("select set_config('request.headers', $1, true)", [JSON.stringify(perfil ? { "x-liame-perfil": perfil } : {})]);
}

export async function conectar(): Promise<Client> {
  const c = new Client({ connectionString: URL_BANCO });
  await c.connect();
  return c;
}

/**
 * Executa `fn` numa transação como o usuário informado (papel `authenticated`),
 * ou como visitante anônimo (`anon`) quando `userId` é null. Sempre desfaz no fim.
 */
export async function como<T>(
  c: Client,
  userId: string | null,
  fn: () => Promise<T>,
  perfil?: string | null,
): Promise<T> {
  await c.query("begin");
  try {
    const role = userId ? "authenticated" : "anon";
    await c.query(`set local role ${role}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role } : { role }),
    ]);
    await emUso(c, perfil === undefined && userId ? (PERFIL_PADRAO[userId] ?? null) : (perfil ?? null));
    return await fn();
  } finally {
    await c.query("rollback");
  }
}
