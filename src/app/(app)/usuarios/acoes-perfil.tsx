"use client";

import { useActionState } from "react";
import { CampoEntidade } from "@/components/entidade-do-formulario";
import { estiloBotaoSecundario, estiloCampo } from "@/components/ui";
import { alternarPerfil, transferirLotacao } from "./actions";

type OpcaoArea = { id: string; caminho: string };

/**
 * Ações do admin sobre um perfil: transferir lotação e ativar/desativar.
 * A transferência aparece também para perfis inativos: se a área antiga foi desativada,
 * é preciso transferir antes de reativar (o banco recusa perfil ativo em área inativa).
 */
export function AcoesPerfil({ perfilId, nome, areaAtual, ativo, areas, permiteSemArea, mostraLotacao }: {
  perfilId: string;
  nome: string;
  areaAtual: string | null;
  ativo: boolean;
  areas: OpcaoArea[];
  permiteSemArea: boolean;
  mostraLotacao: boolean;
}) {
  const [estadoT, transferir, pendenteT] = useActionState(transferirLotacao, null);
  const [estadoA, alternar, pendenteA] = useActionState(alternarPerfil, null);
  const mensagem = (estadoT && !estadoT.ok ? estadoT.mensagem : null) ?? (estadoA && !estadoA.ok ? estadoA.mensagem : null);
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {mostraLotacao && (
          <form action={transferir} className="flex items-center gap-2">
            <CampoEntidade />
            <input type="hidden" name="perfil_id" value={perfilId} />
            <select
              name="area_id"
              defaultValue={areaAtual ?? ""}
              aria-label={`Nova lotação de ${nome}`}
              className={`${estiloCampo} w-52 py-1 text-xs`}
            >
              {permiteSemArea && <option value="">Nível da entidade (sem área)</option>}
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.caminho}
                </option>
              ))}
            </select>
            <button type="submit" disabled={pendenteT} className={estiloBotaoSecundario} aria-label={`Transferir ${nome}`}>
              Transferir
            </button>
          </form>
        )}
        <form action={alternar}>
          <CampoEntidade />
          <input type="hidden" name="perfil_id" value={perfilId} />
          <input type="hidden" name="ativo" value={String(!ativo)} />
          <button
            type="submit"
            disabled={pendenteA}
            className={estiloBotaoSecundario}
            aria-label={`${ativo ? "Desativar" : "Reativar"} perfil de ${nome}`}
          >
            {ativo ? "Desativar" : "Reativar"}
          </button>
        </form>
      </div>
      {mensagem && (
        <span role="alert" className="text-xs text-perigo">
          {mensagem}
        </span>
      )}
      {estadoT?.ok && (
        <span role="status" className="text-xs text-marca">
          {estadoT.mensagem}
        </span>
      )}
    </div>
  );
}
