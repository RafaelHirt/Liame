import Link from "next/link";

export default function ProcessoNaoEncontrado() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-xl font-semibold">Processo não encontrado</h1>
      <p className="mt-2 text-apagado">O processo não existe ou você não tem acesso a ele.</p>
      <Link href="/processos" className="mt-4 inline-block text-sm text-marca hover:underline">
        Voltar para o Controle de Processos
      </Link>
    </div>
  );
}
