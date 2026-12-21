import type { Metadata } from "next";
import Link from "next/link";
import { Marca } from "@/components/marca";
import { sair } from "../../login/actions";

export const metadata: Metadata = { title: "Sem acesso" };

/** Conta de cliente (ou sem vínculo) que tentou abrir o Ambiente Liame. */
export default function PaginaSemAcesso() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md rounded-cartao border border-linha bg-cartao p-8" data-testid="liame-sem-acesso">
        <Marca className="mb-6 text-tinta" />
        <h1 className="text-2xl font-semibold tracking-tight">Sem acesso ao Ambiente Liame</h1>
        <p className="mt-2 text-apagado">
          O Ambiente Liame é só da equipe Liame, com conta própria e segundo fator. Contas das entidades usam o Liame da
          própria entidade.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-4 text-sm">
          <Link href="/" className="font-medium text-marca hover:underline">
            Ir para o Liame da minha entidade
          </Link>
          <form action={sair}>
            <button type="submit" className="text-apagado underline hover:text-perigo">
              Sair
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
