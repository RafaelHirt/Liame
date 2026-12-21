import { Selo } from "@/components/ui";
import { contarNos, type NoOrg } from "@/lib/organograma";

type Esp = { id: string; codigo: string; nome: string; ativa: boolean };

function Rotulo({ no, esp }: { no: NoOrg; esp: Map<string, Esp> }) {
  const e = no.area.especialidade_id ? esp.get(no.area.especialidade_id) : undefined;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono text-[13px] font-semibold">{no.area.sigla}</span>
      <span className={no.area.ativa ? "text-tinta-2" : "text-apagado line-through"}>{no.area.nome}</span>
      {no.area.e_diretoria && <Selo tom="marca">Diretoria</Selo>}
      {e ? (
        <Selo tom={e.ativa ? "info" : "alerta"}>
          <span title={e.nome}>{e.codigo}</span>
          {!e.ativa && " · desativada"}
        </Selo>
      ) : (
        <Selo tom="neutro">A definir</Selo>
      )}
      {!no.area.ativa && <Selo tom="alerta">Inativa</Selo>}
      <span className="text-xs text-apagado">
        {no.pessoas} {no.pessoas === 1 ? "pessoa" : "pessoas"}
      </span>
    </span>
  );
}

function Nos({ nos, esp, nivel }: { nos: NoOrg[]; esp: Map<string, Esp>; nivel: number }) {
  return (
    <ul className={nivel === 0 ? "space-y-1" : "ml-3 mt-1 space-y-1 border-l border-linha pl-4"}>
      {nos.map((n) => (
        <li key={n.area.id} data-org={n.area.sigla}>
          {n.filhas.length ? (
            // <details> é navegável por teclado (Enter/Espaço no resumo) e lido como expansível.
            <details open={nivel < 2} className="group">
              <summary className="flex cursor-pointer list-none items-start gap-2 rounded-md px-1.5 py-1 hover:bg-papel">
                <span aria-hidden className="mt-0.5 inline-block w-3 text-apagado transition-transform group-open:rotate-90">
                  ▸
                </span>
                <Rotulo no={n} esp={esp} />
                <span className="sr-only">({n.filhas.length} ligadas)</span>
              </summary>
              <Nos nos={n.filhas} esp={esp} nivel={nivel + 1} />
            </details>
          ) : (
            <div className="flex items-start gap-2 px-1.5 py-1">
              <span aria-hidden className="inline-block w-3 text-linha">
                •
              </span>
              <Rotulo no={n} esp={esp} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Organograma como árvore recuada e expansível (sigla, nome, especialidade e pessoas). */
export function Organograma({ arvore, especialidades, vazio = "Nenhuma área cadastrada." }: { arvore: NoOrg[]; especialidades: Esp[]; vazio?: string }) {
  if (!arvore.length) return <p className="text-sm text-apagado">{vazio}</p>;
  const { areas, niveis } = contarNos(arvore);
  return (
    <div data-testid="organograma">
      <p className="mb-2 text-xs text-apagado">
        {areas} {areas === 1 ? "área" : "áreas"} · {niveis} {niveis === 1 ? "nível" : "níveis"}
      </p>
      <Nos nos={arvore} esp={new Map(especialidades.map((e) => [e.id, e]))} nivel={0} />
    </div>
  );
}
