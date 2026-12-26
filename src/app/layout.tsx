import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import { FaixaAmbiente } from "@/components/faixa-ambiente";
import "./globals.css";

// Fonte do padrão visual (pacote UX). O next/font baixa no build e serve do próprio domínio.
const manrope = Manrope({ subsets: ["latin"], variable: "--fonte-manrope", display: "swap" });

const MENU_CURTO = `try{if(localStorage.getItem("liame_menu")==="curto")document.documentElement.dataset.menu="curto";if(localStorage.getItem("liame_tema")==="escuro")document.documentElement.dataset.tema="escuro"}catch(e){}`;

export const metadata: Metadata = {
  title: { default: "Liame", template: "%s · Liame" },
  description: "Tramitação de processos entre o Ente Público e as entidades gestoras.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={manrope.variable} suppressHydrationWarning>
      <head>
        {/* Menu lateral encurtado (pacote UX) e modo escuro: aplicados antes de desenhar, sem piscar. */}
        <script dangerouslySetInnerHTML={{ __html: MENU_CURTO }} />
      </head>
      <body className="min-h-dvh">
        <FaixaAmbiente />
        {children}
      </body>
    </html>
  );
}
