import Link from "next/link";
import type { Perfil } from "@/lib/sessao";
import { ROTULO_PAPEL } from "@/lib/formato";

/** Troca da área em que se está (como a unidade do SEI), para quem tem mais de uma. */
export function SeletorAtuacao({ perfis, atual, caminhoDe, href, rotulo = "Área em que estou" }: {
  perfis: Perfil[];
  atual: Perfil | null;
  caminhoDe: (p: Perfil) => string;
  href: (perfilId: string) => string;
  rotulo?: string;
}) {
  if (perfis.length < 2) return null;
  return (
    <nav aria-label={rotulo} className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-apagado">{rotulo}</span>
      {perfis.map((p) => (
        <Link
          key={p.id}
          href={href(p.id)}
          aria-current={p.id === atual?.id ? "true" : undefined}
          className="rounded-full border border-linha px-3 py-1 font-mono text-xs aria-[current=true]:border-tinta aria-[current=true]:bg-tinta aria-[current=true]:text-white"
          title={ROTULO_PAPEL[p.papel]}
        >
          {caminhoDe(p)}
          {(p.area_id === null || p.papel === "monitor_liame") && <span className="ml-1 font-sans opacity-70">({ROTULO_PAPEL[p.papel]})</span>}
        </Link>
      ))}
    </nav>
  );
}
