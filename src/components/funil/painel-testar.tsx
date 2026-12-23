"use client";

import { useRouter } from "next/navigation";
import { Selo } from "@/components/ui";
import { CORPORATIVO, MOTIVO_DESTINO, MOTIVO_EFETIVO, ROTULO_PESSOA, TOM_PESSOA } from "@/lib/funil";
import { campo, cartao, dica, rotuloCampo } from "./comum";
import type { ContextoQuadro } from "./quadro";

/**
 * Testar o roteamento (etapa 6): unidade + tema → caixa que recebe, pela mesma regra do "Iniciar
 * processo" (public.destinos_sugeridos), e quem está lotado nela. Nada é gravado.
 */
export function PainelTestar({ ctx, tema, aoTema, quadro }: { ctx: ContextoQuadro; tema: string; aoTema: (id: string) => void; quadro: string }) {
  const router = useRouter();
  const { dados, unidadeId, rotulo } = ctx;
  const rota = dados.sugeridos.find((s) => s.unidade_id === unidadeId && s.especialidade_id === tema);
  const acompanham = dados.acompanham.filter((x) => x.unidade_id === unidadeId && x.especialidade_id === tema).map((x) => x.area_id);
  const lotadas = rota?.area_id ? dados.pessoas.filter((p) => p.area_id === rota.area_id && p.situacao !== "desligada") : [];
  // Contagem do banco (I7 da auditoria do PR #17), a mesma regra que decide quem recebe: perfis
  // operacionais lotados (na implantação, simulado após a ativação). Cadastradas ≠ habilitadas.
  const contagem = rota?.area_id ? dados.contagem[rota.area_id] : undefined;
  const habilitadas = contagem?.habilitadas ?? 0;
  const redirecionada = !!rota?.area_id && rota.efetiva_id !== rota.area_id;
  const cargo = (id: string | null) => dados.cargos.find((c) => c.id === id)?.nome ?? "Sem cargo";

  return (
    <section className={`${cartao} flex flex-col gap-3 p-[18px]`} data-testid="painel-testar">
      <p className="text-[17px] font-bold">Chega um ofício</p>
      <div className="flex flex-wrap gap-2.5">
        <label className={`${rotuloCampo} flex-[1_1_140px]`}>
          Unidade citada
          <select aria-label="Unidade citada" value={quadro} onChange={(e) => router.push(`?etapa=6&quadro=${e.target.value}`, { scroll: false })} className={campo}>
            <option value={CORPORATIVO}>Corporativo (nenhuma unidade)</option>
            {dados.unidades
              .filter((u) => u.ativa)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.sigla} · {u.nome}
                </option>
              ))}
          </select>
        </label>
        <label className={`${rotuloCampo} flex-[1_1_140px]`}>
          Tema
          <select aria-label="Tema" value={tema} onChange={(e) => aoTema(e.target.value)} className={campo}>
            {dados.temas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!dados.temas.length ? (
        <p className={dica}>Cadastre um tema na etapa Temas para testar.</p>
      ) : (
        <div className="flex flex-col gap-1.5 rounded-xl border border-marca/30 bg-marca-suave p-3.5" data-testid="resultado-teste">
          <p className="text-xs font-semibold uppercase tracking-wide text-marca-escura">Vai para (quem inicia o processo confirma)</p>
          <p className="text-lg font-bold">{rota?.area_id ? rotulo(rota.area_id) : "Sem destino"}</p>
          <p className="text-[13px] text-tinta-2">{MOTIVO_DESTINO[rota?.motivo ?? "sem_destino"]}</p>
          {redirecionada && (
            <p className="text-[13px] text-alerta" data-testid="teste-efetiva">
              ↳ {rota?.efetiva_id ? `Depois da ativação, vai para: ${rotulo(rota.efetiva_id)}. ` : ""}
              {MOTIVO_EFETIVO[rota?.motivo_efetivo ?? "sem_destino"]}
            </p>
          )}
          {acompanham.length > 0 && (
            <p className="text-[13px] text-tinta-2">
              <b>Acompanham:</b> {acompanham.map((a) => rotulo(a)).join(", ")}
            </p>
          )}
        </div>
      )}
      {rota?.area_id && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold">
            Quem está lotado nela · {lotadas.length} {lotadas.length === 1 ? "cadastrada" : "cadastradas"}, {habilitadas}{" "}
            {habilitadas === 1 ? "habilitada" : "habilitadas"}
          </p>
          {lotadas.map((p) => (
            <p key={p.id} className="flex flex-wrap items-center gap-1.5 text-sm">
              <b>{p.nome}</b> <span className="text-apagado">· {cargo(p.cargo_id)}</span> <Selo tom={TOM_PESSOA[p.situacao]}>{ROTULO_PESSOA[p.situacao]}</Selo>
            </p>
          ))}
          {!lotadas.length && (
            <p className="rounded-lg bg-alerta-suave px-3 py-2 text-[13px] text-alerta">
              Ninguém lotado nesta caixa ainda: ela não recebe, e o ofício vai para a área de cima. Não trava a implantação.
            </p>
          )}
          {lotadas.length > 0 && habilitadas === 0 && (
            <p className="rounded-lg bg-alerta-suave px-3 py-2 text-[13px] text-alerta">
              Pessoas cadastradas, mas nenhuma entrou no Liame ainda: até alguém aceitar o convite, a caixa não recebe.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Todos os temas da unidade em exibição, com a caixa e o motivo (simula os ofícios de uma vez). */
export function TabelaRotas({ ctx, tema, aoEscolher }: { ctx: ContextoQuadro; tema: string; aoEscolher: (id: string) => void }) {
  const { dados, unidadeId, rotulo, siglaQuadro } = ctx;
  if (!dados.temas.length) return null;
  return (
    <div className="overflow-x-auto" data-testid="tabela-rotas">
      <p className="mb-1.5 text-sm font-semibold">Para onde vai cada tema em {siglaQuadro}</p>
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-linha text-xs font-semibold text-apagado">
            <th className="py-2 pr-3">Tema</th>
            <th className="py-2 pr-3">Vai para</th>
            <th className="py-2">Por quê</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-linha-2">
          {dados.temas.map((t) => {
            const r = dados.sugeridos.find((s) => s.unidade_id === unidadeId && s.especialidade_id === t.id);
            return (
              <tr key={t.id} className={t.id === tema ? "bg-marca-suave" : "hover:bg-papel"}>
                <td className="py-2 pr-3">
                  <button type="button" className="text-left font-medium text-marca hover:underline" onClick={() => aoEscolher(t.id)}>
                    {t.nome}
                  </button>
                </td>
                <td className="py-2 pr-3">
                  {r?.area_id ? rotulo(r.area_id) : "Sem destino"}
                  {r?.area_id && r.efetiva_id !== r.area_id && (
                    <span className="block text-[12px] text-alerta">
                      ↳ {r.efetiva_id ? `Vai para: ${rotulo(r.efetiva_id)}` : "Ninguém habilitado para receber"}
                    </span>
                  )}
                </td>
                <td className="py-2 text-[13px] text-apagado">{MOTIVO_DESTINO[r?.motivo ?? "sem_destino"]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
