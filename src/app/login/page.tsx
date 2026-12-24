import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { z } from "zod";
import { COOKIE_VOLTA } from "@/lib/troca-servidor";
import { Marca } from "@/components/marca";
import { FormLogin } from "./form-login";

export const metadata: Metadata = { title: "Entrar" };

/** E-mail lembrado de "Voltar para mim" (troca de usuário): vem de um cookie curto, nunca da URL. */
async function FormularioComEmail() {
  const lembrado = (await cookies()).get(COOKIE_VOLTA)?.value ?? "";
  return <FormLogin email={z.email().safeParse(lembrado).success ? lembrado : ""} />;
}

export default function PaginaLogin() {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="hidden flex-col justify-between bg-lateral p-12 text-white lg:flex">
        <Marca className="text-lg" />
        <div className="max-w-md">
          <p className="text-3xl font-semibold leading-tight tracking-tight">
            Nenhuma demanda do Ente Público perdida no e-mail.
          </p>
          <p className="mt-4 text-white/70">
            Cada ofício vira um processo com número, prazo e responsável. A área cuida, a diretoria acompanha e o
            monitor da Liame cobra.
          </p>
        </div>
        <p className="font-mono text-xs text-white/50">ENTIDADE / UNIDADE / ÁREA</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <Marca className="mb-8 text-tinta lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
          <p className="mb-6 mt-1 text-apagado">Use o e-mail cadastrado pela sua entidade.</p>
          <Suspense fallback={<div className="h-48" />}>
            <FormularioComEmail />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
