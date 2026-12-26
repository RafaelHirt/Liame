"use client";

import { useMemo, useState } from "react";
import { estiloCampo } from "@/components/ui";
import { SELO_SEM_USUARIOS } from "@/lib/painel-caixas";

export type AreaDestino = {
  id: string;
  caminho: string;
  nome: string;
  devolver: boolean;
  /** Caixa sem usuários habilitados: aparece apagada e não pode ser escolhida (salvo para devolver retorno). */
  semPessoas?: boolean;
  /** Caminho da caixa que recebe no lugar dela (nulo: ninguém recebe, o processo fica na origem). */
  vaiPara?: string | null;
};
export type GrupoDestino = { grupo: string; areas: AreaDestino[] };

/**
 * Escolha das áreas de destino do encaminhamento. A seleção fica num estado próprio, separado da
 * busca: filtrar a lista nunca desmarca nada. Os ids escolhidos vão no formulário por campos
 * ocultos (inclusive os que a busca esconde), e as escolhidas ficam sempre à vista, com remoção.
 */
export function SeletorDestinos({ grupos, selecionados, onChange }: {
  grupos: GrupoDestino[];
  selecionados: string[];
  onChange: (ids: string[]) => void;
}) {
  const [filtro, setFiltro] = useState("");
  const porId = useMemo(() => new Map(grupos.flatMap((g) => g.areas.map((a) => [a.id, a] as const))), [grupos]);
  const visiveis = useMemo(() => {
    const t = filtro.trim().toLocaleLowerCase("pt-BR");
    if (!t) return grupos;
    return grupos
      .map((g) => ({ ...g, areas: g.areas.filter((a) => `${a.caminho} ${a.nome}`.toLocaleLowerCase("pt-BR").includes(t)) }))
      .filter((g) => g.areas.length > 0);
  }, [filtro, grupos]);
  const marcar = (id: string, sim: boolean) =>
    onChange(sim ? (selecionados.includes(id) ? selecionados : [...selecionados, id]) : selecionados.filter((x) => x !== id));
  const escolhidas = selecionados.map((id) => porId.get(id)).filter((a): a is AreaDestino => !!a);

  return (
    <div className="space-y-2">
      {escolhidas.map((a) => (
        <input key={a.id} type="hidden" name="destinos" value={a.id} />
      ))}
      <div aria-live="polite" data-testid="destinos-selecionados">
        <p className="text-xs text-apagado">
          {escolhidas.length === 0
            ? "Nenhuma área selecionada."
            : escolhidas.length === 1
              ? "1 área selecionada"
              : `${escolhidas.length} áreas selecionadas`}
        </p>
        {escolhidas.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {escolhidas.map((a) => (
              <li key={a.id} className="inline-flex items-center gap-1 rounded-full border border-marca bg-marca-suave px-2 py-0.5 text-xs text-marca-escura">
                <span className="font-mono">{a.caminho}</span>
                <button
                  type="button"
                  onClick={() => marcar(a.id, false)}
                  aria-label={`Remover ${a.caminho}`}
                  className="rounded-full px-1 leading-none hover:bg-marca hover:text-sobre-forte"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <input
        type="search"
        value={filtro}
        onChange={(e) => setFiltro(e.target.value)}
        // Enter aqui só busca: nunca envia o encaminhamento (o envio é só pelo botão).
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        enterKeyHint="search"
        placeholder="Buscar área por sigla ou nome"
        aria-label="Buscar área"
        className={`${estiloCampo} max-w-sm`}
      />
      <div className="grid max-h-64 gap-x-6 gap-y-1 overflow-y-auto text-sm sm:grid-cols-2">
        {visiveis.length === 0 && <p className="text-xs text-apagado">Nenhuma área encontrada.</p>}
        {visiveis.map((g) => (
          <div key={g.grupo} className="mb-2">
            <p className="mb-1 text-xs uppercase tracking-wider text-apagado">{g.grupo}</p>
            {g.areas.map((a) => {
              // Caixa sem usuários habilitados não é escolhida (decisão do Rafael): aparece apagada,
              // com o aviso. A devolução de um retorno continua possível (o banco entrega a quem recebe por ela).
              const bloqueada = !!a.semPessoas && !a.devolver && !selecionados.includes(a.id);
              return (
                <div key={a.id} className="py-0.5" data-bloqueada={bloqueada || undefined}>
                  <label className={`flex items-center gap-2 ${bloqueada ? "cursor-not-allowed opacity-60" : ""}`}>
                    {/* Sem name: quem vai no formulário são os campos ocultos acima. */}
                    <input
                      type="checkbox"
                      checked={selecionados.includes(a.id)}
                      disabled={bloqueada}
                      onChange={(e) => marcar(a.id, e.target.checked)}
                      aria-label={`Enviar para ${a.caminho}`}
                      aria-describedby={a.semPessoas ? `sem-usuarios-${a.id}` : undefined}
                    />
                    <span className="font-mono text-xs">{a.caminho}</span>
                    <span className="truncate text-xs text-apagado">
                      {a.nome}
                      {a.devolver && " · devolver retorno"}
                    </span>
                    {a.semPessoas && (
                      <span id={`sem-usuarios-${a.id}`} className="shrink-0 rounded-full bg-alerta-suave px-1.5 text-[10px] text-alerta">
                        {SELO_SEM_USUARIOS}
                      </span>
                    )}
                  </label>
                  {a.semPessoas && (
                    <p className="ml-6 text-[11px] text-apagado" data-testid="vai-para">
                      {a.devolver
                        ? a.vaiPara
                          ? `↳ A devolução vai para ${a.vaiPara}`
                          : "↳ Ninguém pode receber a devolução agora: o processo continua na sua área"
                        : a.vaiPara
                          ? `↳ Quem recebe por ela agora: ${a.vaiPara}`
                          : "↳ Ninguém recebe por ela agora"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Texto do botão de envio conforme a quantidade escolhida. */
export function rotuloEncaminhar(n: number): string {
  return n === 0 ? "Encaminhar" : n === 1 ? "Encaminhar para 1 área" : `Encaminhar para ${n} áreas`;
}
