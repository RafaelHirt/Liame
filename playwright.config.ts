import { defineConfig, devices } from "@playwright/test";

const PORTA = Number(process.env.PORT ?? 3000);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORTA}`,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start -p ${PORTA} -H 127.0.0.1`,
    url: `http://127.0.0.1:${PORTA}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
