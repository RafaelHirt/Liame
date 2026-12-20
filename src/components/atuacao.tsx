import Link from "next/link";
import type { Perfil } from "@/lib/sessao";
import { ROTULO_PAPEL } from "@/lib/formato";

/** Troca do perfil com que se age, para quem tem mais de um (ex.: diretor que também é admin). */
export function SeletorAtuacao({ perfis, atual, caminhoDe, href }: {
  perfis: Perfil[];
  atual: Perfil | null;
  caminhoDe: (p: Perfil) => string;
  href: (perfilId: string) => string;
}) {
  if (perfis.length < 2) return null;
  return (
    <nav aria-label="Atuando como" className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-apagado">Atuando como</span>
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
