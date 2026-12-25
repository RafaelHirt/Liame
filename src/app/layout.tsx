import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import { FaixaAmbiente } from "@/components/faixa-ambiente";
import "./globals.css";

// Fonte do padrão visual (pacote UX). O next/font baixa no build e serve do próprio domínio.
const manrope = Manrope({ subsets: ["latin"], variable: "--fonte-manrope", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Liame", template: "%s · Liame" },
  description: "Tramitação de processos entre o Ente Público e as entidades gestoras.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={manrope.variable}>
      <body className="min-h-dvh">
        <FaixaAmbiente />
        {children}
      </body>
    </html>
  );
}
