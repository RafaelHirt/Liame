import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": src } },
  test: {
    projects: [
      {
        resolve: { alias: { "@": src } },
        test: {
          name: "unidade",
          include: ["src/**/*.test.ts", "tests/scripts/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "banco",
          include: ["tests/db/**/*.test.ts"],
          environment: "node",
          // Os testes de banco compartilham um único Postgres: rodar em série.
          fileParallelism: false,
        },
      },
    ],
  },
});
