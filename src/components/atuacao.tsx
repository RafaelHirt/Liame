import type { Perfil } from "@/lib/sessao";
import { eAtuante } from "@/lib/atuacao";
import { ROTULO_PAPEL } from "@/lib/formato";
import { ChipsAtuacao, type ItemAtuacao } from "./atuacao-chips";

/**
 * Troca da área em que se está (como a unidade do SEI), para quem tem mais de um perfil. Mesma
 * regra do menu no nome: pergunta antes de descartar texto não salvo e, na tela de um processo,
 * `href` deve vir de `destinoDaTroca` (nunca abre o processo na área nova: não registra recebimento).
 */
export function SeletorAtuacao({ perfis, atual, caminhoDe, href, rotulo = "Área em que estou" }: {
  perfis: Perfil[];
  atual: Perfil | null;
  caminhoDe: (p: Perfil) => string;
  href: (perfilId: string, perfil: Perfil) => string;
  rotulo?: string;
}) {
  if (perfis.length < 2) return null;
  const itens: ItemAtuacao[] = perfis.map((p) => ({
    id: p.id,
    caminho: caminhoDe(p),
    papel: ROTULO_PAPEL[p.papel],
    consulta: !eAtuante(p) || p.papel === "monitor_liame",
    href: href(p.id, p),
  }));
  return <ChipsAtuacao itens={itens} atual={atual?.id ?? null} rotulo={rotulo} />;
}
