import { Selo } from "@/components/ui";
import { camposAlterados, ROTULO_AUTOR, rotuloAutoria, rotuloOperacao } from "@/lib/registro";

export type LinhaRegistro = {
  id: number;
  em: string;
  autor_tipo: string;
  operacao: string;
  alvo_tabela: string | null;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  justificativa: string | null;
  resultado: "sucesso" | "recusa";
  origem?: string | null;
  autoria?: string | null;
  entidade: { sigla: string } | null;
};

const valor = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v));

/** Linhas do registro administrativo: quando, quem (tipo), onde, o quê, antes → depois e justificativa. */
export function RegistroLista({ linhas }: { linhas: LinhaRegistro[] }) {
  return (
    <ul className="divide-y divide-linha-2" data-testid="registro-lista">
      {linhas.map((l) => {
        const mudou = camposAlterados(l.antes, l.depois);
        const autoria = rotuloAutoria(l.origem, l.autoria);
        return (
          <li key={l.id} className="grid gap-1 px-5 py-3 text-sm sm:grid-cols-[150px_1fr]" data-operacao={l.operacao}>
            <span className="font-mono text-xs text-apagado">
              {new Date(l.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
            </span>
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{rotuloOperacao(l.operacao)}</span>
                {l.entidade && <span className="font-mono text-xs">{l.entidade.sigla}</span>}
                <Selo tom={l.autor_tipo === "equipe" ? "info" : "neutro"}>{ROTULO_AUTOR[l.autor_tipo] ?? l.autor_tipo}</Selo>
                {l.resultado === "recusa" && <Selo tom="perigo">Recusada</Selo>}
                {autoria && <Selo tom="alerta">{autoria}</Selo>}
              </p>
              {mudou.length > 0 && (
                <p className="text-xs text-tinta-2">
                  {mudou.map((m) => (
                    <span key={m.campo} className="mr-3 inline-block">
                      <span className="text-apagado">{m.campo}:</span> {l.antes ? `${valor(m.de)} → ` : ""}
                      {valor(m.para)}
                    </span>
                  ))}
                </p>
              )}
              {l.justificativa && <p className="text-xs italic text-apagado">“{l.justificativa}”</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
