import Link from "next/link";
import type { Perfil } from "@/lib/sessao";
import { ROTULO_PAPEL } from "@/lib/formato";

/** Troca da área em que se está (como a unidade do SEI), para quem tem mais de uma. */
export function SeletorAtuacao({ perfis, atual, caminhoDe, href }: {
  perfis: Perfil[];
  atual: Perfil | null;
  caminhoDe: (p: Perfil) => string;
  href: (perfilId: string) => string;
}) {
  if (perfis.length < 2) return null;
  return (
    <nav aria-label="Área em que estou" className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-apagado">Área em que estou</span>
      {perfis.map((p) => (
        <Link
          key={p.id}
          href={href(p.id)}
          aria-current={p.id === atual?.id ? "true" : undefined}
          className="rounded-full border border-linha px-3 py-1 font-mono text-xs aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white"
          title={ROTULO_PAPEL[p.papel]}
        >
          {caminhoDe(p)}
        </Link>
      ))}
    </nav>
  );
}
