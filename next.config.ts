import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Fase 2.1: "Demandas" virou Controle de Processos (como no SEI). Endereços antigos continuam valendo.
  async redirects() {
    return [
      { source: "/demandas/nova", destination: "/processos/novo", permanent: true },
      { source: "/demandas/:caminho*", destination: "/processos/:caminho*", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
