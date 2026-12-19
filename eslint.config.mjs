import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Demo legada e protótipo de referência (HTML/JS estático, fora do app).
    "legacy/**",
    "docs/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
