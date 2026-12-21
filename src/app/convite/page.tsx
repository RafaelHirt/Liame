import type { Metadata } from "next";
import { Marca } from "@/components/marca";
import { FormConvite } from "./form-convite";

export const metadata: Metadata = { title: "Convite", referrer: "no-referrer" };

export default function PaginaConvite() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Marca className="mb-8 text-tinta" />
        <h1 className="text-2xl font-semibold tracking-tight">Aceitar convite</h1>
        <p className="mb-6 mt-1 text-apagado">Confirme o seu e-mail e defina a senha para entrar no Liame da sua entidade.</p>
        <FormConvite />
      </div>
    </main>
  );
}
