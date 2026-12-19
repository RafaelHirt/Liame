import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Roda o reset-local.sh com um `psql` dublê que só registra o destino efetivo:
// nenhum banco é tocado. Garante que variáveis herdadas do libpq não redirecionam o DROP.
const SCRIPT = join(__dirname, "../../scripts/db/reset-local.sh");

function rodar(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "reset-local-"));
  const log = join(dir, "psql.log");
  writeFileSync(
    join(dir, "psql"),
    `#!/usr/bin/env bash\necho "url=$1 PGHOST=\${PGHOST-} PGHOSTADDR=\${PGHOSTADDR-} PGSERVICE=\${PGSERVICE-} PGSERVICEFILE=\${PGSERVICEFILE-} PGSYSCONFDIR=\${PGSYSCONFDIR-}" >> "${log}"\n`,
  );
  chmodSync(join(dir, "psql"), 0o755);
  let status = 0;
  try {
    execFileSync("bash", [SCRIPT], {
      env: { NODE_ENV: "test", PATH: `${dir}:${process.env.PATH}`, HOME: dir, ...env },
      stdio: "pipe",
    });
  } catch (e) {
    status = (e as { status: number }).status;
  }
  let chamadas: string[] = [];
  try {
    chamadas = readFileSync(log, "utf8").trim().split("\n");
  } catch {}
  return { status, chamadas };
}

const HERDADAS = {
  PGHOST: "db.remoto.exemplo",
  PGHOSTADDR: "10.255.255.1",
  PGSERVICE: "producao",
  PGSERVICEFILE: "/tmp/servicos",
  PGSYSCONFDIR: "/tmp/conf",
};

describe("reset-local.sh", () => {
  it.each([
    ["URL com 127.0.0.1", "postgresql://postgres:postgres@127.0.0.1:5432/postgres"],
    ["URL sem host (socket)", "postgresql:///postgres"],
    ["URL local com hostaddr na query", "postgresql://postgres@localhost/postgres?hostaddr=10.255.255.1&service=producao"],
  ])("%s: ignora variáveis de conexão herdadas e a query string", (_, url) => {
    const { status, chamadas } = rodar({ DATABASE_URL: url, ...HERDADAS });
    expect(status).toBe(0);
    expect(chamadas.length).toBeGreaterThan(0);
    for (const ch of chamadas) {
      expect(ch).toMatch(/PGHOST= PGHOSTADDR= PGSERVICE= PGSERVICEFILE= PGSYSCONFDIR=$/);
      expect(ch).not.toContain("?");
      expect(ch).not.toContain("10.255.255.1");
    }
  });

  it.each([
    ["host remoto", { DATABASE_URL: "postgresql://postgres@db.remoto.exemplo/postgres" }],
    ["banco fora do padrão", { DATABASE_URL: "postgresql://postgres@127.0.0.1/postgres", LIAME_TEST_DB: "producao" }],
  ])("recusa %s sem chamar o psql", (_, env) => {
    const { status, chamadas } = rodar(env);
    expect(status).toBe(1);
    expect(chamadas).toEqual([]);
  });
});
