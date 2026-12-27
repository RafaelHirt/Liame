import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Editor de documentos: a formatação pode ter até 1 MB e vai como texto (com escapes) junto com o
  // texto simples; o padrão de 1 MB por ação cortaria um documento grande válido (reauditoria, I3).
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  // Fase 2.1: "Demandas" virou Controle de Processos (como no SEI). Endereços antigos continuam valendo.
  async redirects() {
    return [
      { source: "/demandas/nova", destination: "/processos/novo", permanent: true },
      { source: "/demandas/:caminho*", destination: "/processos/:caminho*", permanent: true },
    ];
  },
  // Fase 2.5b1: a página do convite não manda o endereço para outros sites (o link fica no fragmento
  // "#", que o navegador já não envia; isto cobre o resto da página).
  async headers() {
    return [{ source: "/convite", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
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
