import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Liame", template: "%s · Liame" },
  description: "Tramitação de processos entre o Ente Público e as entidades gestoras.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
