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
    UPAN_GEFIN: "30000000-0000-4000-8000-000000000013",
    UPAS_DIR: "30000000-0000-4000-8000-000000000014",
    NOVA: "3f000000-0000-4000-8000-000000000001", // criada dentro de testes
  },
  perfil: {
    carlos: "60000000-0000-4000-8000-000000000002",
    juliana: "60000000-0000-4000-8000-000000000003",
    bianca: "60000000-0000-4000-8000-000000000005",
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
): Promise<T> {
  await c.query("begin");
  try {
    const role = userId ? "authenticated" : "anon";
    await c.query(`set local role ${role}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(userId ? { sub: userId, role } : { role }),
    ]);
    return await fn();
  } finally {
    await c.query("rollback");
  }
}
